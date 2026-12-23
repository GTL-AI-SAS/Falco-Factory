// Versioned, bounded telemetry. No arbitrary objects, headers, prompts or tool results.
export const TELEMETRY_SCHEMA = 1;
const profiles = ['off','basic','detailed','interaction-debug'];
const flags = ['metrics','providers','examples','actions','workflows','knowledge','errors','traces','invocationLogs','userMessages','assistantResponses'];
const debugMax = 24 * 60 * 60 * 1000;
export function normalizeTelemetry(raw, {now=Date.now(), allowExpired=false}={}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Invalid observability configuration.');
  if (Object.keys(raw).some(k=>!['profile','samplingRate','capture','debugUntil','debugConsent'].includes(k))) throw Error('Unknown observability setting.');
  const profile=raw.profile;
  if (!profiles.includes(profile)) throw Error('Invalid observability profile.');
  const samplingRate=raw.samplingRate ?? 1;
  if (typeof samplingRate!=='number'||!Number.isFinite(samplingRate)||samplingRate<0||samplingRate>1) throw Error('Sampling rate must be between 0 and 1.');
  const detailed=['detailed','interaction-debug'].includes(profile);
  const capture={metrics:true,providers:true,examples:detailed,actions:detailed,workflows:detailed,knowledge:detailed,errors:true,traces:detailed,invocationLogs:false,userMessages:false,assistantResponses:false};
  if (raw.capture!==undefined) {
    if (!raw.capture || typeof raw.capture!=='object'||Array.isArray(raw.capture)||Object.entries(raw.capture).some(([k,v])=>!flags.includes(k)||typeof v!=='boolean')) throw Error('Invalid observability capture settings.');
    Object.assign(capture,raw.capture);
  }
  let debugUntil=null;
  if (capture.userMessages||capture.assistantResponses) {
    if(profile!=='interaction-debug'||raw.debugConsent!==true||typeof raw.debugUntil!=='string') throw Error('Conversation capture requires Interaction Debug, explicit consent and expiry.');
    const expiry=Date.parse(raw.debugUntil);
    if(!Number.isFinite(expiry)||expiry>now+debugMax||(!allowExpired&&expiry<=now)) throw Error('Debug expiry must be within the next 24 hours.');
    debugUntil=new Date(expiry).toISOString();
  }
  if(profile==='off') for(const k of flags) capture[k]=false;
  return {profile,samplingRate,capture,debugUntil,debugConsent:Boolean(debugUntil)};
}
export function runtimeTelemetry(env) {
  if(env.FALCO_TELEMETRY!=='true') return null;
  if(!env.FALCO_TELEMETRY_CONFIG) return normalizeTelemetry({profile:'detailed',capture:{traces:false}});
  try {const cfg=normalizeTelemetry(JSON.parse(env.FALCO_TELEMETRY_CONFIG),{allowExpired:true});return cfg.profile==='off'?null:cfg;} catch {return null;}
}
// Deliberately conservative. Free-text redaction is not a DLP guarantee: enable only
// on authorized, non-sensitive test conversations. Never include full context/history.
export function redactDebugText(value, env={}) {
  if(typeof value!=='string') return undefined;
  let safe=value;
  for(const [k,v] of Object.entries(env)){if(/(?:KEY|TOKEN|PASSWORD|SECRET|COOKIE|AUTHORIZATION)/i.test(k)&&typeof v==='string'&&v.length>=4)safe=safe.split(v).join('[REDACTED]');}
  return safe.slice(0,4000)
    .replace(/-----BEGIN [^-]+-----[\s\S]*?(?:-----END [^-]+-----|$)/gi,'[REDACTED]')
    .replace(/\b(?:Bearer|Basic)\s+[^\s,;]+/gi,'[REDACTED]')
    .replace(/\b(?:api[_ -]?key|authorization|password|passwd|secret|token|cookie|set-cookie)\s*["']?\s*[:=]\s*["']?[^\s,;"']+/gi,'[REDACTED]')
    .replace(/\b(?:sk-[\w-]{8,}|AIza[\w-]{15,}|gh[pousr]_[\w-]{10,}|eyJ[\w-]+\.[\w-]+\.[\w-]+)\b/g,'[REDACTED]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,'[REDACTED_EMAIL]')
    .replace(/\b[A-Za-z0-9_+/-]{24,}={0,2}\b/g,'[REDACTED_TOKEN]')
    .slice(0,2000);
}
const safeId=(v)=>typeof v==='string'&&/^[\w.:-]{1,120}$/.test(v)?v:undefined;
const number=(v)=>typeof v==='number'&&Number.isFinite(v)?v:undefined;
export function emitChatTelemetry(env, data, {now=Date.now(),emit=console.log}={}) {
  try {
    const cfg=runtimeTelemetry(env);if(!cfg)return;
    const c=cfg.capture;
    const event={schemaVersion:TELEMETRY_SCHEMA,event:'falco_chat',eventId:crypto.randomUUID(),timestamp:new Date(now).toISOString(),falcoId:safeId(env.FALCO_WORKER_NAME),runtimeVersion:safeId(env.FALCO_RUNTIME_VERSION??data.runtimeVersion),configurationHash:safeId(env.FALCO_CONFIG_SHA),requestId:safeId(data.requestId),interactionId:safeId(data.requestId),status:safeId(data.status)};
    if(c.metrics)Object.assign(event,{latencyMs:number(data.latencyMs),inputTokens:number(data.usage?.input),outputTokens:number(data.usage?.output)});
    if(c.knowledge){
      event.kvReads=number(data.kvReads);
      const prompt=data.prompt;
      if(prompt){
        const sectionKeys=['corePolicy','instructionsAlwaysOn','instructionsRetrieved','instructionsFull','knowledgeAlwaysOn','knowledgeRetrieved','knowledgeFull','actionAndExamplesHistoryMessage','estimatedSystemPrompt','estimatedTotalWithFixedContext'];
        const sections=Object.fromEntries(sectionKeys.filter(key=>number(prompt.sections?.[key])!==undefined).map(key=>[key,number(prompt.sections[key])]));
        const safeChunks=source=>({selected:(source?.selected??[]).slice(0,12).map(safeId).filter(Boolean),
          fullFallback:source?.fullFallback===true,fallbackReason:safeId(source?.fallbackReason),estimatedTokens:number(source?.estimatedTokens)});
        event.context={strategy:safeId(prompt.strategy),budgetTokens:number(prompt.budgetTokens),fixedPromptTokens:number(prompt.fixedPromptTokens),
          estimatedTokens:number(prompt.estimatedTokens),budgetExceeded:prompt.budgetExceeded===true,retrievalUsed:prompt.retrievalUsed===true,policyOnlyQuery:prompt.policyOnlyQuery===true,
          fallbackCount:number(prompt.fallbackCount),sections,
          instructions:safeChunks(prompt.instructions),knowledge:safeChunks(prompt.knowledge),
          actionMode:safeId(prompt.actions?.mode),selectedActionIds:(prompt.actions?.selected??[]).slice(0,20).map(safeId).filter(Boolean)};
      }
    }
    if(c.workflows)Object.assign(event,{workflowId:safeId(data.workflowId),workflowStep:number(data.workflowStep)});
    if(c.actions)Object.assign(event,{proposedActionId:safeId(data.proposedActionId),reportedActionId:safeId(data.reportedActionId),actionResultSource:data.reportedActionId?'client-reported':undefined});
    if(c.examples&&data.examples) {const e=data.examples;event.examples={enabled:e.enabled===true,libraryVersion:safeId(e.libraryVersion),selected:(e.selected??[]).slice(0,20).map(x=>({id:safeId(x.id),score:number(x.score)})),estimatedTokens:number(e.estimatedTokens),budget:number(e.budget),retrievalMs:number(e.retrievalMs),truncated:e.truncated===true};}
    if(c.providers){
      const p=data.providers;
      Object.assign(event,{provider:safeId(p?.primaryProvider??env.PROVIDER),model:safeId(p?.primaryModel??env.MODEL),finalProvider:safeId(p?.finalProvider),fallbackUsed:p?.fallbackUsed===true,fallbackAttempted:p?.fallbackAttempted===true,fallbackReason:safeId(p?.fallbackReason),
        providerRequestCount:number(p?.providerRequestCount),logicalRequestInputTokens:number(data.usage?.input),logicalRequestOutputTokens:number(data.usage?.output)});
      if(p)event.providerAttempts=(p.attempts??[]).slice(0,10).map(a=>({provider:safeId(a.provider),model:safeId(a.model),errorCode:safeId(a.errorCode),durationMs:number(a.durationMs),fallback:a.fallback===true,attempted:a.attempted!==false,
        inputTokens:number(a.usage?.input),outputTokens:number(a.usage?.output),
        requests:(a.requests??[]).slice(0,8).map(r=>({requestKind:safeId(r.requestKind),inputTokens:number(r.input),outputTokens:number(r.output),estimatedPromptTokens:number(r.estimatedPromptTokens)}))}));
    }
    if(cfg.debugConsent&&Date.parse(cfg.debugUntil)>now){if(c.userMessages)event.userMessage=redactDebugText(data.message,env);if(c.assistantResponses)event.assistantResponse=redactDebugText(data.reply,env);}
    const encoded=JSON.stringify(event);if(new TextEncoder().encode(encoded).length<=16384)emit(encoded);
  }catch{/* Observability cannot fail the request. */}
}
