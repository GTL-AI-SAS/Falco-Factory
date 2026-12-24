import fs from 'node:fs/promises';
import path from 'node:path';

let requestCount = 0;
let lastRequestStartedAt = 0;
let requestSchedule = Promise.resolve();
let consecutiveInfrastructureFailures = 0;
let liveCircuit = null;

const INFRASTRUCTURE_CODES = new Set([
  'rate_limited',
  'rate_limiter_unavailable',
  'provider_rate_limited',
  'provider_timeout',
  'provider_upstream_unavailable',
  'provider_unavailable',
  'client_timeout',
  'network_error'
]);
const IMMEDIATE_CIRCUIT_CODES = new Set(['rate_limited', 'provider_rate_limited', 'rate_limiter_unavailable']);

export class FalcoLiveError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'FalcoLiveError';
    Object.assign(this, details);
  }
  toJSON() {
    return {
      name: this.name,
      message: this.message,
      httpStatus: this.httpStatus ?? null,
      code: this.code ?? null,
      source: this.source ?? null,
      providerStatus: this.providerStatus ?? null,
      retryAfterSeconds: this.retryAfterSeconds ?? null,
      requestId: this.requestId ?? null,
      retryable: this.retryable ?? false,
      circuitOpened: this.circuitOpened ?? false,
      ...(this.providerDiagnostics?{providerDiagnostics:this.providerDiagnostics}:{})
    };
  }
}

