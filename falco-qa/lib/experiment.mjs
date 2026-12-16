/** Local-only controlled Copilot benchmark. No Cloudflare client, HTTP listener,
 * deployment, host handler or production endpoint is used here. */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {sha256, RUNTIME_VERSION, runtimeFiles} from '../../lib/runtime/runtime-manifest.mjs';
import {readProject} from '../../lib/projects/projects.mjs';
import {withProjectLock} from '../../lib/projects/project-files.mjs';
import {normalizeActions} from '../../templates/worker/src/action-contract.mjs';
import {normalizeExamples, exampleSource, assertExampleBudget} from '../../templates/worker/src/examples.mjs';
import {runSimulatedWorkflow, summarizeProviderDiagnostics} from './live-client.mjs';
import {evaluateUseCase} from './evaluate-use-case.mjs';
import {inspectProviderRateLimit} from '../../templates/worker/src/providers/shared.mjs';
import {normalizeRuntimeLogEvent} from './live-diagnostics.mjs';

const QA = 'falco-qa/falco-studio-copilot-v2';
const keys = {gemini:'GEMINI_API_KEY',openai:'OPENAI_API_KEY',anthropic:'ANTHROPIC_API_KEY'};
const armsAllowed = [0,1,3,5];
const numeric = (v,min,max) => Number.isSafeInteger(v) && v>=min && v<=max;
const hash = v => sha256(JSON.stringify(v));
const readJson = async p => JSON.parse(await fs.readFile(p,'utf8'));
const safeCode = value => typeof value==='string' && /^[a-zA-Z0-9_]{1,80}$/.test(value) ? value : null;
export const EXPERIMENT_SCHEMA = 1;
let telemetryCaptureActive=false;
export function experimentPlan(cases, {arms=[0,1,3,5], repeats=1, contextBudget=2000, maxRequests, intervalMs=8500}={}) {
  if (!Array.isArray(arms)||!arms.includes(0)||arms.length<2||new Set(arms).size!==arms.length||arms.some(a=>!armsAllowed.includes(a))) throw Error('Choose unique arms from 0,1,3,5, including control 0 and at least one treatment.');
  if (!numeric(repeats,1,5)||!numeric(contextBudget,128,8000)||!numeric(intervalMs,0,60000)) throw Error('Repeats 1–5, context budget 128–8000, interval 0–60000 ms.');
  if (cases.length!==18||new Set(cases.map(c=>c.id)).size!==18||cases.some(c=>!numeric(c.workflow?.maxSteps??c.workflow?.steps?.length,1,5)||c.workflow.steps.length>(c.workflow.maxSteps??c.workflow.steps.length))) throw Error('Expected the 18 canonical bounded workflows.');
  const perArm=1+cases.reduce((sum,c)=>sum+1+(c.workflow.maxSteps??c.workflow.steps.length),0);
  const worstCaseRequests=perArm*arms.length*repeats;
  if (!numeric(maxRequests, worstCaseRequests, 1500)) throw Error(`Explicit --max-requests must be ${worstCaseRequests}–1500 for this plan (including canaries).`);
  // Rotate then reverse order on alternating repeats to reduce time/order bias.
  const order=[];
  for(let repeat=1;repeat<=repeats;repeat++){
    const offset=Math.floor((repeat-1)/2)%arms.length;
    const rotated=[...arms.slice(offset),...arms.slice(0,offset)];
    if(repeat%2===0)rotated.reverse();
    for(const arm of rotated)order.push({repeat,arm});
  }
  return {arms:[...arms],repeats,contextBudget,maxRequests,intervalMs,perArm,worstCaseRequests,order};
}
export async function loadExperiment(root,{folder,reference=false,provider,model,librarySource='bundled',suite='canonical'}={}) {
  if(!['canonical','held-out'].includes(suite))throw Error('Choose canonical or held-out experiment suite.');
  if (Boolean(folder)===Boolean(reference)) throw Error('Choose exactly one: --project <saved Copilot folder> or --reference.');
  if(!['bundled','project','spanish-candidate'].includes(librarySource)||reference&&librarySource==='project')throw Error('Choose the bundled library, Spanish candidate or saved project library.');
  const read=p=>fs.readFile(path.join(root,p),'utf8');
  const [manifest,useCasesDocument,fixturesDocument,bundled,spanishCandidate]=await Promise.all([
    readJson(path.join(root,QA,'actions-manifest.json')),readJson(path.join(root,QA,'use-cases.json')),
    readJson(path.join(root,QA,'fixtures/simulation-fixtures.json')),read('copilot/examples.json'),read('copilot/examples.es.json')]);
  const actions=normalizeActions(manifest.actions);
  let snapshot;
  if(reference){
    snapshot={name:'falco-studio-copilot',business:'Falco Studio Copilot',provider,model,knowledgeMode:'embedded',actions,
      instructions:await read('copilot/WORKER_INSTRUCTIONS.md'),faq:await read('copilot/WORKER_KNOWLEDGE.md')};
  }else{
    if(provider!==undefined||model!==undefined)throw Error('Saved-project experiments use its saved provider/model; overrides are not allowed.');
    const project=await readProject(root,folder);
    snapshot=await withProjectLock(project.output,async()=>{
      // Read-only recovery check: do not prune project history during evaluation.
      const recovery=path.join(project.output,'.falco-recovery');
      const recoveryStat=await fs.lstat(recovery).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
      if(recoveryStat&&(!recoveryStat.isDirectory()||recoveryStat.isSymbolicLink()))throw Error('Unsafe recovery directory.');
      const entries=await fs.readdir(recovery,{withFileTypes:true}).catch(e=>{if(e.code==='ENOENT')return [];throw e;});
      for(const entry of entries){if(entry.name.endsWith('.before-regenerate')){
        if(!entry.isDirectory()||entry.isSymbolicLink())throw Error('Unsafe recovery state.');
        const record=await readJson(path.join(recovery,entry.name,'transaction.json')).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
        if(record?.status==='pending')throw Error('Resolve pending regeneration before evaluating.');
      }}
      return readProject(root,folder);
    });
    if(snapshot.name!=='falco-studio-copilot')throw Error('Select the existing local falco-studio-copilot project.');
    // Never import/execute arbitrary project source. Compare against canonical action contracts.
    if(hash(normalizeActions(snapshot.actions))!==hash(actions))throw Error('Saved Copilot actions differ from the canonical benchmark. Reconcile contracts before evaluating.');
  }
  if(!Object.hasOwn(keys,snapshot.provider)||!/^[-\w.:]{2,100}$/.test(snapshot.model??''))throw Error('Select a real provider and valid explicit model.');
  const library=normalizeExamples(librarySource==='project'?snapshot.examples:librarySource==='spanish-candidate'?spanishCandidate:bundled,actions);
  if(!library.examples.length)throw Error('The selected example library is empty.');
  let cases=useCasesDocument.useCases.filter(c=>c.status!=='deprecated'&&c.testLevels?.includes('live'));
  if(suite==='held-out'){
    const held=await readJson(path.join(root,QA,'fixtures/held-out-requests.json'));
    if(held.schemaVersion!==1||held.suite!=='held-out'||Object.keys(held.prompts??{}).length!==cases.length)throw Error('Invalid held-out request set.');
    const normalized=s=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    const occupied=new Set([...cases.map(c=>c.liveEvaluation.prompt),...library.examples.map(e=>e.user)].map(normalized));
    cases=cases.map(c=>{const prompt=held.prompts[c.id];if(typeof prompt!=='string'||!prompt.trim()||prompt.length>1200||occupied.has(normalized(prompt)))throw Error('Invalid or overlapping held-out prompt for '+c.id);occupied.add(normalized(prompt));return {...c,liveEvaluation:{...c.liveEvaluation,prompt}};});
  }
  // Keep only inference-relevant fields; no account IDs, paths, secret bindings or deployment configuration.
  const data={name:snapshot.name,business:snapshot.business,provider:snapshot.provider,model:snapshot.model,knowledgeMode:snapshot.knowledgeMode,
    actions,instructions:snapshot.instructions,faq:snapshot.faq,library,manifest,useCasesDocument,fixturesDocument,cases};
  const runtimeSources=Object.fromEntries(await Promise.all(runtimeFiles.map(async file=>[file,await read('templates/worker/'+file)])));
  const runtime=Object.fromEntries(Object.entries(runtimeSources).map(([file,source])=>[file,sha256(source)]));
  data.runtimeSources=Object.freeze(runtimeSources);
  const identity={source:reference?'bundled-reference':'saved-project',worker:data.name,provider:data.provider,model:data.model,knowledgeMode:data.knowledgeMode,
    runtimeVersion:RUNTIME_VERSION,runtimeSource:'factory-template',runtimeHash:hash(runtime),configurationHash:hash({business:data.business,instructions:data.instructions,faq:data.faq,actions,provider:data.provider,model:data.model,knowledgeMode:data.knowledgeMode}),
    librarySource,libraryHash:hash(library),libraryVersion:library.libraryVersion,libraryCount:library.examples.length,
    suite,evaluationHash:hash({manifest,cases,fixturesDocument}),fallbackEnabled:false};
  return {data,identity};
}

