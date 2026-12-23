import {emitChatTelemetry,runtimeTelemetry,createInteractionEvidence} from './telemetry.mjs';
import { normalizeExamples, retrieveExamples, assertExampleBudget, examplesAreDefault } from './examples.mjs';
import { falcoExamplesJson } from './examples-data.mjs';
import { askProvider } from './providers/index.mjs';
import { validateActionResult, interactiveAction } from './action-contract.mjs';
import { loadBusinessKnowledge, KnowledgeUnavailableError, verifiedRevision } from './knowledge-store.mjs';
import { ProviderError, providerFailurePayload } from './providers/shared.mjs';
import { fallbackStatus, runWithFallback } from './providers/orchestrator.mjs';
import { readActions, askActionProvider, buildActionPrompt, ActionConfigurationError } from './client-actions.mjs';
import { buildPromptContext, contextBudget } from './context-builder.mjs';
import { selectActions } from './context-retrieval.mjs';
import { estimateTokens } from './action-contract.mjs';

import { budgetConfig, budgetStub, canReadUsage, botVerified } from './operations.mjs';

const MAX_BYTES = 16384;
const MAX_MESSAGE = 2000;
const MAX_HISTORY = 8;
const MAX_HISTORY_ITEM = 1000;
const MAX_REPLY = 4000;
const WORKFLOW_ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const RUNTIME_VERSION = '1.16.2';
let examplesCache;
function logError(env,level,event){if(!env.FALCO_TELEMETRY_CONFIG||runtimeTelemetry(env)?.capture.errors)console[level](JSON.stringify(event));}
async function readExamples(env,actions){
  const key=JSON.stringify(actions),expected=env.FALCO_EXAMPLES_SHA;
  if(examplesCache?.key===key&&examplesCache.expected===expected)return examplesCache.library;
  const library=normalizeExamples(falcoExamplesJson,actions);
  if(expected===undefined){if(!examplesAreDefault(library))throw Error('missing_examples_checksum');}
  else{
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(library)));
    const actual=Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
    if(actual!==expected)throw Error('examples_checksum_mismatch');
  }
  examplesCache={key,expected,library};return library;
}