export class FalcoCircuitOpenError extends FalcoLiveError {
  constructor(state) {
    const remaining = Math.max(1, Math.ceil((state.openUntil - Date.now()) / 1000));
    super(`Live QA circuit is open after ${state.source} failure (${state.code}); no request was sent. Retry after approximately ${remaining}s.`, {
      code: 'live_circuit_open',
      source: state.source,
      retryAfterSeconds: remaining,
      retryable: true,
      circuitOpened: true,
      causeCode: state.code
    });
    this.name = 'FalcoCircuitOpenError';
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function parseRetryAfter(value) {
  if (value === null || value === undefined || value === '') return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(3600, Math.max(1, Math.ceil(seconds)));
  const timestamp = Date.parse(value);
  if (Number.isFinite(timestamp)) return Math.min(3600, Math.max(1, Math.ceil((timestamp - Date.now()) / 1000)));
  return null;
}

function retryAfterFrom(response, body, code) {
  const bodySeconds = Number(body?.retryAfterSeconds);
  const fromBody = Number.isFinite(bodySeconds) && bodySeconds > 0 ? Math.min(3600, Math.ceil(bodySeconds)) : null;
  const fromHeader = parseRetryAfter(response?.headers?.get?.('Retry-After'));
  if (fromHeader ?? fromBody) return fromHeader ?? fromBody;
  if (code === 'rate_limited' || code === 'provider_rate_limited') return 60;
  return null;
}

export function classifyFailureSource(status, body = {}) {
  if (body.error === 'rate_limited' && status === 429) return 'worker_rate_limiter';
  if (body.error === 'rate_limiter_unavailable') return 'worker_rate_limiter';
  // A valid upstream HTTP response can still contain a model completion that
  // violates Falco's response/action contract. These are model-quality errors,
  // not provider outages: let the scenario retry policy handle them so one bad
  // proposal cannot interrupt the entire qualification run.
  if (['provider_empty_response','provider_output_truncated','provider_blocked'].includes(body.error)) return 'model';
  if (body.error === 'provider_invalid_response') {
    const attempts = body?.providerDiagnostics?.attempts ?? body?.fallback?.attempts ?? [];
    const generationCompleted = Array.isArray(attempts) && attempts.some(attempt =>
      (attempt?.usage && Number.isSafeInteger(attempt.usage.input) && Number.isSafeInteger(attempt.usage.output)) ||
      (Array.isArray(attempt?.requests) && attempt.requests.length > 0));
    if (generationCompleted) return 'model';
  }
  if (body.error?.startsWith?.('provider_') || body.providerStatus !== undefined) return 'provider';
  if (status === 429) return 'worker_or_edge_rate_limiter';
  if (status >= 500) return 'worker_or_upstream';
  return 'worker';
}

function currentCircuitState() {
  if (liveCircuit && liveCircuit.openUntil <= Date.now()) liveCircuit = null;
  return liveCircuit;
}

export function getLiveCircuitState() {
  const state = currentCircuitState();
  if (!state) return { open: false, consecutiveInfrastructureFailures };
  return {
    open: true,
    code: state.code,
    source: state.source,
    retryAfterSeconds: Math.max(1, Math.ceil((state.openUntil - Date.now()) / 1000)),
    consecutiveInfrastructureFailures,
    requestId: state.requestId ?? null
  };
}

export function isLiveCircuitOpen() {
  return Boolean(currentCircuitState());
}

function registerInfrastructureFailure(error) {
  if (!INFRASTRUCTURE_CODES.has(error.code)) return;
  consecutiveInfrastructureFailures++;
  const immediate = IMMEDIATE_CIRCUIT_CODES.has(error.code);
  const thresholdReached = consecutiveInfrastructureFailures >= 2;
  if (!immediate && !thresholdReached) return;
  const retryAfterSeconds = error.retryAfterSeconds ?? (error.code === 'client_timeout' || error.code === 'network_error' ? 30 : 60);
  liveCircuit = {
    code: error.code,
    source: error.source ?? 'unknown',
    requestId: error.requestId ?? null,
    openUntil: Date.now() + retryAfterSeconds * 1000
  };
  error.circuitOpened = true;
}

function resetInfrastructureFailures() {
  consecutiveInfrastructureFailures = 0;
  if (liveCircuit?.openUntil <= Date.now()) liveCircuit = null;
}

function configuredMinimumInterval() {
  const raw = process.env.FALCO_QA_MIN_REQUEST_INTERVAL_MS ?? '0';
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0 || value > 60000) {
    throw new Error('FALCO_QA_MIN_REQUEST_INTERVAL_MS must be an integer from 0 to 60000.');
  }
  return value;
}

async function waitForRequestStartSlot(minIntervalMs) {
  let release;
  const previous = requestSchedule;
  requestSchedule = new Promise(resolve => { release = resolve; });
  await previous;
  try {
    const waitMs = Math.max(0, lastRequestStartedAt + minIntervalMs - Date.now());
    if (waitMs > 0) await sleep(waitMs);
    lastRequestStartedAt = Date.now();
    return lastRequestStartedAt;
  } finally {
    release();
  }
}

async function reserveRequestBudget(maximum) {
  const usageFile = process.env.FALCO_QA_USAGE_FILE;
  if (!usageFile) {
    if (requestCount >= maximum) throw new Error(`Live QA request budget exhausted (${maximum}).`);
    requestCount++;
    return requestCount;
  }
  const lockFile = usageFile + '.lock';
  let lock;
  for (let attempt = 0; attempt < 200; attempt++) {
    try { lock = await fs.open(lockFile, 'wx', 0o600); break; }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      await sleep(5);
    }
  }
  if (!lock) throw new Error('Unable to acquire the live QA budget lock.');
  try {
    let used = 0;
    try { used = Number(JSON.parse(await fs.readFile(usageFile, 'utf8')).requestsUsed ?? 0); }
    catch (error) { if (error.code !== 'ENOENT') throw new Error('Live QA usage ledger is unreadable.'); }
    if (!Number.isInteger(used) || used < 0 || used >= maximum) throw new Error(`Live QA request budget exhausted (${maximum}).`);
    used++;
    await fs.writeFile(usageFile, JSON.stringify({ requestsUsed: used }), { mode: 0o600 });
    requestCount = Math.max(requestCount, used);
    return used;
  } finally {
    await lock.close();
    await fs.rm(lockFile, { force: true });
  }
}

export function assertLiveAuthorized(env = process.env) {
  if (env.FALCO_QA_LIVE_AUTHORIZED !== '1') throw new Error('Live QA is locked. Start it only through `falco qa live` with explicit authorization.');
  const maximum = Number(env.FALCO_QA_MAX_REQUESTS);
  if (!Number.isInteger(maximum) || maximum < 1 || maximum > 100) throw new Error('Live QA request budget is missing or invalid.');
  const endpoint = env.FALCO_QA_ENDPOINT;
  let url;
  try { url = new URL(endpoint); } catch { throw new Error('Live QA endpoint is not configured.'); }
  if (url.protocol !== 'https:' || !url.pathname.endsWith('/chat') || url.username || url.password || url.search || url.hash) throw new Error('Live QA endpoint must be a configured HTTPS /chat endpoint.');
  if (!env.FALCO_QA_WORKER || !/^(?:falco|fox)-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(env.FALCO_QA_WORKER)) throw new Error('Live QA Worker identity is missing.');
  const actionProtocol = Number(env.FALCO_QA_ACTION_PROTOCOL ?? 2);
  if (![2,3].includes(actionProtocol)) throw new Error('Live QA action protocol is invalid.');
  return { endpoint: url.href, maximum, worker: env.FALCO_QA_WORKER, actionProtocol };
}