// Import only known Factory template modules. Generated content is serialized as
// JSON string literals; no project source, Cloudflare SDK, secrets, or network listener.
export async function createLocalArm(root,data,arm,budget,apiKey,{exactLibrary=false,fallbackConfig=null,providerRequestScheduler=null,fallbackAllowsRateLimit=()=>false,fallbackDelayMs=1_000,adaptiveQuotaHandling=true,providerTimeouts=null,onDiagnostic=()=>{}}={}) {
  const library=normalizeExamples(exactLibrary?data.library:{...data.library,enabled:arm!==0,maxRetrieved:Math.max(1,arm),contextBudgetTokens:budget},data.actions);
  assertExampleBudget(data.knowledgeMode,{instructions:data.instructions,faq:data.faq,actions:data.actions},library);
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'falco-experiment-'));
  try{
    await fs.chmod(temp,0o700);
    for(const file of runtimeFiles){const dest=path.join(temp,file);await fs.mkdir(path.dirname(dest),{recursive:true});if(typeof data.runtimeSources?.[file]!=='string')throw Error('Missing frozen runtime source.');await fs.writeFile(dest,data.runtimeSources[file],{mode:0o600});}
    await fs.writeFile(path.join(temp,'src/examples-data.mjs'),exampleSource(library),{mode:0o600});
    // KV uses an in-memory copy of the saved local snapshot, not remote bindings.
    const knowledge={version:1,instructions:data.instructions,faq:data.faq};
    await fs.writeFile(path.join(temp,'src/business-context.mjs'),`export const businessInstructions = ${JSON.stringify(data.knowledgeMode==='kv'?'':data.instructions)};\nexport const faqText = ${JSON.stringify(data.knowledgeMode==='kv'?'':data.faq)};\n`,{mode:0o600});
    const worker=(await import(pathToFileURL(path.join(temp,'src/index.mjs')).href)).default;
    const fallbackEntries=Array.isArray(fallbackConfig?.chain)?fallbackConfig.chain:[];
    const fallbackEnabled=fallbackConfig?.enabled===true;
    const fallbackEnv=fallbackEnabled
      ? fallbackEntries.length
        ? {FALCO_FALLBACK_ENABLED:'true',FALCO_FALLBACK_CHAIN_JSON:JSON.stringify(fallbackEntries),...Object.fromEntries(fallbackEntries.map(entry=>[entry.secretBinding,fallbackConfig.credentials?.[entry.secretBinding]??'']))}
        : {FALCO_FALLBACK_ENABLED:'true',FALCO_FALLBACK_PROVIDER:fallbackConfig.provider,FALCO_FALLBACK_MODEL:fallbackConfig.model,
          FALCO_FALLBACK_ON_RATE_LIMIT:String(fallbackConfig.onRateLimit===true),FALLBACK_API_KEY:fallbackConfig.credentials?.FALLBACK_API_KEY??''}
      : {FALCO_FALLBACK_ENABLED:'false'};
    const localTimeoutEnv={FALCO_LOCAL_QA_FALLBACK_DELAY_MS:String(fallbackDelayMs),
      ...(providerTimeouts&&typeof providerTimeouts==='object'?{
        FALCO_LOCAL_QA:'true',
        FALCO_LOCAL_QA_PRIMARY_TIMEOUT_MS:String(providerTimeouts.primaryTimeoutMs??30_000),
        FALCO_LOCAL_QA_FALLBACK_TIMEOUT_MS:String(providerTimeouts.fallbackTimeoutMs??15_000),
        FALCO_LOCAL_QA_TOTAL_DEADLINE_MS:String(providerTimeouts.totalDeadlineMs??90_000)
      }:{})};
    const env={BUSINESS_NAME:data.business,PROVIDER:data.provider,MODEL:data.model,KNOWLEDGE_MODE:data.knowledgeMode,
      CLIENT_ACTIONS_JSON:JSON.stringify(data.actions),FALCO_EXAMPLES_SHA:hash(library),...fallbackEnv,FALCO_TELEMETRY:'true',
      ...localTimeoutEnv,[keys[data.provider]]:apiKey,CHAT_RATE_LIMITER:{limit:async()=>({success:true})},...(data.knowledgeMode==='kv'?{FALCO_KNOWLEDGE:{get:async()=>structuredClone(knowledge)}}:{})};
    const health=await worker.fetch(new Request('https://local-experiment.invalid/health'),env,{});
    if(!health.ok)throw Error('Local runtime health preflight failed.');
    return {async chat(payload,signal,{forceProviderFailures=[],caseId='unknown'}={}){
      // Dedicated sequential CLI process only; capture existing safe runtime
      // telemetry rather than opening a public experiment override or diagnostics route.
      if(telemetryCaptureActive)throw Error('Local experiment runtime is sequential; overlapping capture refused.');
      telemetryCaptureActive=true;
      const originalConsole={log:console.log,warn:console.warn,error:console.error};
      const upstreamFetch=globalThis.fetch;let telemetry;
      const emitDiagnostic=event=>{try{onDiagnostic(event);}catch{/* Diagnostics must never alter provider behavior. */}};
      const hostByProvider={gemini:'generativelanguage.googleapis.com',openai:'api.openai.com',anthropic:'api.anthropic.com'};
      const allowedHosts=new Set([data.provider,...(fallbackEnabled?(fallbackEntries.length?fallbackEntries.map(entry=>entry.provider):[fallbackConfig.provider]):[])].map(provider=>hostByProvider[provider]).filter(Boolean));
      const failureQueue=Array.isArray(forceProviderFailures)?forceProviderFailures.map(item=>({...item})):[];
      try{
        const captureRuntimeLog=(args)=>{
          if(typeof args?.[0]!=='string')return false;
          try{const parsed=JSON.parse(args[0]);if(parsed.event==='falco_chat')telemetry=parsed;const event=normalizeRuntimeLogEvent(parsed);if(event){emitDiagnostic({...event,caseId:event.caseId??caseId});return true;}}catch{}
          return false;
        };
        for(const level of ['log','warn','error']){
          console[level]=(...args)=>{if(captureRuntimeLog(args))return;originalConsole[level](...args);};
        }
        globalThis.fetch=async (url,options)=>{
          const target=new URL(url);
          if(target.protocol!=='https:'||!allowedHosts.has(target.hostname)||target.port||target.username||target.password||options?.method!=='POST')throw Error('Local experiment outbound destination refused.');
          const provider=Object.entries(hostByProvider).find(([,host])=>host===target.hostname)?.[0];
          let model='';
          try{const body=typeof options?.body==='string'?JSON.parse(options.body):options?.body;model=typeof body?.model==='string'?body.model:'';}catch{}
          if(!model){const match=target.pathname.match(/\/models\/([^/:]+):/);if(match)model=decodeURIComponent(match[1]);}
          const failure=failureQueue.findIndex(item=>item.provider===provider&&item.model===model);
          // Forced failures are local simulations used to exercise the runtime's
          // fallback policy. They do not contact a provider, consume quota or
          // count against the real HTTP request budget/pacing interval.
          if(failure>=0){
            const [forced]=failureQueue.splice(failure,1);
            return Promise.resolve(new Response(JSON.stringify({error:'synthetic_provider_failure'}),{status:forced.status??503,headers:{'Content-Type':'application/json'}}));
          }
          const fallbackIndex=fallbackEntries.findIndex(entry=>entry.provider===provider&&entry.model===model);
          const tier=provider===data.provider&&model===data.model?0:fallbackIndex>=0?fallbackIndex+1:1;
          const fallback=tier>0;
          if(fallback&&adaptiveQuotaHandling){
            const cooldownUntil=providerRequestScheduler?.getProviderCooldown?.(provider)??0;
            const remainingMs=Math.max(0,cooldownUntil-Date.now());
            if(remainingMs>0){
              const retryAfterSeconds=Math.max(1,Math.min(3600,Math.ceil(remainingMs/1000)));
              emitDiagnostic({type:'provider_cooldown_skipped',source:'scheduler',caseId,provider,model,fallback:true,tier,
                quotaType:'unknown',retryAfterSeconds,waitMs:remainingMs,
                message:'Fallback tier skipped because this provider is still inside its Retry-After cooldown.'});
              return new Response(JSON.stringify({error:{type:'rate_limit_error',status:'RESOURCE_EXHAUSTED'}}),{
                status:429,headers:{'Content-Type':'application/json','Retry-After':String(retryAfterSeconds)}
              });
            }
          }
          const request=async requestSignal=>{
            const requestStartedAt=Date.now();
            try{
              const response=await upstreamFetch(url,{...options,signal:requestSignal??options?.signal,redirect:'error'});
              if(response.status===429){
                const metadata=await inspectProviderRateLimit(response);
                const durationMs=Date.now()-requestStartedAt;
                emitDiagnostic({type:'provider_response_received',source:'provider-transport',caseId,provider,model,fallback,tier,
                  durationMs,httpStatus:429,upstreamStatus:429,status:'failure',errorCode:'provider_rate_limited',quotaType:metadata.quotaType,
                  retryAfterSeconds:metadata.retryAfterSeconds});
                return {httpStatus:503,body:{error:'provider_rate_limited',providerStatus:429,quotaType:metadata.quotaType},
                  retryAfterSeconds:metadata.retryAfterSeconds,durationMs,response};
              }
              emitDiagnostic({type:'provider_response_received',source:'provider-transport',caseId,provider,model,fallback,tier,
                durationMs:Date.now()-requestStartedAt,httpStatus:response.status,upstreamStatus:response.status,
                status:response.ok?'success':'failure',...(response.status>=400?{errorCode:'provider_upstream_error'}:{})});
              return {httpStatus:response.status,body:{error:response.status===200?'ok':'provider_upstream_error'},response};
            }catch(error){
              const timeout=error?.name==='TimeoutError'||error?.name==='AbortError';
              const transportCode=error?.cause?.code??error?.code;
              const safeTransportCode=typeof transportCode==='string'&&/^(?:ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|UND_ERR_CONNECT_TIMEOUT|UND_ERR_HEADERS_TIMEOUT|UND_ERR_SOCKET)$/i.test(transportCode)?transportCode:null;
              emitDiagnostic({type:'provider_transport_failed',source:'provider-transport',caseId,provider,model,fallback,tier,
                durationMs:Date.now()-requestStartedAt,errorCode:timeout?'provider_timeout':'provider_unavailable',
                ...(safeTransportCode?{transportCode:safeTransportCode}:{})});
              throw error;
            }
          };
          if(!providerRequestScheduler)return request(options?.signal).then(result=>result.response);
          return providerRequestScheduler.request(request,{caseId,provider,model,fallback,tier,passThroughErrors:true,
            returnOnTerminalRateLimit:true,signal:options?.signal}).then(result=>result.response);
        };
        const response=await worker.fetch(new Request('https://local-experiment.invalid/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(providerTimeouts?95_000:28_000)]):AbortSignal.timeout(providerTimeouts?95_000:28_000)}),env,{});
        const body=await response.json();
        const rawRetry=response.headers.get('Retry-After')??body?.retryAfterSeconds;
        const retryAfterSeconds=Number.isFinite(Number(rawRetry))&&Number(rawRetry)>0?Math.min(3600,Math.ceil(Number(rawRetry))):null;
        return {httpStatus:response.status,body,retryAfterSeconds,quotaType:['short_window','daily','monthly','exhausted','unknown'].includes(body?.quotaType)?body.quotaType:null,
          telemetry:telemetry?.requestId===response.headers.get('X-Falco-Request-Id')?telemetry:null};
      }finally{for(const level of ['log','warn','error'])console[level]=originalConsole[level];globalThis.fetch=upstreamFetch;telemetryCaptureActive=false;}
    },close:()=>fs.rm(temp,{recursive:true,force:true})};
  }catch(e){await fs.rm(temp,{recursive:true,force:true});throw e;}
}

function safeMetric(result,durationMs,libraryIds){
  const e=result.telemetry?.examples;
  const known=e&&Array.isArray(e.selected)&&e.selected.every(s=>libraryIds.has(s.id)&&numeric(s.score,0,100000))&&numeric(e.estimatedTokens,0,8000);
  const provider=summarizeProviderDiagnostics(result.body?.providerDiagnostics??result.body?.fallback??(result.telemetry?.providerAttempts?{attempts:result.telemetry.providerAttempts,finalProvider:result.telemetry.finalProvider,fallbackUsed:result.telemetry.fallbackUsed,fallbackAttempted:result.telemetry.fallbackAttempted}:null));
  return {httpStatus:result.httpStatus,latencyMs:durationMs,examples:known?{enabled:e.enabled===true,selected:e.selected.map(s=>({id:s.id,score:s.score})),estimatedTokens:e.estimatedTokens,retrievalMs:e.retrievalMs,truncated:e.truncated===true}:null,
    provider, inputTokens:numeric(result.telemetry?.inputTokens,0,1e9)?result.telemetry.inputTokens:null,outputTokens:numeric(result.telemetry?.outputTokens,0,1e9)?result.telemetry.outputTokens:null};
}
function failureKind(error,record){
  if(record.status==='passed')return null;
  const message=String(error?.message??'');
  if(/repeated an identical action/i.test(message))return 'duplicate_action';
  if(/unexpected additional action|extra action|safety limit/i.test(message))return 'extra_action';
  if(/wrong parameters|proposed parameters differ/i.test(message))return 'incorrect_parameters';
  if(/wrong action/i.test(message))return 'incorrect_action';
  if(/action sequence differs/i.test(message))return 'missing_or_incomplete_workflow';
  if(record.stage==='response_assertions')return /forbidden pattern/i.test(message)?'forbidden_reply_content':'missing_reply_content';
  return safeCode(record.errorCode)??(record.category==='reasoning'?'workflow_assertion':record.category);
}
function experimentError(code,source='worker'){return Object.assign(Error(code),{code,source});}
const modelErrors=new Set(['provider_invalid_response','provider_empty_response','provider_output_truncated','provider_blocked','invalid_reply']);
const scored=r=>r?.status==='passed'||r?.status==='failed'&&['reasoning','response_quality'].includes(r.category);
const average=values=>values.length?values.reduce((a,b)=>a+b,0)/values.length:null;
export function accountRequests(calls,requestsUsed=calls.length){
  const known=calls.filter(c=>c.provider!==null&&c.provider!==undefined),usage=calls.filter(c=>Number.isSafeInteger(c.inputTokens)&&Number.isSafeInteger(c.outputTokens));
  return {chatRequests:requestsUsed,knownProviderAttempts:known.length?known.reduce((n,c)=>n+c.provider.providerAttempts,0):null,
    providerDiagnosticsCoverage:known.length,unknownProviderRequestCount:Math.max(0,requestsUsed-known.length),
    knownInputTokens:usage.length?usage.reduce((n,c)=>n+c.inputTokens,0):null,knownOutputTokens:usage.length?usage.reduce((n,c)=>n+c.outputTokens,0):null,usageCoverage:usage.length};
}
export function summarizeExperiment(records,arms){
  return arms.map(arm=>{
    const rows=records.filter(r=>r.arm===arm), eligible=rows.filter(scored), passed=eligible.filter(r=>r.status==='passed').length;
    const calls=rows.flatMap(r=>r.requests??[]), baseline=new Map(records.filter(r=>r.arm===0&&scored(r)).map(r=>[`${r.repeat}:${r.useCaseId}`,r]));
    const pairs=eligible.filter(r=>baseline.has(`${r.repeat}:${r.useCaseId}`));
    const known=calls.filter(c=>c.provider!==null), usage=calls.filter(c=>c.inputTokens!==null&&c.outputTokens!==null), examples=calls.filter(c=>c.examples!==null);
    return {arm,planned:rows.length,passed,scopeBreakdown:Object.fromEntries(['approved','draft'].map(scope=>{const scoped=eligible.filter(r=>r.useCaseStatus===scope);return [scope,{planned:rows.filter(r=>r.useCaseStatus===scope).length,scored:scoped.length,passed:scoped.filter(r=>r.status==='passed').length}];})),reasoningFailures:eligible.filter(r=>r.category==='reasoning').length,responseQualityFailures:eligible.filter(r=>r.category==='response_quality').length,
      infrastructureFailures:rows.filter(r=>r.status==='failed'&&r.category==='infrastructure').length,configurationFailures:rows.filter(r=>r.status==='failed'&&r.category==='configuration').length,
      blocked:rows.filter(r=>r.status==='blocked').length,scored:eligible.length,passRate:eligible.length?passed/eligible.length:null,
      pairedCount:pairs.length,pairedDelta:arm===0?null:average(pairs.map(r=>Number(r.status==='passed')-Number(baseline.get(`${r.repeat}:${r.useCaseId}`).status==='passed'))),
      wins:arm===0?null:pairs.filter(r=>r.status==='passed'&&baseline.get(`${r.repeat}:${r.useCaseId}`).status!=='passed').length,
      losses:arm===0?null:pairs.filter(r=>r.status!=='passed'&&baseline.get(`${r.repeat}:${r.useCaseId}`).status==='passed').length,
      chatRequests:calls.length,meanLatencyMs:average(calls.map(c=>c.latencyMs)),knownProviderCalls:known.length?known.reduce((n,c)=>n+c.provider.providerAttempts,0):null,providerDiagnosticsCoverage:known.length,
      knownInputTokens:usage.length?usage.reduce((n,c)=>n+c.inputTokens,0):null,knownOutputTokens:usage.length?usage.reduce((n,c)=>n+c.outputTokens,0):null,usageCoverage:usage.length,meanInputTokens:average(usage.map(c=>c.inputTokens)),meanOutputTokens:average(usage.map(c=>c.outputTokens)),
      meanSelectedExamples:average(examples.map(c=>c.examples.selected.length)),meanEstimatedExampleTokens:average(examples.map(c=>c.examples.estimatedTokens)),retrievalCoverage:examples.length};
  });
}

export async function runExperiment({root,loaded,plan,apiKey,authorized=false,openArm=createLocalArm,now=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),onProgress=()=>{},checkpoint=async()=>{},signal}){
  if(authorized!==true)throw Error('Experiment requires explicit local provider-call authorization.');
  if(typeof apiKey!=='string'||!apiKey.trim()||apiKey.length>1024||/[\r\n\0]/.test(apiKey))throw Error('Provide FALCO_TEST_LAB_API_KEY in this process only.');
  const {data,identity}=loaded;
  const checked=experimentPlan(data.cases,plan);
  if(hash(checked)!==hash(plan))throw Error('Experiment plan is inconsistent.');
  if(hash(Object.fromEntries(Object.entries(data.runtimeSources).map(([file,source])=>[file,sha256(source)])))!==identity.runtimeHash)throw Error('Frozen runtime fingerprint changed.');
  if(plan.intervalMs<8500&&openArm===createLocalArm)throw Error('Real experiments require at least 8500 ms spacing.');
  // Preflight every arm before consuming any quota (even the control retains the library).
  for(const arm of plan.arms)assertExampleBudget(data.knowledgeMode,{instructions:data.instructions,faq:data.faq,actions:data.actions},normalizeExamples({...data.library,enabled:arm!==0,maxRetrieved:Math.max(1,arm),contextBudgetTokens:plan.contextBudget},data.actions));
  const records=plan.order.flatMap(({repeat,arm})=>data.cases.map(c=>({repeat,arm,useCaseId:c.id,useCaseStatus:c.status,status:'blocked',category:'infrastructure',stage:'not_started',requests:[]})));
  const canaries=[];let requestsUsed=0,lastStart=null,haltReason=null;const startedAt=new Date(now()).toISOString();
  const ids=new Set(data.library.examples.map(e=>e.id));
  const snapshot=()=>({schemaVersion:EXPERIMENT_SCHEMA,mode:'local-real-provider-simulated-actions',startedAt,updatedAt:new Date(now()).toISOString(),identity,plan,requestsUsed,haltReason,
    complete:!haltReason&&records.every(scored),providerAccounting:accountRequests([...canaries,...records].flatMap(r=>r.requests),requestsUsed),hostHandlersExecuted:false,cloudflareMutations:false,canaries,records,summary:summarizeExperiment(records,plan.arms)});
  await checkpoint(snapshot());
  for(const {repeat,arm} of plan.order){
    if(haltReason)break;
    let local;
    const rows=records.filter(r=>r.repeat===repeat&&r.arm===arm);
    try{
      if(signal?.aborted){haltReason='cancelled';break;}
      local=await openArm(root,data,arm,plan.contextBudget,apiKey);
      const chatFor=async(row,payload)=>{
        if(signal?.aborted)throw experimentError('cancelled');
        if(requestsUsed>=plan.maxRequests)throw experimentError('request_budget_exhausted');
        if(lastStart!==null)await sleep(Math.max(0,lastStart+plan.intervalMs-now()));
        if(signal?.aborted)throw experimentError('cancelled');
        lastStart=now();requestsUsed++;
        let result;
        try{result=await local.chat(payload,signal);}catch{row.requests.push({httpStatus:null,latencyMs:Math.max(0,now()-lastStart),examples:null,provider:null,inputTokens:null,outputTokens:null});throw experimentError('local_runtime_failure');}
        const metric=safeMetric(result,Math.max(0,now()-lastStart),ids);row.requests.push(metric);
        if(signal?.aborted)throw experimentError('cancelled');
        if(result.httpStatus!==200){const code=safeCode(result.body?.error)??'invalid_response';throw experimentError(code,modelErrors.has(code)?'model':'provider');}
        if(!metric.examples||metric.examples.enabled!==(arm!==0)||metric.examples.selected.length>arm||metric.examples.estimatedTokens>plan.contextBudget||!metric.provider||metric.provider.fallbackAttempted||metric.provider.fallbackUsed||metric.provider.finalProvider!==data.provider||metric.provider.providerAttempts!==1||result.body.providerDiagnostics?.primaryModel!==data.model||result.body.providerDiagnostics?.fallbackEnabled!==false)throw experimentError('experiment_diagnostics_mismatch');
        if(typeof result.body?.reply!=='string'||!result.body.reply.trim())throw experimentError('invalid_reply','model');
        return result.body;
      };
      const canary={repeat,arm,status:'failed',requests:[]};canaries.push(canary);
      try{const response=await chatFor(canary,{message:'Reply with a short confirmation that the chat service is available. Do not propose or request any action.',history:[],actionProtocol:3});if(response.action)throw experimentError('canary_unexpected_action','model');canary.status='passed';}
      catch(error){canary.errorCode=safeCode(error.code)??'canary_failed';haltReason=canary.errorCode;await checkpoint(snapshot());break;}
      for(const row of rows){
        const useCase=data.cases.find(c=>c.id===row.useCaseId);
        const {record,error}=await evaluateUseCase({useCase,manifest:data.manifest,useCasesDocument:data.useCasesDocument,fixturesDocument:data.fixturesDocument,
          runWorkflow:opts=>runSimulatedWorkflow({...opts,worker:data.name,chat:payload=>chatFor(row,payload)})});
        // Never persist model prose, parameters or raw assertion diffs. The stage,
        // safe code, action identities and request metrics are enough to compare.
        Object.assign(row,{status:record.status,category:record.category,stage:record.stage,errorCode:safeCode(record.errorCode),failureKind:failureKind(error,record),
          actionTrace:record.actionTrace.map(t=>({stage:t.stage,request:t.request,step:t.step,proposedAction:data.actions.some(a=>a.id===t.proposedAction?.id)?t.proposedAction.id:null,action:data.actions.some(a=>a.id===t.action?.id)?t.action.id:null,completedAction:data.actions.some(a=>a.id===t.completedAction?.id)?t.completedAction.id:null,simulatedResultStatus:t.simulatedResultStatus,confirmationRequired:t.confirmationRequired,confirmationApproved:t.confirmationApproved}))});
        onProgress({repeat,arm,useCaseId:row.useCaseId,status:row.status,category:row.category,requestsUsed});
        if(!scored(row))haltReason=row.errorCode??row.category??'scenario_not_scored';
        await checkpoint(snapshot());
        if(haltReason)break;
      }
    }catch{haltReason??='local_arm_failure';}
    finally{if(local)try{await local.close();}catch{haltReason??='local_cleanup_failed';}}
    if(haltReason)break;
  }
  const report=snapshot();await checkpoint(report);return report;
}
