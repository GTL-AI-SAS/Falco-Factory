import { ProviderError } from './shared.mjs';

const PROVIDER_KEYS = Object.freeze({
  openai: 'OPENAI_API_KEY',
  gemini: 'GEMINI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
});
const FALLBACK_SECRET_BINDINGS = Object.freeze([
  'FALCO_FALLBACK_1_API_KEY',
  'FALCO_FALLBACK_2_API_KEY',
  'FALCO_FALLBACK_3_API_KEY',
]);
const MODEL_ID = /^[\w.:-]{2,100}$/;
const DEFAULT_TOTAL_DEADLINE_MS = 27_000;
const DEFAULT_PRIMARY_TIMEOUT_MS = 12_000;
const DEFAULT_FALLBACK_TIMEOUT_MS = 5_000;

function timeoutProfile(env = {}) {
  const read = (key, fallback, min, max) => {
    const value = Number(env[key]);
    return Number.isSafeInteger(value) && value >= min && value <= max ? value : fallback;
  };
  // Local fallback pacing is separate from provider inference time. The longer
  // inference budgets are enabled only for Studio Live qualification.
  const fallbackDelayMs=read('FALCO_LOCAL_QA_FALLBACK_DELAY_MS',0,0,5_000);
  if (env.FALCO_LOCAL_QA !== 'true') return {
    totalDeadlineMs:DEFAULT_TOTAL_DEADLINE_MS,
    primaryTimeoutMs:DEFAULT_PRIMARY_TIMEOUT_MS,
    fallbackTimeoutMs:DEFAULT_FALLBACK_TIMEOUT_MS,
    fallbackDelayMs
  };
  // Deployed Workers never receive the local marker and retain the
  // production-safe 27s / 12s / 5s defaults.
  const primaryTimeoutMs = read('FALCO_LOCAL_QA_PRIMARY_TIMEOUT_MS',30_000,1_000,60_000);
  const fallbackTimeoutMs = read('FALCO_LOCAL_QA_FALLBACK_TIMEOUT_MS',15_000,1_000,30_000);
  const minimumTotal = primaryTimeoutMs + fallbackTimeoutMs;
  const totalDeadlineMs = read('FALCO_LOCAL_QA_TOTAL_DEADLINE_MS',90_000,minimumTotal,180_000);
  return {totalDeadlineMs,primaryTimeoutMs,fallbackTimeoutMs,fallbackDelayMs};
}
const PROVIDERS = new Set(Object.keys(PROVIDER_KEYS));

function waitWithSignal(ms, signal) {
  if (ms <= 0) return Promise.resolve();
  if (signal?.aborted) return Promise.reject(new ProviderError('provider_cancelled',499));
  return new Promise((resolve,reject) => {
    const cleanup = () => { clearTimeout(timer); signal?.removeEventListener('abort',abort); };
    const timer = setTimeout(() => { cleanup(); resolve(); },ms);
    const abort = () => { cleanup(); reject(new ProviderError('provider_cancelled',499)); };
    signal?.addEventListener('abort',abort,{once:true});
  });
}

function validSecret(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 1024 && !/[\r\n\0]/.test(value);
}
function providerAttemptId() {
  try { return globalThis.crypto?.randomUUID?.() ?? null; } catch { return null; }
}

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