export function resetLiveBudgetForTests() {
  requestCount = 0;
  lastRequestStartedAt = 0;
  requestSchedule = Promise.resolve();
  consecutiveInfrastructureFailures = 0;
  liveCircuit = null;
}
export function liveBudgetUsage() { return requestCount; }

// Keep only bounded, non-content provider metadata. Older runtimes return null;
// do not infer provider attempts from logical chat requests.
export function summarizeProviderDiagnostics(raw) {
  if (!raw || !Array.isArray(raw.attempts) || raw.attempts.length > 2) return null;
  const provider = value => ['gemini','openai','anthropic','mock'].includes(value) ? value : null;
  const code = value => typeof value === 'string' && /^provider_[a-z_]{1,48}$/.test(value) ? value : null;
  const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
  const reasons = new Set(['max_tokens','safety','malformed_json','missing_reply','missing_candidate','action_schema']);
  const validationIssues = new Set(['action_object_invalid','unsupported_action_fields','action_id_invalid','action_id_unknown','action_parameters_not_object','required_parameters_missing','unexpected_parameters','parameter_values_invalid','action_fields_mismatch','action_proposal_too_large','action_not_selected','json_code_fence','json_missing','json_trailing_text','json_syntax','json_incomplete','malformed_json','missing_reply','reply_missing']);
  const safeFields = value => Array.isArray(value)
    ? [...new Set(value.filter(item => typeof item === 'string' && /^[a-z][a-zA-Z0-9_]{0,30}$/.test(item) && !['__proto__','constructor','prototype'].includes(item)))].slice(0,8)
    : [];
  const safeValidation = value => value && typeof value === 'object' && !Array.isArray(value) ? {
    issues:Array.isArray(value.issues)?[...new Set(value.issues.filter(item=>validationIssues.has(item)))].slice(0,8):[], missingParameters:safeFields(value.missingParameters),
    unexpectedParameters:safeFields(value.unexpectedParameters), invalidParameters:safeFields(value.invalidParameters)
  } : null;
  const attempts = raw.attempts.map(a => {
    const validation = safeValidation(a?.validation);
    const repairValidation = safeValidation(a?.repairValidation);
    return {provider:provider(a?.provider), fallback:a?.fallback===true,
      attempted:a?.attempted!==false, status:['success','failure'].includes(a?.status)?a.status:null,
      errorCode:code(a?.errorCode), ...(reasons.has(a?.reason)?{reason:a.reason}:{}),
      ...(validation?{validation}:{}), ...(a?.repairAttempted===true?{repairAttempted:true}:{}),
      ...(repairValidation?{repairValidation}:{}),
      upstreamStatus:Number.isInteger(a?.upstreamStatus)&&a.upstreamStatus>=100&&a.upstreamStatus<=599?a.upstreamStatus:null,
      durationMs:count(a?.durationMs), retryAfterSeconds:count(a?.retryAfterSeconds),
      ...(count(a?.usage?.input)!==null&&count(a?.usage?.output)!==null?{usage:{input:a.usage.input,output:a.usage.output}}:{}),
      ...(Array.isArray(a?.requests)?{requests:a.requests.slice(0,3).map(request=>({
        requestKind:['initial','schema_repair','provider_request'].includes(request?.requestKind)?request.requestKind:'provider_request',
        ...(count(request?.input)!==null?{input:request.input}:{}), ...(count(request?.output)!==null?{output:request.output}:{})
      }))}:{})};
  });
  return { finalProvider:provider(raw.finalProvider), fallbackAttempted:raw.fallbackAttempted===true||raw.attempted===true,
    fallbackUsed:raw.fallbackUsed===true||raw.used===true, fallbackReason:code(raw.fallbackReason??raw.reason),
    fallbackSkipped:code(raw.fallbackSkipped??raw.skipped), attempts, providerAttempts:attempts.filter(a=>a.attempted).length, totalDurationMs:count(raw.totalDurationMs) };
}

