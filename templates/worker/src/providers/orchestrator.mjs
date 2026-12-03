import { ProviderError } from './shared.mjs';

const PROVIDER_KEYS = Object.freeze({
  openai: 'OPENAI_API_KEY',
  gemini: 'GEMINI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
});
// Bound the entire provider attempt, including body parsing. The adapter receives
// the same cancellation signal so its network request is aborted as well.
async function bounded(work, ms, parent) {
  const controller = new AbortController();
  let timer, abort;
  try {
    return await Promise.race([new Promise((_, reject) => {
      abort = () => { controller.abort(); reject(new ProviderError('provider_cancelled',499)); };
      if (parent?.aborted) return abort();
      parent?.addEventListener('abort',abort,{once:true});
      timer = setTimeout(() => { controller.abort(); reject(new ProviderError('provider_timeout',504)); },ms);
    }), Promise.resolve().then(() => {
      if (controller.signal.aborted) throw new ProviderError('provider_cancelled',499);
      return work(controller.signal);
    })]);
  } finally { clearTimeout(timer); parent?.removeEventListener('abort',abort); }
}
const MODEL_ID = /^[\w.:-]{2,100}$/;
const TOTAL_DEADLINE_MS = 20_000;
const PRIMARY_TIMEOUT_MS = 12_000;
const FALLBACK_TIMEOUT_MS = 8_000;

export function fallbackStatus(env = {}) {
  const rawEnabled = env.FALCO_FALLBACK_ENABLED;
  const enabled = rawEnabled === 'true';
  if (rawEnabled !== undefined && rawEnabled !== 'true' && rawEnabled !== 'false') {
    return { enabled: true, valid: false, reason: 'invalid_configuration', credentialConfigured: false };
  }
  if (!enabled) return { enabled: false, valid: true, onRateLimit: false, credentialConfigured: Boolean(env.FALLBACK_API_KEY) };
  const provider = env.FALCO_FALLBACK_PROVIDER;
  const model = env.FALCO_FALLBACK_MODEL;
  const rawRateLimit = env.FALCO_FALLBACK_ON_RATE_LIMIT;
  const valid = Object.hasOwn(PROVIDER_KEYS, provider) && typeof model === 'string' && MODEL_ID.test(model) &&
    (rawRateLimit === undefined || rawRateLimit === 'true' || rawRateLimit === 'false');
  const key = env.FALLBACK_API_KEY;
  const credentialConfigured = typeof key === 'string' && key.length > 0 && key.length <= 1024 && !/[\r\n\0]/.test(key);
  return { enabled: true, valid, ...(valid ? { provider, model, onRateLimit: rawRateLimit === 'true' } : {}), credentialConfigured,
    ...(valid ? {} : { reason: 'invalid_configuration' }) };
}

export function isFallbackEligible(error, { onRateLimit = false } = {}) {
  if (!(error instanceof ProviderError) || error.code === 'provider_cancelled') return false;
  if (['provider_timeout', 'provider_unavailable', 'provider_upstream_unavailable'].includes(error.code)) return true;
  return error.code === 'provider_rate_limited' && onRateLimit === true;
}

/**
 * Executes one primary request and, only for classified transient provider failures,
 * one bounded fallback request. The same logical history and action-result payload
 * are passed to both attempts; this layer never executes client actions.
 */