function responseJson(obj, status = 200, headers = {}) {
  return new Response(JSON.stringify(obj), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }
  });
}
function corsHeaders(origin) {
  return { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Expose-Headers': 'X-Falco-Request-Id, X-Falco-Provider, X-Falco-Fallback-Used, X-Falco-Fallback-Reason', 'Access-Control-Max-Age': '600', Vary: 'Origin' };
}
function error(code, status, headers = {}) { return responseJson({ error: code }, status, headers); }
async function limitedJson(request) {
  if (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    return { error: 'content_type_required', status: 415 };
  }
  if (Number(request.headers.get('content-length')) > MAX_BYTES) return { error: 'body_too_large', status: 413 };
  if (!request.body) return { error: 'invalid_json', status: 400 };
  const reader = request.body.getReader();
  const parts = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BYTES) { await reader.cancel(); return { error: 'body_too_large', status: 413 }; }
      parts.push(value);
    }
    const bytes = new Uint8Array(total);
    let position = 0;
    for (const part of parts) { bytes.set(part, position); position += part.length; }
    return { body: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) };
  } catch { return { error: 'invalid_json', status: 400 }; }
}
function validate(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  if (typeof data.message !== 'string' || !data.message.trim() || data.message.length > MAX_MESSAGE) return null;
  if (data.history !== undefined && (!Array.isArray(data.history) || data.history.length > MAX_HISTORY)) return null;
  const history = data.history ?? [];
  if (history.some(item => !item || typeof item !== 'object' || Array.isArray(item) ||
    !['user','assistant'].includes(item.role) || typeof item.content !== 'string' ||
    !item.content.trim() || item.content.length > MAX_HISTORY_ITEM)) return null;
  if (data.workflowId !== undefined && (typeof data.workflowId !== 'string' || !WORKFLOW_ID.test(data.workflowId))) return null;
  if (data.workflowStep !== undefined && (!Number.isInteger(data.workflowStep) || data.workflowStep < 1 || data.workflowStep > 5)) return null;
  return { message: data.message.trim(), history: history.map(({ role, content }) => ({ role, content: content.trim() })),
    ...(data.workflowId ? {workflowId:data.workflowId} : {}),
    ...(data.workflowStep ? {workflowStep:data.workflowStep} : {}) };
}
export default {
  async fetch(request, env, context) {
    const started = Date.now();
    const path = new URL(request.url).pathname;
    const origin = request.headers.get('Origin');
    // Prefer the JSON allowlist; retain legacy ALLOWED_ORIGIN for older deployments.
    // Invalid JSON fails closed instead of silently broadening browser access.
    let allowed = [];
    if (env.ALLOWED_ORIGINS !== undefined) {
      try {
        const parsed = JSON.parse(env.ALLOWED_ORIGINS);
        if (Array.isArray(parsed)) allowed = parsed.filter(o => typeof o === 'string');
      } catch { /* invalid CORS configuration: fail closed */ }
    } else if (env.ALLOWED_ORIGIN) allowed = [env.ALLOWED_ORIGIN];
    const isAllowed = Boolean(origin && origin !== 'null' && /^https?:\/\//.test(origin) && allowed.includes(origin));
    const cors = isAllowed ? corsHeaders(origin) : { Vary: 'Origin' };
    if (origin && !isAllowed) return error('origin_not_allowed', 403, cors);
    if (request.method === 'OPTIONS') {
      if (!['/chat', '/health'].includes(path)) return error('not_found', 404, cors);
      return new Response(null, { status: 204, headers: cors });
    }
    if (path === '/knowledge-status' && request.method === 'GET') {
      try {
        const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
        if (!(await env.CHAT_RATE_LIMITER?.limit({ key: 'knowledge:' + ip }))?.success) return error('rate_limited', 429, cors);
        const data = await loadBusinessKnowledge(env);
        return responseJson({ mode: env.KNOWLEDGE_MODE ?? 'embedded', revision: await verifiedRevision(data) }, 200, cors);
      } catch { return error('knowledge_unavailable', 503, cors); }
    }
    if (path === '/operations' && request.method === 'GET') {
      if (!await canReadUsage(request, env)) return error('not_found', 404, cors);
      try {
        const config = budgetConfig(env.FALCO_BUDGET);
        if (!config || !budgetStub(env)) return error('budget_unavailable', 503, cors);
        return responseJson({ config, ...(await budgetStub(env).summary()) }, 200, cors);
      } catch { return error('budget_unavailable', 503, cors); }
    }
    if (path === '/health') {
      if (request.method !== 'GET') return error('method_not_allowed', 405, { ...cors, Allow: 'GET, OPTIONS' });
      try {
        const actions = readActions(env, { strict: true });
        try { await readExamples(env,actions); } catch { return responseJson({status:'degraded',service:'falco',error:'invalid_examples_configuration',runtimeVersion:RUNTIME_VERSION},503,cors); }
        const fallback = fallbackStatus(env);
        if (fallback.enabled && (!fallback.valid || !fallback.credentialConfigured)) {
          return responseJson({ status:'degraded', service:'falco', error:fallback.valid?'fallback_secret_missing':'invalid_fallback_configuration',
            fallback:{enabled:true,valid:fallback.valid,chain:fallback.entries||[],credentialConfigured:fallback.credentialConfigured},
            runtimeVersion:RUNTIME_VERSION },503,cors);
        }
        if (budgetConfig(env.FALCO_BUDGET) && !budgetStub(env)) throw new Error('missing_budget');
      } catch (failure) {
        const code = failure instanceof ActionConfigurationError ? 'invalid_action_configuration' : 'invalid_budget_configuration';
        logError(env,'warn',{event:'falco_configuration_failure',code});
        return responseJson({ status: 'degraded', service: 'falco', error: code, runtimeVersion: RUNTIME_VERSION }, 503, cors);
      }
      const fallback = fallbackStatus(env);
      return responseJson({ status:'ok', service:'falco', business:env.BUSINESS_NAME, runtimeVersion:RUNTIME_VERSION, actionProtocolVersion:3,
        fallback:{enabled:fallback.enabled, ...(fallback.enabled&&fallback.valid?{provider:fallback.provider,model:fallback.model,onRateLimit:fallback.onRateLimit,chain:fallback.entries||[]}:{}),
          credentialConfigured:fallback.credentialConfigured} },200,cors);
    }
    if (path !== '/chat') return error('not_found', 404, cors);
    if (request.method !== 'POST') return error('method_not_allowed', 405, { ...cors, Allow: 'POST, OPTIONS' });
    // Fail closed if Cloudflare's rate-limit binding is missing in production.
    if (!env.CHAT_RATE_LIMITER?.limit) return error('rate_limiter_unavailable', 503, cors);
    try {
      const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
      const { success } = await env.CHAT_RATE_LIMITER.limit({ key: ip });
      if (!success) return error('rate_limited', 429, { ...cors, 'Retry-After': '60' });
    } catch { return error('rate_limiter_unavailable', 503, cors); }
    const parsed = await limitedJson(request);
    if (parsed.error) return error(parsed.error, parsed.status, cors);
    const payload = validate(parsed.body);
    if (!payload) return error('invalid_chat_payload', 400, cors);
    const requestId = crypto.randomUUID();
    const diagnosticHeaders = { ...cors, 'X-Falco-Request-Id': requestId };
    const evidence=createInteractionEvidence(env,requestId,RUNTIME_VERSION);
    // Capture the application fields before normalization; never retain verification tokens or request headers.
    evidence?.record('user_request',{message:parsed.body.message,history:(parsed.body.history??[]).map(({role,content})=>({role,content})),workflowId:parsed.body.workflowId,workflowStep:parsed.body.workflowStep,actionProtocol:parsed.body.actionProtocol});
    const finalResponse=(body,httpStatus,headers)=>{evidence?.record('assistant_response',body,{httpStatus});return responseJson(body,httpStatus,headers);};
    const finalError=(code,httpStatus,headers)=>finalResponse({error:code},httpStatus,headers);
    let exampleDiagnostics, providerDiagnostics, promptDiagnostics, proposedActionId, telemetryReply;
    let limits, meter, reservation, usage, providerAttempts = 0, fallbackAttempts = 0, fallbackSuccesses = 0, kvReads = 0, status = 'internal_error';
    try {
      limits = budgetConfig(env.FALCO_BUDGET);
      if (limits?.maintenance || env.FALCO_MAINTENANCE === 'true') return finalError(status = 'maintenance', 503, diagnosticHeaders);
      if (limits && !await botVerified(request, env, limits, parsed.body.turnstileToken)) return finalError(status = 'bot_verification_required', 403, diagnosticHeaders);
      const actions = readActions(env, { strict: true });
      const actionProtocol = parsed.body.actionProtocol === 3 ? 3 : parsed.body.actionProtocol === 2 ? 2 : 1;
      if (parsed.body.actionResult !== undefined) {
        if (actionProtocol < 2) return finalError(status = 'invalid_action_result', 400, diagnosticHeaders);
        const result = validateActionResult(parsed.body.actionResult, actions);
        if (!result) return finalError(status = 'invalid_action_result', 400, diagnosticHeaders);
        payload.actionResult = result;
        evidence?.record('client_action_result',result);
      }
      if (limits && env.PROVIDER !== 'mock') {
        try {
          meter = budgetStub(env);
          if (!meter) return finalError(status = 'budget_unavailable', 503, diagnosticHeaders);
          reservation = await meter.reserve(limits);
          if (!reservation.allowed) return finalError(status = reservation.reason, reservation.reason === 'budget_exhausted' ? 429 : 503, {
            ...diagnosticHeaders, ...(reservation.retryAfter ? { 'Retry-After': String(reservation.retryAfter) } : {})
          });
        } catch { return finalError(status = 'budget_unavailable', 503, diagnosticHeaders); }
      }
      kvReads = env.KNOWLEDGE_MODE === 'kv' ? 1 : 0;
      const knowledge = await loadBusinessKnowledge(env);
      let library;
      try { library=await readExamples(env,actions); assertExampleBudget(env.KNOWLEDGE_MODE??'embedded',{faq:knowledge.faq,instructions:knowledge.instructions,actions},library); } catch { return finalError(status='invalid_examples_configuration',503,diagnosticHeaders); }
      const retrieved=retrieveExamples(library,payload);
      exampleDiagnostics=retrieved.diagnostics;
      const actionSelection = selectActions(actions, payload);
      const visibleActions = actionSelection.visibleActions;
      const baseActionPrompt = actions.length ? buildActionPrompt({
        actions, visibleActions, actionResult:payload.actionResult, actionProtocol
      }) : { prompt:'', diagnostics:{ directoryTokens:0,schemaTokens:0,policyTokens:0,continuationTokens:0,repairTokens:0,totalTokens:0,selectedActionIds:[],directoryActionCount:0,mode:'none' } };
      const historyTokens = estimateTokens(JSON.stringify(payload.history ?? []));
      const messageTokens = estimateTokens(payload.message);
      const examplesTokens = retrieved.diagnostics.estimatedTokens ?? 0;
      const fixedPromptTokens = baseActionPrompt.diagnostics.totalTokens + examplesTokens + historyTokens + messageTokens;
      // The full Studio catalog gets its own allowance. Charging it to the retrieval budget
      // would overrun it and send the complete Instructions and Knowledge on every request.
      const catalogAllowance = actionSelection.reason.endsWith('_full_catalog') ? actionSelection.diagnostics.estimatedTokens : 0;
      const contextPlan = buildPromptContext({
        businessName:env.BUSINESS_NAME,
        instructions:knowledge.instructions,
        faq:knowledge.faq,
        message:payload.message,
        history:payload.history,
        actionResult:payload.actionResult,
        fixedPromptTokens,
        budgetTokens:contextBudget(env.FALCO_CONTEXT_BUDGET_TOKENS) + catalogAllowance
      });
      const instructions = contextPlan.prompt + retrieved.prompt;
      promptDiagnostics = {
        ...contextPlan.diagnostics,
        actions:actionSelection.diagnostics,
        actionPrompt:baseActionPrompt.diagnostics,
        examples:exampleDiagnostics,
        historyTokens,
        currentMessageTokens:messageTokens,
        providerWrapperTokens:0,
        estimatedTokens:contextPlan.diagnostics.sections.estimatedSystemPrompt +
          baseActionPrompt.diagnostics.totalTokens + examplesTokens + historyTokens + messageTokens
      };
      evidence?.record('context_assembly',{diagnostics:promptDiagnostics,selectedActionIds:visibleActions.map(a=>a.id)});
      const report = metrics => {
        usage ??= { input:0, output:0 };
        usage.input += metrics.input;
        usage.output += metrics.output;
      };
      const proposalRepairState = { attempted:false, validation:null };
      const run = async providerContext => {
        const auditedFetcher=requestKind=>evidence?.wrapFetcher(providerContext.fetcher??fetch,{provider:providerContext.env.PROVIDER,model:providerContext.env.MODEL,providerAttemptId:providerContext.attemptId,requestKind});
        if (!actions.length) return askProvider({ ...providerContext, fetcher:auditedFetcher('initial')??providerContext.fetcher, report:metrics=>providerContext.report?.({
          ...metrics,requestKind:'initial',promptTokensEstimate:promptDiagnostics.estimatedTokens
        }) });
        proposalRepairState.attempted = false;
        proposalRepairState.validation = null;
        const callActionProvider = proposalRepair => {
          const actionPrompt = buildActionPrompt({
            actions, visibleActions, actionResult:payload.actionResult, actionProtocol, proposalRepair
          });
          const requestKind = proposalRepair ? 'schema_repair' : 'initial';
          if (proposalRepair) promptDiagnostics.actionPromptRepairTokens = actionPrompt.diagnostics.repairTokens;
          const promptTokensEstimate = promptDiagnostics.estimatedTokens + actionPrompt.diagnostics.repairTokens;
          return askActionProvider({ ...providerContext, fetcher:auditedFetcher(requestKind)??providerContext.fetcher, actions, visibleActions, actionPrompt, actionProtocol,
            report:metrics=>providerContext.report?.({...metrics,requestKind,promptTokensEstimate}) });
        };
        try {
          return await callActionProvider(null);
        } catch (failure) {
          // One bounded repair for either an invalid proposal or an unusable response format.
          const formatFailure = failure?.reason === 'malformed_json' || failure?.reason === 'missing_reply';
          if (!(failure instanceof ProviderError) || failure.code !== 'provider_invalid_response' ||
            !(failure.reason === 'action_schema' || formatFailure) || providerContext.signal?.aborted) throw failure;
          proposalRepairState.attempted = true;
          proposalRepairState.validation = failure.validation ?? {issues:[failure.reason]};
          return callActionProvider(formatFailure ? {...proposalRepairState.validation,format:true} : proposalRepairState.validation);
        }
      };
      const beforeFallback = limits && meter ? async () => {
        try { return await meter.reserve(limits); }
        catch { return {allowed:false,reason:'budget_unavailable'}; }
      } : undefined;
      const outcome = env.PROVIDER === 'mock'
        ? { value:await run({env,instructions,...payload,report}), diagnostics:null }
        : await runWithFallback({ env, context:{ env, instructions, ...payload, requestId, report, proposalRepairState }, run, signal:request.signal, beforeFallback });
      providerDiagnostics = outcome.diagnostics;
      if (providerDiagnostics) providerDiagnostics = { ...providerDiagnostics, promptDiagnostics };
      providerAttempts = providerDiagnostics?.attempts.filter(attempt=>attempt.attempted!==false).length ?? 0;
      fallbackAttempts = providerDiagnostics?.attempts.filter(attempt=>attempt.fallback&&attempt.attempted!==false).length ?? 0;
      fallbackSuccesses = providerDiagnostics?.fallbackUsed ? 1 : 0;
      const providerHeaders = providerDiagnostics ? { ...diagnosticHeaders, 'X-Falco-Provider':providerDiagnostics.finalProvider,
        'X-Falco-Fallback-Used':String(providerDiagnostics.fallbackUsed),
        ...(providerDiagnostics.fallbackReason?{'X-Falco-Fallback-Reason':providerDiagnostics.fallbackReason}:{}) } : diagnosticHeaders;
      if (actions.length) {
        const result = outcome.value;
        proposedActionId=result.action?.id;telemetryReply=String(result.reply).slice(0,MAX_REPLY);
        if (result.action && interactiveAction(actions.find(a => a.id === result.action.id)) && actionProtocol < 2) {
          status = 'ok';telemetryReply=undefined;proposedActionId=undefined;
          return finalResponse({reply:'Esta acción necesita la versión actualizada del asistente de la página. Actualiza el frontend kit antes de enviar la solicitud.'},200,providerHeaders);
        }
        status = 'ok';
        return finalResponse({ reply:String(result.reply).slice(0,MAX_REPLY), ...(result.action?{action:result.action,
          ...(interactiveAction(actions.find(a=>a.id===result.action.id))?{actionRequestId:crypto.randomUUID(),actionDefinition:actions.find(a=>a.id===result.action.id)}:{})}:{}),
          ...(providerDiagnostics?{providerDiagnostics}:{}) },200,providerHeaders);
      }
      status = 'ok';
      telemetryReply=String(outcome.value).slice(0,MAX_REPLY);
      return finalResponse({ reply:String(outcome.value).slice(0,MAX_REPLY), ...(providerDiagnostics?{providerDiagnostics}:{}) },200,providerHeaders);
    } catch (err) {
      // Error summaries retain only safe structured metadata; full evidence is captured separately.
      if (err instanceof ActionConfigurationError) {
        status = 'invalid_action_configuration';
        return finalError(status, 503, diagnosticHeaders);
      }
      if (err instanceof KnowledgeUnavailableError) {
        status = 'knowledge_unavailable';
        logError(env,'warn',{event:'falco_knowledge_unavailable',requestId});
        return finalResponse({error:'knowledge_unavailable', message:'El conocimiento del asistente no está disponible temporalmente.', requestId, retryable:true}, 503, diagnosticHeaders);
      }
      if (err instanceof ProviderError) {
        status = err.code;
        providerDiagnostics = err.fallbackDiagnostics ?? providerDiagnostics;
        if (providerDiagnostics && promptDiagnostics) providerDiagnostics = { ...providerDiagnostics, promptDiagnostics };
        providerAttempts = providerDiagnostics?.attempts?.filter(attempt=>attempt.attempted!==false).length ?? providerAttempts;
        fallbackAttempts = providerDiagnostics?.attempts?.filter(attempt=>attempt.fallback&&attempt.attempted!==false).length ?? fallbackAttempts;
        fallbackSuccesses = providerDiagnostics?.fallbackUsed ? 1 : 0;
        logError(env,'warn',{ event:'falco_provider_failure', requestId,
          provider:['mock','gemini','openai','anthropic'].includes(env.PROVIDER) ? env.PROVIDER : 'unknown',
          code:err.code, upstreamStatus:err.upstreamStatus, reason:err.reason, quotaType:err.quotaType??null,
          fallbackAttempted:providerDiagnostics?.fallbackAttempted===true, fallbackUsed:providerDiagnostics?.fallbackUsed===true,
          fallbackReason:providerDiagnostics?.fallbackReason??null, attempts:providerDiagnostics?.attempts??[] });
        return finalResponse({ ...providerFailurePayload(err,requestId),
          ...(providerDiagnostics?{providerDiagnostics, fallback:{attempted:providerDiagnostics.fallbackAttempted,
            used:providerDiagnostics.fallbackUsed,reason:providerDiagnostics.fallbackReason??null,skipped:providerDiagnostics.fallbackSkipped??null,
            finalProvider:providerDiagnostics.finalProvider,attempts:providerDiagnostics.attempts,totalDurationMs:providerDiagnostics.totalDurationMs}}:{}) },err.status,{
          ...diagnosticHeaders, ...(err.retryAfter?{'Retry-After':String(err.retryAfter)}:{})
        });
      }
      logError(env,'error',{event:'falco_internal_failure',requestId});
      return finalResponse({ error:'internal_error', message:'Falco no pudo procesar la solicitud.', requestId, retryable:false }, 500, diagnosticHeaders);
    } finally {
      const timing = Date.now() - started;
      evidence?.finish({status,latencyMs:timing,usage:usage??null,providers:providerDiagnostics??null});
      emitChatTelemetry(env,{requestId,status,runtimeVersion:RUNTIME_VERSION,latencyMs:timing,kvReads,usage,examples:exampleDiagnostics,providers:providerDiagnostics,prompt:promptDiagnostics,workflowId:payload.workflowId,workflowStep:payload.workflowStep,proposedActionId,reportedActionId:payload.actionResult?.action?.id,message:payload.message,reply:telemetryReply});
      if (reservation?.allowed) {
        const record = meter.record({ period:reservation.period,status,timing,usage,kvReads,breakerSeconds:limits.breakerSeconds,
          providerAttempts,fallbackAttempts,fallbackSuccesses,logicalRequests:1,
          quotaEvents:providerDiagnostics?.attempts?.filter(attempt=>attempt.errorCode==='provider_rate_limited').length??(status==='provider_rate_limited'?1:0) })
          .catch(() => logError(env,'warn',{event:'falco_meter_failure',requestId}));
        // A quota event must update the circuit breaker before responding.
        if (status === 'provider_rate_limited' || !context?.waitUntil) await record;
        else context.waitUntil(record);
      }
    }
  }
};
