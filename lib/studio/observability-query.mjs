import {randomUUID} from 'node:crypto';
import {redactDebugText} from '../../templates/worker/src/telemetry.mjs';
const id=v=>typeof v==='string'&&/^[\w.:-]{1,120}$/.test(v)?v:undefined;
const num=v=>typeof v==='number'&&Number.isFinite(v)?v:undefined;
export function buildTelemetryQuery(project,input,now=Date.now()){
  if(!/^[a-f0-9]{32}$/i.test(project.accountId??'')||!/^falco-[a-z0-9-]{1,57}$/.test(project.name??''))throw Error('Select a linked Falco and exact account.');
  const {from,to,offset,limit=100}=input??{};
  if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from>=to||to>now+60000||from<now-7*86400000-60000)throw Error('Select a valid interval within the last seven days.');
  if(!Number.isInteger(limit)||limit<1||limit>200||(offset!==undefined&&(typeof offset!=='string'||offset.length>256||/[\r\n]/.test(offset))))throw Error('Invalid telemetry page.');
  return {queryId:'falco-'+randomUUID(),dry:true,view:'events',timeframe:{from,to},limit,...(offset?{offset,offsetDirection:'next'}:{}),parameters:{filterCombination:'and',filters:[{key:'$metadata.service',operation:'eq',type:'string',value:project.name}]}};
}
function extract(row,project,includeContent){
  // Require Cloudflare-owned identity, not user-supplied log fields.
  const m=row?.$metadata;
  if(m?.service!==project.name||m.account!==project.accountId||row?.$workers?.scriptName&&row.$workers.scriptName!==project.name)return null;
  let e=row.source;
  if(typeof e==='string'){try{e=JSON.parse(e);}catch{return null;}}
  if(!['falco_chat','falco_interaction_chunk','falco_telemetry_failure'].includes(e?.event)&&typeof e?.message==='string'){try{e=JSON.parse(e.message);}catch{return null;}}
  if(e?.falcoId&&e.falcoId!==project.name||!id(e?.requestId))return null;
  if(e.event==='falco_telemetry_failure')return {event:e.event,eventId:id(e.eventId)??id(m.id),requestId:id(e.requestId),kind:id(e.kind),reason:id(e.reason),documentId:id(e.documentId),providerRequestId:id(e.providerRequestId)};
  if(e.event==='falco_interaction_chunk'){
    if(!id(e.documentId)||!id(e.kind)||!Number.isInteger(e.chunkIndex)||!Number.isInteger(e.chunkCount)||e.chunkIndex<0||e.chunkCount<=e.chunkIndex||typeof e.content!=='string'||e.content.length>1500)return null;
    return {event:e.event,schemaVersion:2,eventId:id(e.eventId)??id(m.id),requestId:id(e.requestId),interactionId:id(e.interactionId),runtimeVersion:id(e.runtimeVersion),configurationHash:id(e.configurationHash),versionId:id(row.$workers?.scriptVersion?.id),kind:id(e.kind),documentId:id(e.documentId),chunkIndex:e.chunkIndex,chunkCount:e.chunkCount,textLength:num(e.textLength),redacted:e.redacted===true,provider:id(e.provider),model:id(e.model),providerAttemptId:id(e.providerAttemptId),providerRequestId:id(e.providerRequestId),requestKind:id(e.requestKind),httpStatus:num(e.httpStatus),latencyMs:num(e.latencyMs),...(includeContent?{content:e.content}:{})};
  }
  if(e.event!=='falco_chat')return null;
  const event={event:'falco_chat',eventId:id(e.eventId)??id(m.id),requestId:id(e.requestId),interactionId:id(e.interactionId),workflowId:id(e.workflowId),workflowStep:num(e.workflowStep),timestamp:num(row.timestamp),runtimeVersion:id(e.runtimeVersion),configurationHash:id(e.configurationHash),versionId:id(row.$workers?.scriptVersion?.id),status:id(e.status),latencyMs:num(e.latencyMs),inputTokens:num(e.inputTokens),outputTokens:num(e.outputTokens),provider:id(e.provider),model:id(e.model),fallbackUsed:e.fallbackUsed===true,proposedActionId:id(e.proposedActionId),reportedActionId:id(e.reportedActionId),actionResultSource:e.reportedActionId?'client-reported':undefined,
    providerRequestCount:num(e.providerRequestCount),logicalRequestInputTokens:num(e.logicalRequestInputTokens),logicalRequestOutputTokens:num(e.logicalRequestOutputTokens)};
  if(e.examples&&Array.isArray(e.examples.selected))event.examples={selected:e.examples.selected.slice(0,20).map(x=>({id:id(x.id),score:num(x.score)})),estimatedTokens:num(e.examples.estimatedTokens),budget:num(e.examples.budget),libraryVersion:id(e.examples.libraryVersion)};
  if(e.context&&typeof e.context==='object'){
    const safeSource=source=>({selected:Array.isArray(source?.selected)?source.selected.slice(0,12).map(id).filter(Boolean):[],
      fullFallback:source?.fullFallback===true,fallbackReason:id(source?.fallbackReason),estimatedTokens:num(source?.estimatedTokens)});
    const allowedSections=['corePolicy','instructionsAlwaysOn','instructionsRetrieved','instructionsFull','knowledgeAlwaysOn','knowledgeRetrieved','knowledgeFull','actionAndExamplesHistoryMessage','estimatedSystemPrompt','estimatedTotalWithFixedContext'];
    const sections=Object.fromEntries(allowedSections.filter(key=>num(e.context.sections?.[key])!==undefined).map(key=>[key,num(e.context.sections[key])]));
    event.context={strategy:id(e.context.strategy),budgetTokens:num(e.context.budgetTokens),fixedPromptTokens:num(e.context.fixedPromptTokens),
      estimatedTokens:num(e.context.estimatedTokens),budgetExceeded:e.context.budgetExceeded===true,retrievalUsed:e.context.retrievalUsed===true,policyOnlyQuery:e.context.policyOnlyQuery===true,
      fallbackCount:num(e.context.fallbackCount),sections,instructions:safeSource(e.context.instructions),knowledge:safeSource(e.context.knowledge),
      actionMode:id(e.context.actionMode),selectedActionIds:Array.isArray(e.context.selectedActionIds)?e.context.selectedActionIds.slice(0,20).map(id).filter(Boolean):[]};
  }
  if(Array.isArray(e.providerAttempts))event.providerAttempts=e.providerAttempts.slice(0,10).map(a=>({provider:id(a.provider),model:id(a.model),errorCode:id(a.errorCode),durationMs:num(a.durationMs),fallback:a.fallback===true,
    inputTokens:num(a.inputTokens),outputTokens:num(a.outputTokens),
    requests:Array.isArray(a.requests)?a.requests.slice(0,8).map(r=>({requestKind:id(r.requestKind),inputTokens:num(r.inputTokens),outputTokens:num(r.outputTokens),estimatedPromptTokens:num(r.estimatedPromptTokens)})):[]}));
  if(includeContent){event.userMessage=redactDebugText(e.userMessage);event.assistantResponse=redactDebugText(e.assistantResponse);}
  return event;
}
// A dedicated token is optional and usable only for its explicitly bound account.
// A verified Wrangler session remains mandatory for account selection and isolation.
export function observabilitySession(session,env=process.env){
  const account=env.FALCO_OBSERVABILITY_ACCOUNT_ID;
  const token=env.FALCO_OBSERVABILITY_API_TOKEN;
  if(typeof account==='string'&&/^[a-f0-9]{32}$/i.test(account)&&account.toLowerCase()===session.accountId?.toLowerCase()&&typeof token==='string'&&token.trim())return {...session,token:token.trim(),authSource:'FALCO_OBSERVABILITY_API_TOKEN'};
  return session;
}
export async function probeObservabilityPermission({accountId,token},{fetcher=fetch,now=Date.now()}={}){
  if(!/^[a-f0-9]{32}$/i.test(accountId||'')||typeof token!=='string'||!token)return {status:'not_tested',label:'No Cloudflare credential available'};
  const query={queryId:'falco-permission-'+randomUUID(),dry:true,view:'events',timeframe:{from:now-60000,to:now},limit:1,
    parameters:{filterCombination:'and',filters:[{key:'$metadata.account',operation:'eq',type:'string',value:accountId}]}};
  let response;
  try{response=await fetcher(`https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/observability/telemetry/query`,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(query),redirect:'error',signal:AbortSignal.timeout(8000)});}
  catch{return {status:'unavailable',label:'Observability permission check could not reach Cloudflare'};}
  const status=response.status;try{await response.body?.cancel();}catch{}
  if(response.ok)return {status:'passed',httpStatus:status,label:'Workers Observability query permission verified'};
  if(status===403)return {status:'denied',httpStatus:status,label:'HTTP 403 · credential lacks Workers Observability Write'};
  if(status===401)return {status:'expired',httpStatus:status,label:'HTTP 401 · credential expired or invalid'};
  return {status:'not_tested',httpStatus:status,label:`Permission probe inconclusive (HTTP ${status})`};
}