export async function runWithFallback({ env, context, run, signal, beforeFallback, now = () => Date.now() } = {}) {
  if (typeof run !== 'function') throw new TypeError('A provider execution function is required.');
  const startedAt = now();
  const deadline = startedAt + TOTAL_DEADLINE_MS;
  const config = fallbackStatus(env);
  const attempts = [];

  async function execute(provider, model, apiKey, fallback) {
    if (signal?.aborted) throw new ProviderError('provider_cancelled', 499);
    const remaining = deadline - now();
    const timeoutMs = Math.min(fallback ? FALLBACK_TIMEOUT_MS : PRIMARY_TIMEOUT_MS, remaining);
    if (timeoutMs < 1) throw new ProviderError('provider_timeout', 504);
    const attemptStarted = now();
    const attemptEnv = fallback
      ? { ...env, PROVIDER: provider, MODEL: model, [PROVIDER_KEYS[provider]]: apiKey }
      : env;
    const attemptUsage = { input:0, output:0, known:false };
    const report = metrics => {
      if (Number.isSafeInteger(metrics?.input) && Number.isSafeInteger(metrics?.output)) {
        attemptUsage.input += metrics.input;
        attemptUsage.output += metrics.output;
        attemptUsage.known = true;
      }
      context.report?.(metrics);
    };
    try {
      const value = await bounded(attemptSignal => run({ ...context, env: attemptEnv, timeoutMs, signal:attemptSignal, report }),timeoutMs,signal);
      attempts.push({ provider, model, fallback, status: 'success', durationMs: Math.max(0, now() - attemptStarted),
        ...(attemptUsage.known?{usage:{input:attemptUsage.input,output:attemptUsage.output}}:{}) });
      return value;
    } catch (error) {
      attempts.push({ provider, model, fallback, attempted:error?.code!=='provider_not_configured', status: 'failure',
        errorCode:error instanceof ProviderError?error.code:'provider_error',
        ...(error instanceof ProviderError&&error.upstreamStatus?{upstreamStatus:error.upstreamStatus}:{}),
        ...(error instanceof ProviderError&&error.reason?{reason:error.reason}:{}),
        ...(error instanceof ProviderError&&error.retryAfter?{retryAfterSeconds:error.retryAfter}:{}),
        durationMs:Math.max(0,now()-attemptStarted),
        ...(attemptUsage.known?{usage:{input:attemptUsage.input,output:attemptUsage.output}}:{}) });
      throw error;
    }
  }

  const primaryProvider = env.PROVIDER;
  const primaryModel = env.MODEL;
  try {
    const value = await execute(primaryProvider, primaryModel, null, false);
    return { value, diagnostics: { primaryProvider, primaryModel, finalProvider: primaryProvider, fallbackEnabled: config.enabled,
      ...(config.valid&&config.enabled?{fallbackProvider:config.provider,fallbackModel:config.model}:{}),
      fallbackAttempted: false, fallbackUsed: false, attempts, totalDurationMs: Math.max(0, now() - startedAt) } };
  } catch (primaryError) {
    const eligible = isFallbackEligible(primaryError, config);
    const canFallback = config.enabled && config.valid && config.credentialConfigured && eligible && !signal?.aborted && now() < deadline;
    const baseDiagnostics = { primaryProvider, primaryModel, finalProvider: null, fallbackEnabled: config.enabled,
      fallbackAttempted: false, fallbackUsed: false, fallbackReason: eligible ? primaryError.code : null,
      ...(config.enabled && !config.valid ? { fallbackSkipped: 'invalid_configuration' } : {}),
      ...(config.enabled && config.valid && !config.credentialConfigured && eligible ? { fallbackSkipped: 'missing_credential' } : {}),
      ...(config.enabled&&config.valid?{fallbackProvider:config.provider,fallbackModel:config.model}:{}),
      attempts, totalDurationMs: Math.max(0, now() - startedAt) };
    if (!canFallback) {
      if (primaryError && typeof primaryError === 'object') primaryError.fallbackDiagnostics = baseDiagnostics;
      throw primaryError;
    }
    if (beforeFallback) {
      let authorization;
      try { authorization = await bounded(() => beforeFallback(),Math.max(1,deadline-now()),signal); }
      catch { authorization = { allowed:false, reason:'budget_unavailable' }; }
      if (authorization?.allowed !== true) {
        const reason = authorization?.reason === 'budget_exhausted' ? 'provider_budget_exhausted'
          : authorization?.reason === 'provider_circuit_open' ? 'provider_circuit_open' : 'provider_budget_unavailable';
        if (primaryError && typeof primaryError === 'object') primaryError.fallbackDiagnostics = {
          ...baseDiagnostics, fallbackSkipped:reason, attempts, totalDurationMs:Math.max(0,now()-startedAt)
        };
        throw primaryError;
      }
    }
    try {
      const value = await execute(config.provider, config.model, env.FALLBACK_API_KEY, true);
      return { value, diagnostics: { ...baseDiagnostics, finalProvider: config.provider, fallbackAttempted: true,
        fallbackUsed: true, fallbackProvider: config.provider, fallbackModel: config.model,
        attempts, totalDurationMs: Math.max(0, now() - startedAt) } };
    } catch (fallbackError) {
      if (fallbackError && typeof fallbackError === 'object') fallbackError.fallbackDiagnostics = {
        ...baseDiagnostics, fallbackAttempted: true, fallbackUsed: false, fallbackProvider: config.provider,
        fallbackModel: config.model, fallbackErrorCode: fallbackError instanceof ProviderError ? fallbackError.code : 'provider_error',
        attempts, totalDurationMs: Math.max(0, now() - startedAt)
      };
      throw fallbackError;
    }
  }
}