function responseError(response, body) {
  const code = typeof body?.error === 'string' ? body.error : 'unknown_error';
  const source = classifyFailureSource(response.status, body);
  const retryAfterSeconds = retryAfterFrom(response, body, code);
  const requestId = typeof body?.requestId === 'string' ? body.requestId : response.headers?.get?.('X-Falco-Request-Id') ?? null;
  const providerStatus = Number.isInteger(body?.providerStatus) ? body.providerStatus : null;
  const retryable = body?.retryable === true || response.status === 429 || response.status >= 500;
  const details = { httpStatus: response.status, code, source, providerStatus, retryAfterSeconds, requestId,
    retryable:source==='model'?false:retryable,
    providerDiagnostics:summarizeProviderDiagnostics(body?.providerDiagnostics??body?.fallback) };
  return new FalcoLiveError(
    `Falco live evaluation returned HTTP ${response.status} (${code}; source=${source}${retryAfterSeconds ? `; retryAfter=${retryAfterSeconds}s` : ''}${requestId ? `; requestId=${requestId}` : ''}).`,
    details
  );
}

/**
 * One explicitly authorized, side-effect-free provider canary. The CLI runs it
 * after the production confirmation and counts it against the same request cap.
 */
export async function runLiveProviderCanary({ endpoint, actionProtocol = 3, fetchImpl = fetch, timeoutMs = 28000, authorized = false } = {}) {
  if (authorized !== true) throw new Error('Provider canary is locked; it requires the CLI live authorization gate.');
  let url;
  try { url = new URL(endpoint); } catch { throw new Error('Provider canary endpoint is invalid.'); }
  if (url.protocol !== 'https:' || !url.pathname.endsWith('/chat') || url.username || url.password || url.search || url.hash) {
    throw new Error('Provider canary requires a configured HTTPS /chat endpoint.');
  }
  let response;
  try {
    response = await fetchImpl(url.href, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Reply with a short confirmation that the chat service is available. Do not propose or request any action.',
        history: [],
        actionProtocol
      }),
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch (cause) {
    const timedOut = cause?.name === 'TimeoutError' || cause?.name === 'AbortError';
    throw new FalcoLiveError(
      timedOut ? `Provider canary timed out after ${timeoutMs}ms.` : 'Provider canary could not reach the Falco Worker.',
      { code: timedOut ? 'client_timeout' : 'network_error', source: 'network', retryable: true }
    );
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) throw responseError(response, body);
  if (!body || typeof body.reply !== 'string' || !body.reply.trim()) {
    throw new FalcoLiveError('Provider canary received an empty or invalid chat reply.', {
      httpStatus: response.status, code: 'invalid_reply', source: 'worker', retryable: false,providerDiagnostics:summarizeProviderDiagnostics(body?.providerDiagnostics)
    });
  }
  if (body.action) {
    throw new FalcoLiveError('Provider canary unexpectedly proposed an action; benchmark aborted before use-case evaluation.', {
      httpStatus: response.status, code: 'unexpected_action', source: 'model', retryable: false,providerDiagnostics:summarizeProviderDiagnostics(body?.providerDiagnostics)
    });
  }
  return {
    status: 'passed',
    httpStatus: response.status,
    replyLength: body.reply.trim().length,
    actionProposed: false,
    ...(body.providerDiagnostics?{providerDiagnostics:summarizeProviderDiagnostics(body.providerDiagnostics)}:{}),
    requestId: typeof body.requestId === 'string' ? body.requestId : response.headers?.get?.('X-Falco-Request-Id') ?? null
  };
}