export async function queryTelemetry(project,session,input,{fetcher=fetch,now=Date.now()}={}){
  if(session.accountId!==project.accountId)throw Error('Telemetry account mismatch.');
  const query=buildTelemetryQuery(project,input,now);
  let response;try{response=await fetcher(`https://api.cloudflare.com/client/v4/accounts/${project.accountId}/workers/observability/telemetry/query`,{method:'POST',headers:{Authorization:'Bearer '+session.token,'Content-Type':'application/json'},body:JSON.stringify(query),redirect:'error',signal:AbortSignal.timeout(15000)});}catch{const error=Error('Cloudflare Observability is unavailable. Check network connectivity and retry.');error.httpStatus=502;error.code='cloudflare_observability_unavailable';throw error;}
  if(!response.ok){const status=response.status;try{await response.body?.cancel();}catch{}const error=Error(status===403?'Cloudflare denied the telemetry query (HTTP 403). The selected Wrangler credential does not have Workers Observability Write. Wrangler authorization may not expose this permission; to enable the Explorer, set FALCO_OBSERVABILITY_API_TOKEN and FALCO_OBSERVABILITY_ACCOUNT_ID in the Studio process environment to a scoped API Token and its exact account ID. Cloudflare Dashboard logs remain available.':status===401?'Cloudflare rejected the telemetry credential (HTTP 401). Reauthenticate the selected connection or replace the scoped Observability API Token.':`Cloudflare telemetry query failed (HTTP ${status}).`);error.httpStatus=status;error.upstreamStatus=status;error.code=status===403?'cloudflare_observability_permission_denied':status===401?'cloudflare_observability_authentication_failed':'cloudflare_observability_query_failed';throw error;}
  // Bound response bytes; never return raw upstream logs or tokens to Studio.
  const reader=response.body.getReader(), chunks=[];let size=0;try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8_000_000){await reader.cancel();throw Error('Telemetry response too large. Reduce the interval or page size.');}chunks.push(value);}}finally{reader.releaseLock();}
  let payload;try{payload=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw Error('Invalid Observability response.');}
  const rows=payload.result?.events?.events;if(!payload.success||!Array.isArray(rows))throw Error('Cloudflare did not return an events page.');
  // No ambiguous identity is exposed. Discard rows not attributable to the selected Worker.
  const scoped=rows.filter(r=>r?.$metadata?.service===project.name&&r.$metadata.account===project.accountId);
  if(scoped.length!==rows.length)throw Error('Unexpected or missing Cloudflare event identity; page refused.');
  const events=scoped.map(r=>extract(r,project,input.includeContent===true)).filter(Boolean);
  const last=rows.at(-1)?.$metadata?.id;
  return {schemaVersion:1,worker:project.name,accountId:project.accountId,authSource:session.authSource||'wrangler-connection',interval:query.timeframe,extractedAt:new Date(now).toISOString(),contentIncluded:input.includeContent===true,events,matchedRows:rows.length,nextOffset:rows.length===query.limit&&typeof last==='string'?last:null,complete:false,notice:'Sampled, bounded page; absence is not evidence of no activity. Only recognized Falco chat and interaction evidence events included. Historical artifact matching is not verified.'};
}
