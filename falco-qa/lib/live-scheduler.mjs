const MAX_RETRIES = 5;
const MAX_RETRY_AFTER_SECONDS = 3600;

const safeProvider = value => typeof value === 'string' && /^[a-z][a-z0-9_-]{0,39}$/i.test(value) ? value : 'unknown';
const safeModel = value => typeof value === 'string' && /^[\w.:-]{2,100}$/.test(value) ? value : null;
const safeQuotaType = value => ['short_window','daily','monthly','exhausted','unknown'].includes(value) ? value : null;
const safeCode = value => typeof value === 'string' && /^[a-z0-9_-]{1,80}$/i.test(value) ? value : 'provider_runtime_error';
function providerRateLimit(result) {
  return result?.body?.error === 'provider_rate_limited' &&
    (result?.httpStatus === 503 || result?.httpStatus === 429) &&
    (result?.body?.providerStatus === 429 || result?.httpStatus === 429);
}

function cancelledError(message = 'Live AI Qualification cancelled before the provider request started.') {
  return Object.assign(new Error(message), { code:'cancelled', source:'scheduler' });
}
function throwIfAborted(signal) {
  if (signal?.aborted) throw cancelledError();
}
function sleepWithSignal(ms, signal) {
  if (signal?.aborted) return Promise.reject(cancelledError());
  return new Promise((resolve, reject) => {
    const timer = setTimeout(done, Math.max(0, ms));
    function cleanup() { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
    function done() { cleanup(); resolve(); }
    function abort() { cleanup(); reject(cancelledError()); }
    signal?.addEventListener('abort', abort, { once:true });
  });
}
function combineSignals(one, two) {
  if (one && two) return AbortSignal.any([one, two]);
  return one ?? two ?? null;
}
function waitForPromise(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(cancelledError());
  return new Promise((resolve, reject) => {
    const abort = () => { cleanup(); reject(cancelledError()); };
    const cleanup = () => signal.removeEventListener('abort', abort);
    signal.addEventListener('abort', abort, { once:true });
    promise.then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); });
  });
}
function safeTimestampMap(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return new Map();
  return new Map(Object.entries(value).filter(([key, timestamp]) =>
    safeProvider(key) === key && Number.isSafeInteger(timestamp) && timestamp >= 0));
}
function plainTimestampMap(value) {
  return Object.fromEntries([...value.entries()].sort(([a],[b]) => a.localeCompare(b)));
}

/**
 * Cancellable waits are performed by the qualification runner, outside the
 * Worker runtime's bounded provider-attempt timeout. They also honor pause and
 * cancel controls, and emit progress while waiting.
 */
export async function waitForLiveDelay(ms, {
  signal = null,
  readControl = async () => ({ paused:false, cancelled:false }),
  onProgress = () => {},
  now = Date.now,
  sleepImpl = null,
  phase = 'turn_wait',
  caseId = null,
  message = null
} = {}) {
  if (!Number.isFinite(ms) || ms < 0 || ms > 3_600_000) throw new Error('Live qualification wait must be between 0 and 3600000 milliseconds.');
  const started = now();
  const wait = sleepImpl ?? ((duration) => sleepWithSignal(duration, signal));
  for (;;) {
    throwIfAborted(signal);
    const control = await readControl();
    if (control?.cancelled) throw cancelledError('Live AI Qualification cancelled by operator.');
    throwIfAborted(signal);
    const paused = control?.paused === true;
    const elapsed = Math.max(0, now() - started);
    const remaining = Math.max(0, ms - elapsed);
    onProgress({
      phase:paused?'paused':phase,
      caseId,
      nextRequestInMs:paused?0:remaining,
      currentWaitMs:elapsed,
      message:paused?'Paused by operator. No provider request will start.':message
    });
    if (!paused && remaining <= 0) return { waitedMs:elapsed };
    await wait(paused ? 250 : Math.min(1000, Math.max(1, remaining)));
  }
}

export function normalizeLiveScheduleOptions({
  scenarioDelayMs = 5_000,
  turnDelayMs = 1_000,
  fallbackDelayMs = 1_000,
  adaptiveQuotaHandling = true,
  maxRetries = 3,
  maxRequests = 100,
  intervalMs
} = {}) {
  // intervalMs is accepted for old saved Studio requests, but is no longer
  // applied between provider HTTP attempts. Pacing now belongs to scenario and
  // conversational-turn boundaries, outside the Worker provider timeout.
  if (!Number.isInteger(scenarioDelayMs) || scenarioDelayMs < 0 || scenarioDelayMs > 600_000) {
    throw new Error('Scenario delay must be an integer from 0 to 600000 milliseconds.');
  }
  if (!Number.isInteger(turnDelayMs) || turnDelayMs < 1_000 || turnDelayMs > 5_000) {
    throw new Error('Turn delay must be between 1 and 5 seconds.');
  }
  if (!Number.isInteger(fallbackDelayMs) || fallbackDelayMs < 0 || fallbackDelayMs > 5_000) {
    throw new Error('Fallback delay must be between 0 and 5 seconds.');
  }
  if (typeof adaptiveQuotaHandling !== 'boolean') throw new Error('Adaptive quota handling must be a boolean.');
  if (!Number.isInteger(maxRetries) || maxRetries < 0 || maxRetries > MAX_RETRIES) {
    throw new Error(`Rate-limit retries must be between 0 and ${MAX_RETRIES}.`);
  }
  if (!Number.isInteger(maxRequests) || maxRequests < 1 || maxRequests > 500) {
    throw new Error('Live AI provider HTTP request cap must be an integer from 1 to 500.');
  }
  return { scenarioDelayMs, turnDelayMs, fallbackDelayMs, adaptiveQuotaHandling, maxRetries, maxRequests };
}