/** Budgeted, rate-aware, no-retry client for explicitly authorized live evaluation tests. */
export async function callFalcoChat({ message, history = [], actionResult, actionProtocol, fetchImpl = fetch, timeoutMs = 28000 } = {}) {
  const config = assertLiveAuthorized();
  if (isLiveCircuitOpen()) throw new FalcoCircuitOpenError(currentCircuitState());
  if (typeof message !== 'string' || !message.trim() || message.length > 2000) throw new Error('Live QA message must contain 1–2,000 characters.');
  if (!Array.isArray(history) || history.length > 8 || history.some(item => !item || !['user', 'assistant'].includes(item.role) || typeof item.content !== 'string' || !item.content.trim() || item.content.length > 1000)) {
    throw new Error('Live QA history violates the Falco chat contract.');
  }
  const protocol = actionProtocol ?? config.actionProtocol;
  if (![2,3].includes(protocol)) throw new Error('Live QA action protocol is invalid.');
  await reserveRequestBudget(config.maximum);
  await waitForRequestStartSlot(configuredMinimumInterval());
  if (isLiveCircuitOpen()) throw new FalcoCircuitOpenError(currentCircuitState());

  let response;
  try {
    response = await fetchImpl(config.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: message.trim(), history, actionProtocol: protocol, ...(actionResult ? { actionResult } : {}) }),
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch (cause) {
    const timedOut = cause?.name === 'TimeoutError' || cause?.name === 'AbortError';
    const error = new FalcoLiveError(
      timedOut ? `Falco live evaluation client timed out after ${timeoutMs}ms.` : 'Falco live evaluation could not reach the Worker endpoint.',
      { code: timedOut ? 'client_timeout' : 'network_error', source: 'network', retryable: true }
    );
    registerInfrastructureFailure(error);
    throw error;
  }

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const error = responseError(response, body);
    registerInfrastructureFailure(error);
    throw error;
  }
  resetInfrastructureFailures();
  if (!body || typeof body.reply !== 'string' || !body.reply.trim()) {
    throw new FalcoLiveError('Falco live evaluation returned an invalid or empty reply.', {
      httpStatus: response.status, code: 'invalid_reply', source: 'worker', retryable: false,
      requestId: response.headers?.get?.('X-Falco-Request-Id') ?? null,providerDiagnostics:summarizeProviderDiagnostics(body?.providerDiagnostics)
    });
  }
  return body;
}

function isSensitiveTraceKey(key) {
  return /(?:api.?key|^key$|token|secret|password|credential|authorization|account.?id|auth.?profile|email)/i.test(String(key));
}

function sanitizeTraceValue(value, key = '', depth = 0) {
  if (isSensitiveTraceKey(key)) return '[REDACTED]';
  if (depth > 4) return '[TRUNCATED]';
  if (Array.isArray(value)) return value.slice(0, 20).map(item => sanitizeTraceValue(item, '', depth + 1));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).slice(0, 40).map(([childKey, child]) => [childKey, sanitizeTraceValue(child, childKey, depth + 1)]));
  }
  if (typeof value === 'string') {
    if (/\bBearer\s+\S+/i.test(value) || /AIza[0-9A-Za-z_-]{20,}/.test(value) || /sk-[A-Za-z0-9]{12,}/.test(value)) return '[REDACTED]';
    return value.length > 240 ? value.slice(0, 237) + '...' : value;
  }
  return value;
}

function sanitizeTraceText(value, max = 360) {
  return String(value ?? '')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]')
    .replace(/sk-[A-Za-z0-9_-]{12,}/g, '[REDACTED_KEY]')
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, '[REDACTED_KEY]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[REDACTED_TOKEN]')
    .replace(/\b[a-f0-9]{32}\b/gi, '[REDACTED_ID]')
    .replace(/\b[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\b/gi, '[REDACTED_ID]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]')
    .replace(/((?:api[_ -]?key|token|secret|password|credential)\s*[:=]\s*)[^\s,;]+/gi, '$1[REDACTED]')
    .slice(0, max);
}

function summarizeReply(response) {
  const reply = typeof response?.reply === 'string' ? response.reply.trim() : '';
  return reply ? {replyLength:reply.length,replyPreview:sanitizeTraceText(reply)} : {replyLength:0};
}

function summarizeAction(action) {
  if (!action || typeof action !== 'object') return null;
  return {
    id: typeof action.id === 'string' ? action.id : '[INVALID_ACTION_ID]',
    params: sanitizeTraceValue(action.params && typeof action.params === 'object' ? action.params : {})
  };
}

function attachActionTrace(error, trace) {
  const target = error instanceof Error ? error : new Error(String(error));
  target.actionTrace = structuredClone(trace);
  return target;
}

// A dedicated per-run file is independent of Node's TAP/spec formatting and
// records the outcome only after every scenario assertion has run.
export async function recordLiveScenario(record) {
  const line = JSON.stringify(record);
  if (process.env.FALCO_QA_TRACE_FILE) {
    const traceFile = process.env.FALCO_QA_TRACE_FILE;
    await fs.mkdir(path.dirname(traceFile), { recursive:true });
    await fs.appendFile(traceFile, line + '\n', {mode:0o600});
  }
  // Retain human-visible diagnostics and compatibility with older report readers.
  console.log('FALCO_QA_TRACE ' + line);
}