function normalizeChain(env = {}) {
  if (env.FALCO_FALLBACK_CHAIN_JSON !== undefined) {
    if (env.FALCO_FALLBACK_ENABLED !== undefined && env.FALCO_FALLBACK_ENABLED !== 'true' && env.FALCO_FALLBACK_ENABLED !== 'false') {
      return {enabled:true,valid:false,reason:'invalid_configuration',entries:[]};
    }
    if (typeof env.FALCO_FALLBACK_CHAIN_JSON !== 'string' || env.FALCO_FALLBACK_CHAIN_JSON.length > 2048) {
      return {enabled:true,valid:false,reason:'invalid_configuration',entries:[]};
    }
    let raw;
    try { raw = JSON.parse(env.FALCO_FALLBACK_CHAIN_JSON); } catch {
      return { enabled:true, valid:false, reason:'invalid_configuration', entries:[] };
    }
    if (!Array.isArray(raw) || raw.length < 1 || raw.length > 3) {
      return { enabled:true, valid:false, reason:'invalid_configuration', entries:[] };
    }
    const usedBindings = new Set();
    const entries = [];
    for (let i = 0; i < raw.length; i++) {
      const item = raw[i];
      const expectedBinding = FALLBACK_SECRET_BINDINGS[i];
      if (!item || typeof item !== 'object' || Array.isArray(item) ||
          Object.keys(item).some(key => !['provider','model','secretBinding','onRateLimit'].includes(key)) ||
          !PROVIDERS.has(item.provider) || typeof item.model !== 'string' || !MODEL_ID.test(item.model) ||
          item.secretBinding !== expectedBinding || usedBindings.has(item.secretBinding) ||
          (item.onRateLimit !== undefined && typeof item.onRateLimit !== 'boolean')) {
        return { enabled:true, valid:false, reason:'invalid_configuration', entries:[] };
      }
      usedBindings.add(item.secretBinding);
      entries.push({ provider:item.provider, model:item.model, secretBinding:item.secretBinding,
        onRateLimit:item.onRateLimit === true, credentialConfigured:validSecret(env[item.secretBinding]) });
    }
    if(env.FALCO_FALLBACK_ENABLED==='false') return {enabled:false,valid:true,entries:[],credentialConfigured:false};
    return { enabled:true, valid:true, entries, credentialConfigured:entries.every(item=>item.credentialConfigured) };
  }

  const rawEnabled = env.FALCO_FALLBACK_ENABLED;
  const enabled = rawEnabled === 'true';
  if (rawEnabled !== undefined && rawEnabled !== 'true' && rawEnabled !== 'false') {
    return { enabled:true, valid:false, reason:'invalid_configuration', entries:[], credentialConfigured:false };
  }
  if (!enabled) return { enabled:false, valid:true, entries:[], credentialConfigured:false };
  const provider = env.FALCO_FALLBACK_PROVIDER;
  const model = env.FALCO_FALLBACK_MODEL;
  const rawRateLimit = env.FALCO_FALLBACK_ON_RATE_LIMIT;
  const valid = PROVIDERS.has(provider) && typeof model === 'string' && MODEL_ID.test(model) &&
    (rawRateLimit === undefined || rawRateLimit === 'true' || rawRateLimit === 'false');
  const credentialConfigured = validSecret(env.FALLBACK_API_KEY);
  const entries = valid ? [{ provider, model, secretBinding:'FALLBACK_API_KEY',
    onRateLimit:rawRateLimit === 'true', credentialConfigured }] : [];
  return { enabled:true, valid, ...(valid ? { provider, model, onRateLimit:rawRateLimit === 'true' } : {}),
    credentialConfigured, entries, ...(valid ? {} : { reason:'invalid_configuration' }) };
}

export function fallbackStatus(env = {}) {
  const config = normalizeChain(env);
  if (!config.enabled) return {enabled:false,valid:true,onRateLimit:false,credentialConfigured:false};
  const first = config.entries?.[0];
  return {
    enabled:true,
    valid:config.valid === true,
    ...(first ? { provider:first.provider, model:first.model, onRateLimit:first.onRateLimit } : {}),
    entries:(config.entries || []).map(({provider,model,onRateLimit,credentialConfigured})=>({provider,model,onRateLimit,credentialConfigured})),
    credentialConfigured:config.credentialConfigured === true,
    ...(config.reason ? {reason:config.reason} : {}),
  };
}

export function isFallbackEligible(error, { onRateLimit = false } = {}) {
  if (!(error instanceof ProviderError) || error.code === 'provider_cancelled') return false;
  if (['provider_timeout', 'provider_unavailable', 'provider_upstream_unavailable'].includes(error.code)) return true;
  if (error.code === 'provider_invalid_response' && ['action_schema','malformed_json','missing_reply'].includes(error.reason)) return true;
  return error.code === 'provider_rate_limited' && onRateLimit === true;
}

/**
 * Executes the primary provider, followed by an ordered chain of up to three
 * independent fallback credentials. Only model-generation calls are retried;
 * this layer never invokes or repeats Studio host actions.
 *
 * The exact same conversation/action-result context is passed to every tier.
 */