/**
 * Serial accounting gate for actual outbound provider HTTP attempts.
 *
 * It intentionally performs no long pacing waits. A wait here would happen
 * inside the Worker runtime's 12s/5s provider timeout and consume that budget.
 * Scenario/turn/quota waits are owned by the outer qualification runner.
 */
export function createLiveRequestScheduler({
  maxRequests = 100,
  initialCalls = 0,
  initialProviderResponses = 0,
  initialProviderFailures = 0,
  initialFallbackHttpAttempts = 0,
  initialEvaluatorHttpAttempts = 0,
  initialRateLimitResponses = 0,
  lastRequestStartedAt = 0,
  lastRequestStartedByProvider = {},
  providerCooldowns = {},
  signal: runSignal = null,
  readControl = async () => ({ paused:false, cancelled:false }),
  now = Date.now,
  onAttempt = async () => {},
  onAttemptStarted = () => {},
  onRateLimit = async () => {}
} = {}) {
  if (!Number.isInteger(maxRequests) || maxRequests < 1 || maxRequests > 500) throw new Error('Live AI provider HTTP request cap must be an integer from 1 to 500.');
  if (!Number.isInteger(initialCalls) || initialCalls < 0 || initialCalls > maxRequests) throw new Error('Initial provider HTTP request usage is invalid.');

  let calls = initialCalls;
  let providerResponses = Number.isSafeInteger(initialProviderResponses)&&initialProviderResponses>=0?initialProviderResponses:0;
  let providerFailures = Number.isSafeInteger(initialProviderFailures)&&initialProviderFailures>=0?initialProviderFailures:0;
  let fallbackHttpAttempts = Number.isSafeInteger(initialFallbackHttpAttempts)&&initialFallbackHttpAttempts>=0?initialFallbackHttpAttempts:0;
  let evaluatorHttpAttempts = Number.isSafeInteger(initialEvaluatorHttpAttempts)&&initialEvaluatorHttpAttempts>=0?initialEvaluatorHttpAttempts:0;
  let rateLimitResponses = Number.isSafeInteger(initialRateLimitResponses)&&initialRateLimitResponses>=0?initialRateLimitResponses:0;
  let lastStart = Number.isSafeInteger(lastRequestStartedAt) && lastRequestStartedAt >= 0 ? lastRequestStartedAt : 0;
  let closed = false;
  const lastStartsByProvider = safeTimestampMap(lastRequestStartedByProvider);
  const cooldownsByProvider = safeTimestampMap(providerCooldowns);
  let queue = Promise.resolve();

  async function acquire(signal) {
    throwIfAborted(signal);
    if (closed) throw cancelledError('Live AI request scheduler is closed.');
    const previous = queue;
    let release;
    const slot = new Promise(resolve => { release = resolve; });
    queue = previous.then(() => slot);
    try {
      if (signal?.aborted) throw cancelledError();
      await waitForPromise(previous,signal);
      throwIfAborted(signal);
      if (closed) throw cancelledError('Live AI request scheduler is closed.');
      return release;
    } catch (error) {
      previous.then(() => release(), () => release());
      throw error;
    }
  }

  async function request(send, {
    caseId = 'unknown',
    provider = 'unknown',
    model = null,
    fallback = false,
    purpose = 'falco',
    tier = 0,
    passThroughErrors = false,
    returnOnTerminalRateLimit = false,
    signal: attemptSignal = null
  } = {}) {
    if (typeof send !== 'function') throw new TypeError('Live AI scheduler requires a request callback.');
    const providerKey = safeProvider(provider);
    const combinedSignal = combineSignals(runSignal, attemptSignal);
    const release = await acquire(combinedSignal);
    try {
      throwIfAborted(combinedSignal);
      const control = await readControl();
      if (control?.cancelled) throw cancelledError();
      throwIfAborted(combinedSignal);
      if (closed) throw cancelledError('Live AI request scheduler is closed.');
      if (calls >= maxRequests) {
        throw Object.assign(new Error(`Live AI provider HTTP request cap exhausted (${maxRequests}); increase the cap to resume.`), {
          code:'request_budget_exhausted', source:'provider'
        });
      }

      const nextCall = calls + 1;
      const eventBase = {
        calls:nextCall, caseId, provider:providerKey, model:safeModel(model),
        purpose:purpose==='evaluator'?'evaluator':'falco',fallback:fallback===true, tier:Number.isInteger(tier)&&tier>=0&&tier<=3?tier:0
      };

      // Start the outbound operation immediately after recording the attempt.
      // No pacing timer is allowed between this point and send().
      calls = nextCall;
      const startedAt = now();
      lastStart = startedAt;
      lastStartsByProvider.set(providerKey, startedAt);
      if (fallback === true) fallbackHttpAttempts++;
      if(purpose==='evaluator')evaluatorHttpAttempts++;
      const event = {
        ...eventBase, startedAt, providerHttpAttempts:calls,
        fallbackHttpAttempts,evaluatorHttpAttempts, lastRequestStartedAt:lastStart,
        lastRequestStartedByProvider:plainTimestampMap(lastStartsByProvider)
      };
      try { onAttemptStarted(event); } catch { /* Diagnostics cannot change provider behavior. */ }

      let sendPromise;
      try {
        throwIfAborted(combinedSignal);
        sendPromise = Promise.resolve(send(combinedSignal));
      } catch (error) {
        providerFailures++;
        throw error;
      }
      // Checkpointing is best-effort and must never hold the Worker request open.
      try { Promise.resolve(onAttempt(event)).catch(()=>{}); } catch { /* Diagnostics cannot change provider behavior. */ }

      let result;
      try {
        result = await sendPromise;
      } catch (error) {
        providerFailures++;
        if (combinedSignal?.aborted) throw cancelledError();
        throw error;
      }

      providerResponses++;
      if (providerRateLimit(result)) {
        providerFailures++;
        rateLimitResponses++;
        const quotaType = safeQuotaType(result?.quotaType ?? result?.body?.quotaType);
        const rawRetryAfter = Number(result?.retryAfterSeconds ?? result?.body?.retryAfterSeconds);
        const retryAfterSeconds = Number.isFinite(rawRetryAfter) && rawRetryAfter > 0
          ? Math.min(MAX_RETRY_AFTER_SECONDS, Math.ceil(rawRetryAfter)) : null;
        if (retryAfterSeconds) cooldownsByProvider.set(providerKey, Math.max(cooldownsByProvider.get(providerKey) ?? 0, now() + retryAfterSeconds * 1000));
        const rateLimitEvent = {
          ...event, quotaType, retryAfterSeconds,
          providerCooldowns:plainTimestampMap(cooldownsByProvider)
        };
        try { Promise.resolve(onRateLimit(rateLimitEvent)).catch(()=>{}); } catch { /* Diagnostic persistence is best-effort. */ }
        if (passThroughErrors) return result;
        if (returnOnTerminalRateLimit) return { ...result, terminalError:{ code:'provider_rate_limited', quotaType, retryAfterSeconds } };
        throw Object.assign(new Error('Provider returned a rate limit.'), {
          code:'provider_rate_limited', source:'provider', quotaType, retryAfterSeconds
        });
      }

      if (result?.httpStatus === 200) return result;
      providerFailures++;
      if (passThroughErrors) return result;
      const code = safeCode(result?.body?.error);
      throw Object.assign(new Error(`Provider/runtime returned ${code}.`), {
        code, source:'provider',
        quotaType:safeQuotaType(result?.quotaType ?? result?.body?.quotaType),
        retryAfterSeconds:result?.retryAfterSeconds ?? result?.body?.retryAfterSeconds ?? null
      });
    } catch (error) {
      if (combinedSignal?.aborted && error?.code !== 'cancelled') throw cancelledError();
      throw error;
    } finally {
      release();
    }
  }

  return {
    request,
    close() { closed = true; },
    async drain() { await queue; },
    get calls() { return calls; },
    get lastRequestStartedAt() { return lastStart; },
    get providerCooldowns() { return plainTimestampMap(cooldownsByProvider); },
    getProviderCooldown(provider) { return cooldownsByProvider.get(safeProvider(provider)) ?? 0; },
    snapshot() {
      return {
        calls,
        providerHttpAttempts:calls,
        providerResponses,
        providerFailures,
        fallbackHttpAttempts,
        evaluatorHttpAttempts,
        rateLimitResponses,
        lastRequestStartedAt:lastStart,
        lastRequestStartedByProvider:plainTimestampMap(lastStartsByProvider),
        providerCooldowns:plainTimestampMap(cooldownsByProvider)
      };
    },
    options: { maxRequests }
  };
}

export const LIVE_SCHEDULE_LIMITS = Object.freeze({
  defaultScenarioDelayMs:5_000,
  defaultTurnDelayMs:1_000,
  defaultFallbackDelayMs:1_000,
  maxRetries:MAX_RETRIES,
  maxRetryAfterSeconds:MAX_RETRY_AFTER_SECONDS,
  maxRequests:500
});