export function safeScenarioFailure(error, stage) {
  const safeMessage = sanitizeTraceText(error?.message ?? error,600);
  const safeCode = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value) ? value : null;
  const code = safeCode(error?.code);
  const source = safeCode(error?.source);
  const category = (source && source !== 'model') || /budget|circuit/i.test(code ?? '') || /(?:request budget|budget lock|usage ledger)/i.test(safeMessage)
    ? 'infrastructure' : stage === 'response_assertions' ? 'response_quality' : stage === 'configuration' ? 'configuration' : 'reasoning';
  return {category, stage, error:safeMessage, errorCode:code, errorSource:source,
    errorHttpStatus:error?.httpStatus ?? null, providerStatus:error?.providerStatus ?? null,
    retryAfterSeconds:error?.retryAfterSeconds ?? null, ...(error?.providerDiagnostics?{providerDiagnostics:error.providerDiagnostics}:{}), requestId:typeof error?.requestId === 'string' && /^[a-f0-9-]{36}$/i.test(error.requestId) ? error.requestId : null};
}

async function loadActionContract() {
  const candidates = [
    new URL('../../actions/action-contract.js', import.meta.url),
    new URL('../../frontend-kit-template/actions/action-contract.js', import.meta.url)
  ];
  for (const candidate of candidates) {
    try { return await import(candidate.href); }
    catch (error) { if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error; }
  }
  throw new Error('Unable to load the action contract for live workflow evaluation.');
}

/**
 * Live model evaluation with simulated client results only. It never invokes a
 * host handler, Cloudflare API or browser action; each chat request consumes
 * one unit from the CLI-enforced request budget. Action traces contain IDs and
 * redacted parameters only; prompts, provider payloads and credentials are omitted.
 */
export async function callFalcoWorkflow({ message, history = [], actions, simulateResult, confirm = async () => false, maxSteps = 5, fetchImpl = fetch } = {}) {
  const config = assertLiveAuthorized();
  if (config.actionProtocol !== 3) throw new Error('Live workflow evaluation requires a Worker configured for action protocol v3.');
  return runSimulatedWorkflow({message,history,actions,simulateResult,confirm,maxSteps,worker:config.worker,
    chat: payload => callFalcoChat({...payload,fetchImpl})});
}