export async function runWithFallback({ env, context, run, signal, beforeFallback, now = () => Date.now() } = {}) {
  if (typeof run !== 'function') throw new TypeError('A provider execution function is required.');
  const startedAt = now();
  const timeouts = timeoutProfile(env);
  const deadline = startedAt + timeouts.totalDeadlineMs;
  const config = normalizeChain(env);
  const attempts = [];
  const metadata = {
    requestId:typeof context?.requestId === 'string' ? context.requestId : null,
    workflowId:typeof context?.workflowId === 'string' ? context.workflowId : null,
    actionRequestId:typeof context?.actionResult?.requestId === 'string' ? context.actionResult.requestId : null,
    step:Number.isInteger(context?.workflowStep) ? context.workflowStep : null,
    continuation:Boolean(context?.actionResult),
  };

  async function execute(provider, model, apiKey, fallback, tier) {
    if (signal?.aborted) throw new ProviderError('provider_cancelled', 499);
    const remaining = deadline - now();
    const timeoutMs = Math.min(fallback ? timeouts.fallbackTimeoutMs : timeouts.primaryTimeoutMs, remaining);
    if (timeoutMs < 1) throw new ProviderError('provider_timeout', 504);
    const attemptStarted = now();
    const attemptEnv = fallback
      ? { ...env, PROVIDER:provider, MODEL:model, [PROVIDER_KEYS[provider]]:apiKey }
      : env;
    const attemptUsage = { input:0, output:0, known:false, requests:[] };
    const report = metrics => {
      if (Number.isSafeInteger(metrics?.input) && Number.isSafeInteger(metrics?.output) &&
          metrics.input >= 0 && metrics.output >= 0) {
        attemptUsage.input += metrics.input;
        attemptUsage.output += metrics.output;
        attemptUsage.known = true;
        attemptUsage.requests.push({
          requestKind:['initial','schema_repair'].includes(metrics.requestKind) ? metrics.requestKind : 'provider_request',
          input:metrics.input, output:metrics.output,
          ...(Number.isSafeInteger(metrics.promptTokensEstimate)&&metrics.promptTokensEstimate>=0
            ? {estimatedPromptTokens:metrics.promptTokensEstimate} : {})
        });
      }
      context.report?.(metrics);
    };
    const attemptId = providerAttemptId();
    try {
      const value = await bounded(attemptSignal => run({ ...context, env:attemptEnv, timeoutMs,
        signal:attemptSignal, report, attemptId }),timeoutMs,signal);
      attempts.push({ ...(attemptId?{attemptId}:{}), provider, model, fallback, tier,
        status:'success', retryable:false, durationMs:Math.max(0,now()-attemptStarted),
        ...(context?.proposalRepairState?.attempted===true?{repairAttempted:true,
          ...(context.proposalRepairState.validation?{repairValidation:context.proposalRepairState.validation}:{})}:{}),
        ...metadata, ...(attemptUsage.known?{usage:{input:attemptUsage.input,output:attemptUsage.output},requests:attemptUsage.requests}:{}) });
      return value;
    } catch (error) {
      attempts.push({ ...(attemptId?{attemptId}:{}), provider, model, fallback, tier,
        attempted:error?.code!=='provider_not_configured', status:'failure',
        errorCode:error instanceof ProviderError?error.code:'provider_error',
        retryable:error instanceof ProviderError && error.retryable === true,
        ...(error instanceof ProviderError&&error.upstreamStatus?{upstreamStatus:error.upstreamStatus}:{}),
        ...(error instanceof ProviderError&&error.reason?{reason:error.reason}:{}),
        ...(error instanceof ProviderError&&error.validation?{validation:error.validation}:{}),
        ...(context?.proposalRepairState?.attempted===true?{repairAttempted:true,
          ...(context.proposalRepairState.validation?{repairValidation:context.proposalRepairState.validation}:{})}:{}),
        ...(error instanceof ProviderError&&error.retryAfter?{retryAfterSeconds:error.retryAfter}:{}),
        ...(error instanceof ProviderError&&error.quotaType?{quotaType:error.quotaType}:{}),
        durationMs:Math.max(0,now()-attemptStarted), ...metadata,
        ...(attemptUsage.known?{usage:{input:attemptUsage.input,output:attemptUsage.output},requests:attemptUsage.requests}:{}) });
      throw error;
    }
  }

  const usageSummary = () => {
    const known = attempts.filter(attempt=>attempt.usage);
    if (!known.length) return { providerRequestCount:attempts.reduce((sum,attempt)=>sum+(attempt.requests?.length??0),0) };
    return {
      providerRequestCount:attempts.reduce((sum,attempt)=>sum+(attempt.requests?.length??0),0),
      usage:{
        input:known.reduce((sum,attempt)=>sum+attempt.usage.input,0),
        output:known.reduce((sum,attempt)=>sum+attempt.usage.output,0)
      }
    };
  };

  const primaryProvider = env.PROVIDER;
  const primaryModel = env.MODEL;
  try {
    const value = await execute(primaryProvider,primaryModel,null,false,0);
    return { value, diagnostics:{
      ...metadata, primaryProvider, primaryModel, finalProvider:primaryProvider,
      fallbackEnabled:config.enabled, fallbackCount:config.entries.length,
      fallbackAttempted:false, fallbackUsed:false, attempts, ...usageSummary(),
      totalDurationMs:Math.max(0,now()-startedAt),
    } };
  } catch (primaryError) {
    let lastError = primaryError;
    let fallbackAttempted = false;
    const base = {
      ...metadata, primaryProvider, primaryModel, finalProvider:null,
      fallbackEnabled:config.enabled, fallbackCount:config.entries.length,
      fallbackAttempted:false, fallbackUsed:false, fallbackReason:primaryError?.code ?? 'provider_error',
    };
    if (signal?.aborted || !config.enabled || !config.valid || !config.credentialConfigured ||
        !config.entries.some(entry => isFallbackEligible(primaryError,{onRateLimit:entry.onRateLimit === true}))) {
      const diagnostics = { ...base,
        ...(config.enabled&&!config.valid?{fallbackSkipped:'invalid_configuration'}:{}),
        ...(config.enabled&&config.valid&&!config.credentialConfigured?{fallbackSkipped:'missing_credential'}:{}),
        attempts,...usageSummary(),totalDurationMs:Math.max(0,now()-startedAt) };
      if (lastError && typeof lastError === 'object') lastError.fallbackDiagnostics = diagnostics;
      throw lastError;
    }

    for (let index = 0; index < config.entries.length; index++) {
      const entry = config.entries[index];
      if (!isFallbackEligible(lastError,{onRateLimit:entry.onRateLimit})) continue;
      if (now() >= deadline || signal?.aborted) break;
      if (beforeFallback) {
        let authorization;
        try { authorization = await bounded(() => beforeFallback({tier:index+1,provider:entry.provider,model:entry.model}),Math.max(1,deadline-now()),signal); }
        catch { authorization = { allowed:false, reason:'budget_unavailable' }; }
        if (authorization?.allowed !== true) {
          const reason = authorization?.reason === 'budget_exhausted' ? 'provider_budget_exhausted'
            : authorization?.reason === 'provider_circuit_open' ? 'provider_circuit_open' : 'provider_budget_unavailable';
          const diagnostics = { ...base, fallbackAttempted, fallbackUsed:false, fallbackSkipped:reason,
            attempts,...usageSummary(),totalDurationMs:Math.max(0,now()-startedAt) };
          if (lastError && typeof lastError === 'object') lastError.fallbackDiagnostics = diagnostics;
          throw lastError;
        }
      }
      if (timeouts.fallbackDelayMs > 0) {
        console.log(JSON.stringify({event:'falco_fallback_delay',status:'started',requestId:metadata.requestId,
          caseId:context?.caseId,provider:entry.provider,model:entry.model,tier:index+1,waitMs:timeouts.fallbackDelayMs}));
        await waitWithSignal(timeouts.fallbackDelayMs,signal);
        console.log(JSON.stringify({event:'falco_fallback_delay',status:'completed',requestId:metadata.requestId,
          caseId:context?.caseId,provider:entry.provider,model:entry.model,tier:index+1,waitMs:timeouts.fallbackDelayMs}));
      }
      fallbackAttempted = true;
      try {
        const value = await execute(entry.provider,entry.model,env[entry.secretBinding],true,index+1);
        return { value, diagnostics:{
          ...base, finalProvider:entry.provider, fallbackAttempted:true, fallbackUsed:true,
          fallbackTier:index+1, fallbackProvider:entry.provider, fallbackModel:entry.model,
          attempts,...usageSummary(),totalDurationMs:Math.max(0,now()-startedAt),
        } };
      } catch (fallbackError) {
        lastError = fallbackError;
        if (signal?.aborted || now() >= deadline) break;
      }
    }

    const lastFallbackAttempt = [...attempts].reverse().find(attempt=>attempt.fallback);
    const diagnostics = { ...base, fallbackAttempted, fallbackUsed:false,
      fallbackProvider:lastFallbackAttempt?.provider ?? null,
      fallbackModel:lastFallbackAttempt?.model ?? null,
      fallbackErrorCode:lastError instanceof ProviderError ? lastError.code : 'provider_error',
      attempts,...usageSummary(),totalDurationMs:Math.max(0,now()-startedAt) };
    if (lastError && typeof lastError === 'object') lastError.fallbackDiagnostics = diagnostics;
    throw lastError;
  }
}
