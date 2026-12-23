// Versioned summary telemetry plus explicit full-fidelity interaction evidence.
export const TELEMETRY_SCHEMA = 1;
const profiles = ['off','basic','detailed','interaction-debug','full'];
const flags = ['metrics','providers','examples','actions','workflows','knowledge','errors','traces','invocationLogs','userMessages','assistantResponses'];
const debugMax = 24 * 60 * 60 * 1000;
export function normalizeTelemetry(raw, {now=Date.now(), allowExpired=false}={}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Invalid observability configuration.');
  if (Object.keys(raw).some(k=>!['profile','samplingRate','capture','debugUntil','debugConsent'].includes(k))) throw Error('Unknown observability setting.');
  const profile=raw.profile;
  if (!profiles.includes(profile)) throw Error('Invalid observability profile.');
  const samplingRate=raw.samplingRate ?? 1;
  if (typeof samplingRate!=='number'||!Number.isFinite(samplingRate)||samplingRate<0||samplingRate>1) throw Error('Sampling rate must be between 0 and 1.');
  const detailed=['detailed','interaction-debug','full'].includes(profile);
  const capture={metrics:true,providers:true,examples:detailed,actions:detailed,workflows:detailed,knowledge:detailed,errors:true,traces:detailed,invocationLogs:false,userMessages:false,assistantResponses:false};
  if (raw.capture!==undefined) {
    if (!raw.capture || typeof raw.capture!=='object'||Array.isArray(raw.capture)||Object.entries(raw.capture).some(([k,v])=>!flags.includes(k)||typeof v!=='boolean')) throw Error('Invalid observability capture settings.');
    Object.assign(capture,raw.capture);
  }
  if(profile==='full') return {profile,samplingRate:1,capture:Object.fromEntries(flags.map(k=>[k,true])),debugUntil:null,debugConsent:false};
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
    const encoded=JSON.stringify(event);if(new TextEncoder().encode(encoded).length<=16384)emit(encoded);else emit(JSON.stringify({event:'falco_telemetry_failure',requestId:data.requestId,reason:'summary_too_large'}));
  }catch{/* Observability cannot fail the request. */}
}

// Full capture intentionally records application content. Never serialize headers,
// env, authentication metadata or Turnstile tokens. Exact bound secret values are
// removed before chunking; arbitrary credentials typed by users are not detectable.
const encoder=new TextEncoder();
const secretName=/(?:^|_)(?:API_KEY|KEY|SECRET|TOKEN|PASSWORD|COOKIE|AUTHORIZATION)(?:_\d+)?$/i;
const maxEventBytes=12000;
export function createInteractionEvidence(env,requestId,runtimeVersion,{emit=console.log}={}) {
  if(runtimeTelemetry(env)?.profile!=='full')return null;
  const base={schemaVersion:2,requestId,interactionId:requestId,falcoId:safeId(env.FALCO_WORKER_NAME),runtimeVersion,configurationHash:safeId(env.FALCO_CONFIG_SHA)};
  const secrets=Object.entries(env).filter(([k,v])=>secretName.test(k)&&typeof v==='string'&&v.length>=4).map(([,v])=>v).sort((a,b)=>b.length-a.length);
  let failed=0,emittedBytes=0;const documents=[];
  // Cloudflare caps all log data per invocation at 256 KB, including platform metadata.
  // Reserve space for the final response, manifest and summary; fail visibly on overflow.
  const normalBudget=150000,finalBudget=180000,manifestBudget=200000;
  const send=(event)=>{const encoded=JSON.stringify({...base,eventId:crypto.randomUUID(),timestamp:new Date().toISOString(),...event});emit(encoded);emittedBytes+=encoder.encode(encoded).length;};
  const failure=(kind,reason,meta={})=>{failed++;try{send({event:'falco_telemetry_failure',kind,reason,...meta});}catch{/* Preserve the application response even if console fails. */}};
  function record(kind,value,meta={}) {
    const documentId=crypto.randomUUID();
    try {
      let text=typeof value==='string'?value:JSON.stringify(value);
      if(typeof text!=='string')throw Error('not_serializable');
      let redacted=false;
      for(const secret of secrets){for(const variant of new Set([secret,JSON.stringify(secret).slice(1,-1)])){if(text.includes(variant)){text=text.split(variant).join('[REDACTED_BOUND_SECRET]');redacted=true;}}}
      // 1,500 UTF-16 code units per chunk bounds even worst-case JSON escaping;
      // avoid cutting a surrogate pair. Preserve every character and index.
      const chunks=[];
      for(let start=0;start<text.length;){let end=Math.min(start+1500,text.length);if(end<text.length&&/[\uD800-\uDBFF]/.test(text[end-1]))end--;chunks.push(text.slice(start,end));start=end;}
      if(!chunks.length)chunks.push('');
      const encodedChunks=[];
      for(let i=0;i<chunks.length;i++){
        const event={...base,event:'falco_interaction_chunk',eventId:crypto.randomUUID(),timestamp:new Date().toISOString(),kind,documentId,chunkIndex:i,chunkCount:chunks.length,textLength:text.length,redacted,...meta,content:chunks[i]};
        const encoded=JSON.stringify(event);if(encoder.encode(encoded).length>maxEventBytes)throw Error('chunk_too_large');encodedChunks.push(encoded);
      }
      const bytes=encodedChunks.reduce((n,x)=>n+encoder.encode(x).length,0);
      const budget=kind==='interaction_manifest'?manifestBudget:kind==='assistant_response'?finalBudget:normalBudget;
      if(emittedBytes+bytes>budget){failure(kind,'invocation_log_budget_exceeded',{documentId,...meta});return null;}
      for(const encoded of encodedChunks){emit(encoded);emittedBytes+=encoder.encode(encoded).length;}
      documents.push({documentId,kind,chunkCount:chunks.length,...meta});
      return documentId;
    }catch{failure(kind,'capture_failed',{documentId,...meta});return null;}
  }
  function wrapFetcher(fetcher,meta){
    return async (url,options)=>{
      const providerRequestId=crypto.randomUUID();const correlation={...meta,providerRequestId};const started=Date.now();
      // URL and headers are deliberately excluded; provider/model identify the transport.
      record('provider_request',options.body,correlation);
      try{
        const response=await fetcher(url,options);
        try{
          const raw=await response.clone().text();
          record('provider_response',raw,{...correlation,httpStatus:response.status,latencyMs:Date.now()-started});
          let parsed;try{parsed=JSON.parse(raw);}catch{/* Raw malformed response still captured. */}
          const usage=parsed?.usageMetadata??parsed?.usage;
          record('provider_usage',{available:usage!==undefined,usage:usage??null},{...correlation,httpStatus:response.status});
        }catch{failure('provider_response','response_capture_failed',correlation);}
        return response;
      }catch(error){record('provider_transport_failure',{name:['TimeoutError','AbortError'].includes(error?.name)?error.name:'transport_error',latencyMs:Date.now()-started},correlation);throw error;}
    };
  }
  function finish(data){record('interaction_manifest',{...data,documents:[...documents],captureFailures:failed,emittedBytes});}
  return {record,wrapFetcher,finish};
}
