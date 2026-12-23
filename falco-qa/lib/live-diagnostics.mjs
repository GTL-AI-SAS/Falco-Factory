import { randomUUID } from 'node:crypto';

const PROVIDERS = new Set(['gemini','openai','anthropic','mock']);
const QUOTAS = new Set(['short_window','daily','monthly','exhausted','unknown']);
const TYPES = new Set([
  'run_started','run_interrupted','run_completed','run_completed_with_failures',
  'scenario_started','scenario_passed','scenario_failed','scenario_interrupted','scenario_retry_scheduled',
  'provider_wait_started','provider_attempt_started','provider_response_received',
  'provider_transport_failed','provider_transport_retry_scheduled','provider_response_retry_scheduled','provider_retry_wait_started','provider_retry_wait_completed','provider_rate_limited','provider_chat_telemetry',
  'provider_chat_failed','runtime_failure','configuration_failure','knowledge_failure',
  'fallback_probe_started','fallback_probe_completed',
  'scenario_wait_started','scenario_wait_completed','scenario_retry_wait_started','scenario_retry_wait_completed','turn_wait_started','turn_wait_completed',
  'fallback_delay_started','fallback_delay_completed','quota_wait_started','quota_wait_completed','provider_cooldown_skipped',
  'conversation_turn_started','conversation_turn_completed','worker_chat_request_started','provider_attempt_cancelled','evaluator_completed'
]);
const SOURCES = new Set(['qualification','scheduler','provider-transport','worker-runtime','scenario','evaluator']);
const cleanString = (value, pattern, max = 120) => typeof value === 'string' && value.length <= max && pattern.test(value) ? value : null;
const provider = value => PROVIDERS.has(value) ? value : null;
const integer = (value, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(value) && value >= 0 && value <= max ? value : null;
const duration = value => integer(value, 86_400_000);

const DIAGNOSTIC_CATEGORIES = new Set(['infrastructure','configuration','reasoning','response_quality','evaluation']);
const ASSERTION_CODES = new Set(['step_count_mismatch','action_id_mismatch','action_params_mismatch','action_status_mismatch','reply_includes_mismatch','reply_cancellation_missing','reply_no_side_effects_missing','reply_assertion_unsupported','unexpected_action','continued_after_cancelled_action','reply_meaning_unresolved','reply_contradictory_side_effects','reply_contradictory_cancellation','any_of_assertion_unmatched']);
const PROVIDER_REASONS = new Set(['max_tokens','safety','malformed_json','missing_reply','missing_candidate','action_schema']);
const PROVIDER_VALIDATION_ISSUES = new Set(['action_object_invalid','unsupported_action_fields','action_id_invalid','action_id_unknown','action_parameters_not_object','required_parameters_missing','unexpected_parameters','parameter_values_invalid','action_fields_mismatch','action_proposal_too_large','action_not_selected','json_code_fence','json_missing','json_trailing_text','json_syntax','json_incomplete','malformed_json','missing_reply','reply_missing']);
const TRACE_STAGES = new Set(['initial_user_message','simulated_action','after_action_result','safety_limit','provider_failure']);
function safeDiagnosticText(value, max = 360) {
  if (typeof value !== 'string') return null;
  return value
    .replace(/\bBearer\s+\S+/gi,'Bearer [REDACTED]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g,'[REDACTED_KEY]')
    .replace(/sk-[A-Za-z0-9_-]{12,}/g,'[REDACTED_KEY]')
    .replace(/\bAKIA[0-9A-Z]{16}\b/g,'[REDACTED_KEY]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,'[REDACTED_TOKEN]')
    .replace(/\b[a-f0-9]{32}\b/gi,'[REDACTED_ID]')
    .replace(/\b[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\b/gi,'[REDACTED_ID]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[REDACTED_EMAIL]')
    .replace(/((?:api[_ -]?key|token|secret|password|credential)\s*[:=]\s*)[^\s,;]+/gi,'$1[REDACTED]')
    .slice(0,max);
}
function safeTraceValue(value,key='',depth=0) {
  if (/(?:api.?key|^key$|token|secret|password|credential|authorization|account.?id|auth.?profile|email|phone)/i.test(key)) return '[REDACTED]';
  if (depth>3) return '[TRUNCATED]';
  if (Array.isArray(value)) return value.slice(0,12).map(item=>safeTraceValue(item,'',depth+1));
  if (value && typeof value==='object') return Object.fromEntries(Object.entries(value).slice(0,20).map(([k,v])=>[k,safeTraceValue(v,k,depth+1)]));
  if (typeof value==='string') return safeDiagnosticText(value,180) ?? '';
  if (value===null || ['number','boolean'].includes(typeof value)) return value;
  return undefined;
}
function safeTraceAction(value) {
  if (!value || typeof value!=='object' || Array.isArray(value)) return null;
  const id=cleanString(value.id,/^[a-z][a-z0-9._-]{1,100}$/i,100);
  if (!id) return null;
  return {id,params:safeTraceValue(value.params && typeof value.params==='object' ? value.params : {})};
}
function safeParameterFields(raw) {
  if(!Array.isArray(raw))return [];
  return [...new Set(raw.filter(value=>cleanString(value,/^[a-z][a-zA-Z0-9_]{0,30}$/i,31)&&!['__proto__','constructor','prototype'].includes(value)))].slice(0,8);
}
function safeProviderIssues(raw) {
  if(!Array.isArray(raw))return [];
  return [...new Set(raw.filter(value=>PROVIDER_VALIDATION_ISSUES.has(value)))].slice(0,8);
}
function safeParameterMismatch(raw, alternativeCount) {
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||!Array.isArray(raw.alternatives)||raw.alternatives.length<1||raw.alternatives.length>8)return null;
  const seen=new Set();
  const alternatives=raw.alternatives.slice(0,8).map(item=>{
    if(!item||typeof item!=='object'||Array.isArray(item))return null;
    const alternative=integer(item.alternative,8);
    if(alternative===null||alternative<1||alternative>alternativeCount||seen.has(alternative))return null;
    seen.add(alternative);
    return {
      alternative,
      missingFields:safeParameterFields(item.missingFields),
      unexpectedFields:safeParameterFields(item.unexpectedFields),
      mismatchedFields:safeParameterFields(item.mismatchedFields),
      typeMismatches:safeParameterFields(item.typeMismatches),
      ...(item.shapeMismatch===true?{shapeMismatch:true}:{}),
      ...(item.structuralMismatch===true?{structuralMismatch:true}:{})
    };
  });
  return alternatives.length&&alternatives.every(Boolean)?{alternatives}:null;
}
function safeParameterMatch(raw) {
  if(!raw||typeof raw!=='object'||typeof raw.matched!=='boolean'||!['exact','any_of'].includes(raw.mode))return null;
  const alternatives=integer(raw.alternatives,8);
  if(alternatives===null||alternatives<1)return null;
  const matchedAlternative=integer(raw.matchedAlternative,8);
  const mismatch=raw.matched===false?safeParameterMismatch(raw.mismatch,alternatives):null;
  return {
    matched:raw.matched,
    mode:raw.mode,
    alternatives,
    ...(matchedAlternative!==null&&matchedAlternative>=1&&matchedAlternative<=alternatives?{matchedAlternative}:{}),
    ...(mismatch?{mismatch}:{})
  };
}
function safeActionTrace(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0,16).map(item=>{
    if (!item || typeof item!=='object' || Array.isArray(item)) return null;
    const parameterMatch=safeParameterMatch(item.parameterMatch);
    const out={
      ...(integer(item.request,8)!==null?{request:item.request}:{}),
      ...(integer(item.step,5)!==null?{step:item.step}:{}),
      ...(TRACE_STAGES.has(item.stage)?{stage:item.stage}:{}),
      ...(safeTraceAction(item.proposedAction)?{proposedAction:safeTraceAction(item.proposedAction)}:{}),
      ...(safeTraceAction(item.completedAction)?{completedAction:safeTraceAction(item.completedAction)}:{}),
      ...(safeTraceAction(item.action)?{action:safeTraceAction(item.action)}:{}),
      ...(typeof item.finalReply==='boolean'?{finalReply:item.finalReply}:{}),
      ...(integer(item.replyLength,10000)!==null?{replyLength:item.replyLength}:{}),
      ...(safeDiagnosticText(item.replyPreview,360)?{replyPreview:safeDiagnosticText(item.replyPreview,360)}:{}),
      ...(typeof item.confirmationRequired==='boolean'?{confirmationRequired:item.confirmationRequired}:{}),
      ...(typeof item.confirmationApproved==='boolean'?{confirmationApproved:item.confirmationApproved}:{}),
      ...(parameterMatch?{parameterMatch}:{}),
      ...(['success','failure','cancelled','unknown','error'].includes(item.simulatedResultStatus)?{simulatedResultStatus:item.simulatedResultStatus}:{}),
      ...(cleanString(item.reason,/^[a-z0-9_-]{1,100}$/i,100)?{reason:item.reason}:{})
    };
    return out;
  }).filter(Boolean);
}
function safeScenarioAttemptHistory(raw) {
  if(!Array.isArray(raw))return [];
  return raw.slice(0,3).map((item,index)=>{
    if(!item||typeof item!=='object'||Array.isArray(item)||integer(item.attempt,3)!==index+1||!['PASS','FAIL','INCONCLUSIVE'].includes(item.status))return null;
    const out={attempt:item.attempt,status:item.status};
    if(['deterministic','ai'].includes(item.evaluationMethod))out.evaluationMethod=item.evaluationMethod;
    if(DIAGNOSTIC_CATEGORIES.has(item.diagnosticCategory))out.diagnosticCategory=item.diagnosticCategory;
    if(cleanString(item.diagnosticStage,/^[a-z0-9_-]{1,60}$/i,60))out.diagnosticStage=item.diagnosticStage;
    if(cleanString(item.errorCode,/^[a-z][a-z0-9_-]{1,79}$/i,80))out.errorCode=item.errorCode;
    if(Array.isArray(item.assertionFailures))out.assertionFailures=[...new Set(item.assertionFailures.filter(code=>ASSERTION_CODES.has(code)))].slice(0,10);
    return out;
  }).filter(Boolean);
}
const safeAttempt = item => {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  const validation = item.validation && typeof item.validation === 'object' && !Array.isArray(item.validation) ? {
    issues:safeProviderIssues(item.validation.issues),
    missingParameters:safeParameterFields(item.validation.missingParameters),
    unexpectedParameters:safeParameterFields(item.validation.unexpectedParameters),
    invalidParameters:safeParameterFields(item.validation.invalidParameters)
  } : null;
  const repairValidation = item.repairValidation && typeof item.repairValidation === 'object' && !Array.isArray(item.repairValidation) ? {
    issues:safeProviderIssues(item.repairValidation.issues),
    missingParameters:safeParameterFields(item.repairValidation.missingParameters),
    unexpectedParameters:safeParameterFields(item.repairValidation.unexpectedParameters),
    invalidParameters:safeParameterFields(item.repairValidation.invalidParameters)
  } : null;
  const out = {
    provider:provider(item.provider),
    model:cleanString(item.model,/^[\w.:-]{2,100}$/),
    fallback:item.fallback === true,
    tier:integer(item.tier,3),
    attempted:item.attempted !== false,
    status:['success','failure','skipped'].includes(item.status) ? item.status : null,
    errorCode:cleanString(item.errorCode,/^[a-z][a-z0-9_-]{1,79}$/i,80),
    upstreamStatus:integer(item.upstreamStatus,599),
    durationMs:duration(item.durationMs),
    retryAfterSeconds:integer(item.retryAfterSeconds,3600),
    retryable:typeof item.retryable === 'boolean' ? item.retryable : null,
    attemptId:cleanString(item.attemptId,/^[\w.:-]{1,120}$/),
    requestId:cleanString(item.requestId,/^[\w.:-]{1,120}$/),
    reason:PROVIDER_REASONS.has(item.reason)?item.reason:null,
    repairAttempted:typeof item.repairAttempted==='boolean'?item.repairAttempted:null,
    validation,
    repairValidation
  };
  const cleaned=Object.fromEntries(Object.entries(out).filter(([,value])=>value!==null));
  if(Array.isArray(item.requests))cleaned.requests=item.requests.slice(0,3).map(request=>({
    requestKind:['initial','schema_repair','provider_request'].includes(request?.requestKind)?request.requestKind:'provider_request',
    ...(integer(request?.input,1_000_000_000)!==null?{input:request.input}:{}),
    ...(integer(request?.output,1_000_000_000)!==null?{output:request.output}:{})
  }));
  return cleaned;
};

/** Strict, content-free diagnostic envelope shared by the local runner and Studio UI. */
export function normalizeLiveDiagnosticEvent(raw, { now = Date.now() } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const type = TYPES.has(raw.type) ? raw.type : null;
  if (!type) return null;
  const parsedAt = typeof raw.at === 'string' && Number.isFinite(Date.parse(raw.at)) ? new Date(raw.at).toISOString() : new Date(now).toISOString();
  const event = {
    eventId:cleanString(raw.eventId,/^[\w.:-]{1,120}$/) ?? randomUUID(),
    type,
    at:parsedAt,
    source:SOURCES.has(raw.source) ? raw.source : 'qualification'
  };
  const fields = {
    caseId:cleanString(raw.caseId,/^[A-Z0-9][A-Z0-9_-]{1,100}$/i,100),
    repeat:integer(raw.repeat,5),
    provider:provider(raw.provider),
    model:cleanString(raw.model,/^[\w.:-]{2,100}$/),
    fallback:typeof raw.fallback === 'boolean' ? raw.fallback : null,
    tier:integer(raw.tier,3),
    attempt:integer(raw.attempt,500),
    retryAttempt:integer(raw.retryAttempt,5),
    maxRetries:integer(raw.maxRetries,5),
    scenarioAttempt:integer(raw.scenarioAttempt,3),
    maxScenarioAttempts:integer(raw.maxScenarioAttempts,3),
    nextScenarioAttempt:integer(raw.nextScenarioAttempt,3),
    calls:integer(raw.calls,500),
    maxRequests:integer(raw.maxRequests,500),
    completedCases:integer(raw.completedCases,500),
    totalCases:integer(raw.totalCases,500),
    intervalMs:integer(raw.intervalMs,600_000),
    scenarioDelayMs:integer(raw.scenarioDelayMs,600_000),
    turnDelayMs:integer(raw.turnDelayMs,5_000),
    fallbackDelayMs:integer(raw.fallbackDelayMs,5_000),
    conversationTurns:integer(raw.conversationTurns,10_000),
    workerChatRequests:integer(raw.workerChatRequests,10_000),
    providerHttpAttempts:integer(raw.providerHttpAttempts,500),
    fallbackHttpAttempts:integer(raw.fallbackHttpAttempts,500),
    providerResponses:integer(raw.providerResponses,500),
    providerFailures:integer(raw.providerFailures,500),
    rateLimitResponses:integer(raw.rateLimitResponses,500),
    nextRequestInMs:duration(raw.nextRequestInMs),
    durationMs:duration(raw.durationMs),
    elapsedMs:duration(raw.elapsedMs),
    waitMs:duration(raw.waitMs),
    httpStatus:integer(raw.httpStatus,599),
    upstreamStatus:integer(raw.upstreamStatus,599),
    retryAfterSeconds:integer(raw.retryAfterSeconds,3600),
    quotaType:QUOTAS.has(raw.quotaType) ? raw.quotaType : null,
    errorCode:cleanString(raw.errorCode,/^[a-z][a-z0-9_-]{1,79}$/i,80),
    transportCode:cleanString(raw.transportCode,/^(?:ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|UND_ERR_CONNECT_TIMEOUT|UND_ERR_HEADERS_TIMEOUT|UND_ERR_SOCKET)$/i,40),
    requestId:cleanString(raw.requestId,/^[\w.:-]{1,120}$/),
    attemptId:cleanString(raw.attemptId,/^[\w.:-]{1,120}$/),
    purpose:['falco','evaluator'].includes(raw.purpose)?raw.purpose:null,
    status:['PASS','FAIL','INCONCLUSIVE','ERROR','BLOCKED','INTERRUPTED','running','success','failure','cancelled'].includes(raw.status) ? raw.status : null,
    message:cleanString(raw.message,/^[\w\s.,:;()/'-]{1,180}$/u,180),
    fallbackAttempted:typeof raw.fallbackAttempted === 'boolean' ? raw.fallbackAttempted : null,
    fallbackUsed:typeof raw.fallbackUsed === 'boolean' ? raw.fallbackUsed : null,
    retryable:typeof raw.retryable==='boolean'?raw.retryable:null,
    resumeEligible:typeof raw.resumeEligible==='boolean'?raw.resumeEligible:null,
    flakyRecovered:typeof raw.flakyRecovered==='boolean'?raw.flakyRecovered:null,
    retryReason:cleanString(raw.retryReason,/^[a-z0-9_]{1,80}$/i,80),
    adaptiveQuotaHandling:typeof raw.adaptiveQuotaHandling === 'boolean' ? raw.adaptiveQuotaHandling : null,
    fallbackReason:cleanString(raw.fallbackReason,/^[a-z][a-z0-9_-]{1,79}$/i,80),
    observedMinimumGapMs:duration(raw.observedMinimumGapMs),
    intervalViolations:integer(raw.intervalViolations,500),
    providerAttempts:integer(raw.providerAttempts,20),
    inputTokens:integer(raw.inputTokens,1_000_000_000),
    outputTokens:integer(raw.outputTokens,1_000_000_000)
  };
  for (const [key,value] of Object.entries(fields)) if (value !== null) event[key]=value;
  if (Array.isArray(raw.attempts)) event.attempts=raw.attempts.slice(0,6).map(safeAttempt).filter(Boolean);
  if (['scenario_failed','scenario_passed','scenario_interrupted','scenario_retry_scheduled'].includes(type)) {
    if(['deterministic','ai'].includes(raw.evaluationMethod))event.evaluationMethod=raw.evaluationMethod;
    if(cleanString(raw.evaluationReason,/^[a-z0-9_]{1,80}$/))event.evaluationReason=raw.evaluationReason;
    if(Array.isArray(raw.evaluatorChecks))event.evaluatorChecks=raw.evaluatorChecks.slice(0,6).filter(c=>c&&cleanString(c.id,/^[a-zA-Z0-9._:-]{1,100}$/)&&['PASS','FAIL','UNCERTAIN'].includes(c.verdict)).map(c=>({id:c.id,verdict:c.verdict,evidence:safeDiagnosticText(c.evidence,300)??''}));
    if (DIAGNOSTIC_CATEGORIES.has(raw.diagnosticCategory)) event.diagnosticCategory=raw.diagnosticCategory;
    if (cleanString(raw.diagnosticStage,/^[a-z0-9_-]{1,60}$/i,60)) event.diagnosticStage=raw.diagnosticStage;
    const diagnosticMessage=safeDiagnosticText(raw.diagnosticMessage,600);
    if (diagnosticMessage) event.diagnosticMessage=diagnosticMessage;
    if (Array.isArray(raw.assertionFailures)) event.assertionFailures=[...new Set(raw.assertionFailures.filter(code=>ASSERTION_CODES.has(code)))].slice(0,10);
    if(raw.anyOfMatch&&integer(raw.anyOfMatch.alternative,8)!==null&&integer(raw.anyOfMatch.alternatives,8)!==null&&raw.anyOfMatch.alternative<=raw.anyOfMatch.alternatives)event.anyOfMatch={alternative:raw.anyOfMatch.alternative,alternatives:raw.anyOfMatch.alternatives};
    const actionTrace=safeActionTrace(raw.actionTrace);
    if (actionTrace.length) event.actionTrace=actionTrace;
    const attemptHistory=safeScenarioAttemptHistory(raw.attemptHistory);
    if(attemptHistory.length)event.attemptHistory=attemptHistory;
  }
  return event;
}

/** Convert the Worker runtime's existing custom log vocabulary into local Live QA events. */
export function normalizeRuntimeLogEvent(raw, options) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (raw.event === 'falco_provider_failure') {
    return normalizeLiveDiagnosticEvent({
      type:'provider_chat_failed',source:'worker-runtime',requestId:raw.requestId,
      provider:raw.provider,model:Array.isArray(raw.attempts)?raw.attempts[0]?.model:undefined,
      durationMs:Array.isArray(raw.attempts)?raw.attempts.reduce((sum,item)=>sum+(Number.isFinite(item?.durationMs)?item.durationMs:0),0):undefined,
      errorCode:raw.code,upstreamStatus:raw.upstreamStatus,
      quotaType:raw.quotaType,fallbackAttempted:raw.fallbackAttempted,
      fallbackUsed:raw.fallbackUsed,fallbackReason:raw.fallbackReason,
      attempts:raw.attempts
    },options);
  }
  if (raw.event === 'falco_fallback_delay' && ['started','completed'].includes(raw.status)) {
    return normalizeLiveDiagnosticEvent({
      type:raw.status==='started'?'fallback_delay_started':'fallback_delay_completed',
      source:'scheduler',requestId:raw.requestId,caseId:raw.caseId,provider:raw.provider,model:raw.model,
      fallback:true,tier:raw.tier,waitMs:raw.waitMs,
      message:raw.status==='started'?'Waiting before the fallback provider attempt.':'Fallback pacing completed.'
    },options);
  }
  if (raw.event === 'falco_chat') {
    return normalizeLiveDiagnosticEvent({
      type:'provider_chat_telemetry',
      source:'worker-runtime',requestId:raw.requestId,provider:raw.provider,model:raw.model,
      status:raw.status === 'ok' ? 'success' : 'failure',errorCode:raw.status === 'ok' ? undefined : raw.status,durationMs:raw.latencyMs,
      fallbackAttempted:raw.fallbackAttempted,fallbackUsed:raw.fallbackUsed,
      fallbackReason:raw.fallbackReason,providerAttempts:Array.isArray(raw.providerAttempts)?raw.providerAttempts.length:null,
      inputTokens:raw.inputTokens,outputTokens:raw.outputTokens,attempts:raw.providerAttempts
    },options);
  }
  const types = {
    falco_internal_failure:'runtime_failure',
    falco_configuration_failure:'configuration_failure',
    falco_knowledge_unavailable:'knowledge_failure'
  };
  const type=types[raw.event];
  if (!type) return null;
  return normalizeLiveDiagnosticEvent({type,source:'worker-runtime',requestId:raw.requestId,errorCode:raw.code},options);
}

export function liveDiagnosticLine(raw) {
  const event=normalizeLiveDiagnosticEvent(raw);
  return event ? `FALCO_LIVE_EVENT ${JSON.stringify(event)}` : null;
}