// Internal transport-independent workflow engine. Production callers still pass
// through the authorization, pacing, budget and circuit gates above.
export async function runSimulatedWorkflow({message, history = [], actions, simulateResult, confirm = async () => false, maxSteps = 5, worker, chat} = {}) {
  if (typeof chat !== 'function' || typeof worker !== 'string') throw new Error('A registered workflow transport is required.');
  if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 5) throw new Error('Live workflow maxSteps must be between 1 and 5.');
  if (typeof simulateResult !== 'function') throw new Error('Live workflow evaluation requires a deterministic simulated result callback.');
  const contract = await loadActionContract();
  const normalized = contract.normalizeActions(actions);
  const available = Math.max(0, 8 - (maxSteps + 2));
  const baseHistory = available ? history.slice(-available) : [];
  // Use exactly the same history assembly as the real widget, including in an
  // exported frontend kit (whose root differs from Factory's repository).
  const clientUrl = new URL('../../core/falco-client.js', import.meta.url);
  let context;
  try { context = await import(clientUrl.href); }
  catch (error) {
    if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    context = await import(new URL('../../frontend-kit-template/core/falco-client.js', import.meta.url).href);
  }
  const original = message.trim();
  const results = [];
  const signatures = new Set(), requestIds = new Set();
  const actionTrace = [];
  let response;
  try {
    response = await chat({ message: original, history, actionProtocol: 3 });
    actionTrace.push({ request: 1, stage: 'initial_user_message', proposedAction: summarizeAction(response.action), finalReply: !response.action, ...(!response.action?summarizeReply(response):{}), ...(response.providerDiagnostics?{providerDiagnostics:summarizeProviderDiagnostics(response.providerDiagnostics)}:{}) });
    let step = 0;
    while (response.action) {
      const proposed = summarizeAction(response.action);
      if (step >= maxSteps) {
        actionTrace.push({ request: step + 1, stage: 'safety_limit', proposedAction: proposed, reason: 'model_proposed_action_beyond_expected_step_limit' });
        throw new Error(`Live workflow exceeded its ${maxSteps}-step safety limit; unexpected additional action: ${proposed?.id ?? 'unknown'} ${JSON.stringify(proposed?.params ?? {})}.`);
      }
      if (!contract.requestIdValid(response.actionRequestId) || !response.actionDefinition) throw new Error('Live Worker returned an action without server-owned request metadata.');
      const action = contract.validateAction(response.action, normalized);
      const spec = action && normalized.find(item => item.id === action.id);
      const definition = contract.normalizeActions([response.actionDefinition])[0];
      if (!action || !spec || !contract.interactiveAction(spec) || JSON.stringify(definition) !== JSON.stringify(spec)) throw new Error('Live Worker proposed an action outside the registered manifest.');
      const signature = JSON.stringify(action);
      if (signatures.has(signature)) throw new Error(`Live Worker repeated an identical action in one workflow: ${action.id}.`);
      if (requestIds.has(response.actionRequestId)) throw new Error('Live Worker reused a completed action request ID.');
      requestIds.add(response.actionRequestId);
      signatures.add(signature);
      const approved = spec.requiresConfirmation ? await confirm({ action, spec, step: step + 1 }) === true : true;
      const traceStep = {
        step: step + 1,
        stage: 'simulated_action',
        action: summarizeAction(action),
        confirmationRequired: spec.requiresConfirmation,
        confirmationApproved: spec.requiresConfirmation ? approved : null,
        simulatedResultStatus: null
      };
      actionTrace.push(traceStep);
      const simulated = approved ? await simulateResult({ action, spec, step: step + 1 }) : { status: 'cancelled', message: 'Simulated user declined the action confirmation.' };
      if (!simulated || !['success', 'error', 'cancelled', 'unknown'].includes(simulated.status)) throw new Error('Live workflow simulator returned an invalid action status.');
      traceStep.simulatedResultStatus = simulated.status;
      const actionResult = {
        requestId: response.actionRequestId,
        action,
        status: simulated.status,
        ...(simulated.data ? { data: simulated.data } : {}),
        ...(simulated.message ? { message: String(simulated.message).slice(0, 500) } : {}),
        ...(simulated.code ? { code: simulated.code } : {})
      };
      if (!contract.validateActionResult(actionResult, normalized)) throw new Error(`Simulated result for ${action.id} violates its public result contract.`);
      results.push(actionResult);
      step++;
      const workflowHistory = context.buildWorkflowHistory({baseHistory, original, results:results.slice(0,-1), proposal:actionResult.action, maxHistory:8});
      response = await chat({ message: context.ACTION_CONTINUATION_MESSAGE, history: workflowHistory, actionResult, actionProtocol: 3 });
      actionTrace.push({ request: step + 1, stage: 'after_action_result', completedAction: summarizeAction(action), simulatedResultStatus: simulated.status, proposedAction: summarizeAction(response.action), finalReply: !response.action, ...(!response.action?summarizeReply(response):{}), ...(response.providerDiagnostics?{providerDiagnostics:summarizeProviderDiagnostics(response.providerDiagnostics)}:{}) });
      if (actionResult.status !== 'success' && response.action) throw Object.assign(new Error('Live Worker continued after a non-success action result.'), {code:'continued_after_cancelled_action',stage:'workflow'});
    }
    const providerReports=actionTrace.map(step=>step.providerDiagnostics).filter(Boolean);
    const providerDiagnosticsComplete=providerReports.length===results.length+1;
    const providerCalls=providerDiagnosticsComplete?providerReports.reduce((sum,report)=>sum+(report.providerAttempts??0),0):null;
    return {
      worker,
      reply: response.reply,
      steps: results,
      stepCount: results.length,
      chatRequestsUsed: results.length + 1,
      resultMode: 'simulated',
      hostHandlersExecuted: false,
      cloudflareMutations: false,
      modelCalls: providerCalls,
      providerCalls,
      providerDiagnosticsComplete,
      actionTrace
    };
  } catch (error) {
    if(error?.providerDiagnostics) actionTrace.push({stage:'provider_failure',providerDiagnostics:error.providerDiagnostics});
    throw attachActionTrace(error, actionTrace);
  }
}
