#!/usr/bin/env node
// Local qualification runner. No production Worker requests or host actions.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {isDeepStrictEqual} from 'node:util';
import {readProject} from '../lib/projects/projects.mjs';
import {qualificationStatus,importQualification,runQualificationGate,runCountedRerun,recordManual,approveQualification,verifyKnownRuntime} from '../lib/projects/qualification.mjs';
import {normalizeActions} from '../templates/worker/src/action-contract.mjs';
import {verifyBundle} from '../lib/runtime/bundle-preflight.mjs';
import {createLocalArm} from './lib/experiment.mjs';
import {classifyFailureSource,runSimulatedWorkflow,summarizeProviderDiagnostics,safeScenarioFailure} from './lib/live-client.mjs';
import {normalizeEvaluatorConfig,EVALUATOR_BINDING,EVALUATOR_CONFIG,requestGeminiEvaluation,resolveLanguageEvaluation} from './lib/semantic-evaluator.mjs';
import {evaluateLiveScenarioAssertionsDetailed,matchExpectedParams} from './lib/live-assertions.mjs';
import {liveCheckpointPath,liveConfigurationFingerprint,liveProviderConfigurationFingerprint,liveScheduleFingerprint,readLiveCheckpoint,writeLiveCheckpoint,validateLiveCheckpoint,normalizeCompletedScenario,restoreLiveScenarioState} from './lib/live-checkpoint.mjs';
import {createLiveRequestScheduler,normalizeLiveScheduleOptions,waitForLiveDelay} from './lib/live-scheduler.mjs';
import {resolveFallbackQualification,fallbackProbeRequestCount,assertFallbackProbeResult,assertRateLimitFallbackResult} from './lib/fallback-adapter.mjs';
import {parseTapFailures,sanitizeTapDiagnostics,tapSummary} from './lib/tap-diagnostics.mjs';
import {normalizeDiagnosticSelection,runDiagnosticOnly} from './lib/live-selection.mjs';
import {withProjectLock} from '../lib/projects/project-files.mjs';
import {normalizeLiveDiagnosticEvent} from './lib/live-diagnostics.mjs';
import {classifyLiveInterruption,runWithLiveProviderRetries,preserveLiveRequestError} from './lib/live-recovery.mjs';
import {advanceScenarioAttempt,MAX_SCENARIO_ATTEMPTS} from './lib/live-retry-policy.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const keyNames={gemini:'GEMINI_API_KEY',openai:'OPENAI_API_KEY',anthropic:'ANTHROPIC_API_KEY'};
function report(status,reason,extra={}){return {status,reason,...extra};}
function supported(p){if(!p.accountId)return 'Link an explicit Cloudflare account first.';if(!keyNames[p.provider])return 'A real provider is required.';if(p.knowledgeMode!=='embedded')return 'KV version binding is not qualified by this runner.';if(p.budget)return 'Budget-enabled candidate requires a dedicated exact-runtime adapter.';return null;}
async function technical(p){
  const problem=supported(p);if(problem)return report('BLOCKED',problem);
  try{await verifyKnownRuntime(root,p);}catch(error){
    const mismatch=/^Runtime differs from Factory template: ([a-zA-Z0-9._/-]+)\.$/.exec(String(error?.message??''));
    return report('BLOCKED',mismatch?`Runtime differs from Factory template: ${mismatch[1]}.`:'Runtime verification failed; inspect Worker source and Wrangler configuration.');
  }
  if(p.actions.length&&p.name!=='falco-studio-copilot')return report('BLOCKED','No trusted technical integration adapter for this actionful Falco yet.');
  const dirs=['tests/runtime','tests/providers','tests/qualification'];
  if(p.name==='falco-studio-copilot'){
    const base='falco-qa/falco-studio-copilot-v2';const manifest=JSON.parse(await fs.readFile(path.join(root,base,'actions-manifest.json'),'utf8'));
    if(!isDeepStrictEqual(p.actions,normalizeActions(manifest.actions)))return report('BLOCKED','Copilot Actions do not match the canonical integration adapter.');
    dirs.push(...['contract','handler','simulation','browser'].map(d=>base+'/tests/'+d));
  }
  const results=[];
  // Whitelist environment: no Cloudflare or provider credentials passed to technical tests.
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>['PATH','Path','HOME','USERPROFILE','SystemRoot','SYSTEMROOT','TEMP','TMP','TMPDIR','APPDATA','LOCALAPPDATA','PATHEXT','COMSPEC','PLAYWRIGHT_BROWSERS_PATH'].includes(k)));
  for(const dir of dirs){const files=(await fs.readdir(path.join(root,dir))).filter(f=>f.endsWith('.test.mjs')).map(f=>path.join(dir,f));if(!files.length)return report('BLOCKED','Missing technical suite.',{results});
    const r=spawnSync(process.execPath,['--test','--test-reporter=tap',...files],{cwd:root,env,encoding:'utf8',timeout:180000,maxBuffer:12*1024*1024});
    const output=[r.stdout||'',r.stderr||''].filter(Boolean).join('\n');
    const counts=tapSummary(r.stdout||'');
    const failures=parseTapFailures(output).map(item=>({...item,diagnostic:sanitizeTapDiagnostics(item.diagnostic)}));
    const row={suite:dir,...counts,...(failures.length?{failures}:{}),...(r.error?{runnerError:sanitizeTapDiagnostics(r.error.message)}:{})};results.push(row);
    if(r.error||r.status!==0||row.total<1||row.failed!==0||row.cancelled!==0){
      const first=failures[0];
      return report('FAIL',first?`Technical suite ${dir} failed: ${first.name}`:'Technical suite did not pass. Diagnostics are included in results.',{results});
    }
    if(row.skipped!==0||row.passed!==row.total)return report('BLOCKED','Technical suite contains skipped or missing tests.',{results});
  }
  try{const bytes=await verifyBundle(p);return report('PASS','Known runtime and trusted local suites passed; dry-run verified.',{results,bundleBytes:bytes});}catch{return report('BLOCKED','Wrangler dry-run unavailable or failed.',{results});}
}
const sleep = ms => new Promise(resolve=>setTimeout(resolve,Math.max(0,ms)));
const LIVE_RETRY_LIMIT_MAX = 5;
const LIVE_PROVIDER_TIMEOUTS=Object.freeze({primaryTimeoutMs:30_000,fallbackTimeoutMs:15_000,totalDeadlineMs:90_000});
const SAFE_PROGRESS_PHASES = new Set(['starting','waiting','paused','request','retry_wait','scenario_started','scenario_completed','scenario_wait','scenario_retry_wait','turn_wait','quota_wait','fallback','fallback_delay','evaluator','completed','completed_with_failures','interrupted','cancelled']);

function emitLiveProgress(data) {
  const phase=SAFE_PROGRESS_PHASES.has(data.phase)?data.phase:'waiting';
  const safe={
    phase,
    ...(typeof data.caseId==='string'?{caseId:data.caseId.slice(0,100)}:{}),
    completedCases:Number.isSafeInteger(data.completedCases)?data.completedCases:0,
    totalCases:Number.isSafeInteger(data.totalCases)?data.totalCases:0,
    calls:Number.isSafeInteger(data.calls)?data.calls:0,
    maxRequests:Number.isSafeInteger(data.maxRequests)?data.maxRequests:0,
    scenarioDelayMs:Number.isSafeInteger(data.scenarioDelayMs)?data.scenarioDelayMs:5_000,
    turnDelayMs:Number.isSafeInteger(data.turnDelayMs)?data.turnDelayMs:1_000,
    fallbackDelayMs:Number.isSafeInteger(data.fallbackDelayMs)?data.fallbackDelayMs:1_000,
    conversationTurns:Number.isSafeInteger(data.conversationTurns)?data.conversationTurns:0,
    workerChatRequests:Number.isSafeInteger(data.workerChatRequests)?data.workerChatRequests:0,
    providerHttpAttempts:Number.isSafeInteger(data.providerHttpAttempts)?data.providerHttpAttempts:(Number.isSafeInteger(data.calls)?data.calls:0),
    providerResponses:Number.isSafeInteger(data.providerResponses)?data.providerResponses:0,
    providerFailures:Number.isSafeInteger(data.providerFailures)?data.providerFailures:0,
    fallbackHttpAttempts:Number.isSafeInteger(data.fallbackHttpAttempts)?data.fallbackHttpAttempts:0,
    evaluatorHttpAttempts:Number.isSafeInteger(data.evaluatorHttpAttempts)?data.evaluatorHttpAttempts:0,
    rateLimitResponses:Number.isSafeInteger(data.rateLimitResponses)?data.rateLimitResponses:0,
    adaptiveQuotaHandling:data.adaptiveQuotaHandling!==false,
    nextRequestInMs:Number.isFinite(data.nextRequestInMs)?Math.max(0,Math.floor(data.nextRequestInMs)):0,
    ...(Number.isInteger(data.retryAttempt)?{retryAttempt:data.retryAttempt}:{}),
    ...(Number.isInteger(data.maxRetries)?{maxRetries:data.maxRetries}:{}),
    ...(Number.isInteger(data.scenarioAttempt)?{scenarioAttempt:data.scenarioAttempt}:{}),
    ...(Number.isInteger(data.maxScenarioAttempts)?{maxScenarioAttempts:data.maxScenarioAttempts}:{}),
    ...(Number.isInteger(data.nextScenarioAttempt)?{nextScenarioAttempt:data.nextScenarioAttempt}:{}),
    ...(typeof data.provider==='string'?{provider:data.provider}:{}),
    ...(typeof data.model==='string'?{model:data.model}:{}),
    ...(typeof data.fallback==='boolean'?{fallback:data.fallback}:{}),
    ...(Number.isInteger(data.tier)?{tier:data.tier}:{}),
    ...(typeof data.quotaType==='string'?{quotaType:data.quotaType}:{}),
    ...(Number.isFinite(data.elapsedMs)?{elapsedMs:Math.max(0,Math.floor(data.elapsedMs))}:{}),
    ...(Number.isFinite(data.totalWaitMs)?{totalWaitMs:Math.max(0,Math.floor(data.totalWaitMs))}:{}),
    ...(Number.isFinite(data.currentWaitMs)?{currentWaitMs:Math.max(0,Math.floor(data.currentWaitMs))}:{}),
    ...(Number.isFinite(data.observedMinimumGapMs)?{observedMinimumGapMs:Math.max(0,Math.floor(data.observedMinimumGapMs))}:{}),
    ...(Number.isInteger(data.intervalViolations)?{intervalViolations:data.intervalViolations}:{}),
    ...(typeof data.message==='string'?{message:data.message.slice(0,180)}:{})
  };
  console.log('FALCO_LIVE_PROGRESS '+JSON.stringify(safe));
}

function emitLiveEvent(data) {
  const event=normalizeLiveDiagnosticEvent(data);
  if(event){let serialized=JSON.stringify(event);for(const [binding,value] of Object.entries(process.env)){if(/(?:API_KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL)/i.test(binding)&&typeof value==='string'&&value.length>=8)serialized=serialized.split(JSON.stringify(value).slice(1,-1)).join('[REDACTED]');}console.log('FALCO_LIVE_EVENT '+serialized);}
}


async function live(p,suite,cap,{
  scenarioDelayMs=5_000,turnDelayMs=1_000,fallbackDelayMs=1_000,
  adaptiveQuotaHandling=true,maxRetries=3,resume=false,diagnosticOnly=false,counted=false,completes=false
}={},context={}){
  const problem=supported(p);if(problem)return report('BLOCKED',problem);
  const apiKey=process.env[keyNames[p.provider]];if(!apiKey)return report('BLOCKED','Primary provider credential missing from local process environment.');
  const fallback=resolveFallbackQualification(p,process.env);
  if(fallback.enabled&&!fallback.valid)return report('BLOCKED','Fallback configuration is invalid; review the saved fallback chain.');
  if(fallback.missing.length)return report('BLOCKED',`Fallback qualification credentials missing from local process environment: ${fallback.missing.join(', ')}. Remote Cloudflare secrets are never retrieved by the local runner.`);
  let evaluator,evaluatorKey;
  try{evaluator=normalizeEvaluatorConfig(JSON.parse(process.env[EVALUATOR_CONFIG]??'null'),p);if(evaluator.enabled){evaluatorKey=evaluator.credentialSource==='shared'?apiKey:process.env[EVALUATOR_BINDING];if(!evaluatorKey)return report('BLOCKED','Dedicated evaluator credential missing.');}}catch{return report('BLOCKED','Invalid evaluator configuration.');}
  let schedule;
  try{
    schedule=normalizeLiveScheduleOptions({scenarioDelayMs,turnDelayMs,fallbackDelayMs,adaptiveQuotaHandling,maxRetries,maxRequests:cap});
    ({scenarioDelayMs,turnDelayMs,fallbackDelayMs,adaptiveQuotaHandling,maxRetries}=schedule);
  }catch(error){return report('BLOCKED',error.message);}
  const baseWorst=suite.repeats*suite.live.reduce((n,c)=>n+c.steps.length+1,0);
  // A counted rerun proves the fallback only when it can close the gate.
  const skipProbes=diagnosticOnly||(counted&&!completes);
  const fallbackWorst=skipProbes?0:fallbackProbeRequestCount(fallback);
  const worst=baseWorst+fallbackWorst;
  if(!Number.isInteger(cap)||cap<worst||cap>500)return report('BLOCKED',`Explicit provider HTTP attempt cap must be ${worst}–500 (includes ${fallbackWorst} fallback qualification probes; retries and scenario fallbacks consume additional attempts).`);
  const fallbackConfig=!fallback.enabled?null:fallback.entries[0].secretBinding==='FALLBACK_API_KEY'
    ? {enabled:true,provider:fallback.entries[0].provider,model:fallback.entries[0].model,onRateLimit:fallback.entries[0].onRateLimit,credentials:fallback.credentials}
    : {enabled:true,chain:fallback.entries,credentials:fallback.credentials};

  const checkpointFile=liveCheckpointPath(root,p.folder);
  const configHash=liveConfigurationFingerprint(p,{...schedule,evaluator});
  const providerConfigHash=liveProviderConfigurationFingerprint(p);
  const scheduleHash=liveScheduleFingerprint({...schedule,evaluator});
  let checkpoint=null;
  if(resume){
    checkpoint=await readLiveCheckpoint(checkpointFile);
    const validation=validateLiveCheckpoint(checkpoint,{worker:p.name,artifactHash:context.artifactHash,artifactHashAliases:context.checkpointArtifactHashes??[],suiteHash:context.suiteHash,configHash,providerConfigHash,scheduleHash});
    if(!validation.valid)return report('BLOCKED',validation.reason);
    if(checkpoint.retryState&&(!suite.live.some(item=>item.id===checkpoint.retryState.caseId)||checkpoint.retryState.repeat>suite.repeats)){
      return report('BLOCKED','The saved scenario retry state no longer matches a case in the current TESTS.json suite.');
    }
    if(checkpoint.calls>=cap)return report('BLOCKED',`The resumed run already consumed ${checkpoint.calls} provider HTTP attempts; increase the cap above that value before resuming.`);
  }

  const cases=resume?checkpoint.cases.map(item=>normalizeCompletedScenario(item)):[];
  const restoredState=restoreLiveScenarioState(cases);
  const completedKeys=restoredState.completedKeys;
  let activeRetryState=resume?(checkpoint.retryState??null):null;
  const resumedCases=cases.length;
  let calls=resume?checkpoint.calls:0;
  let conversationTurns=resume?(checkpoint.conversationTurns??0):0;
  let workerChatRequests=resume?(checkpoint.workerChatRequests??0):0;
  let pacingWaitMs=0;
  let lastRequestStartedAt=resume&&Number.isFinite(checkpoint.lastRequestStartedAt)?checkpoint.lastRequestStartedAt:0;
  let failure=restoredState.hasFailure,inconclusive=restoredState.hasInconclusive,evaluatorQuotaBlocked=false,haltReason=null,lastProviderFailure=null;
  const fallbackCases=[];
  let totalCases=suite.live.length*suite.repeats;
  const runStartedAt=Date.now();
  const controlFile=process.env.FALCO_QA_CONTROL_FILE;
  const controller=new AbortController();
  let controlWatcher=null,controlWatchBusy=false;
  let scheduler=null,lastSchedulerError=null,activeCaseId=null,attemptNumber=calls,pendingCheckpoint=Promise.resolve();
  let lastScenarioCompletedAt=resume&&(cases.length||activeRetryState)?Date.now():null;
  let lastTurnCompletedAt=null,lastTurnCaseId=null;
  let quotaRetriesUsed=0;
  const ids=new Set(p.examples.examples.map(e=>e.id));

  async function readControl(){
    if(!controlFile)return {paused:false,cancelled:false};
    try{
      const value=JSON.parse(await fs.readFile(controlFile,'utf8'));
      const cancelled=value?.cancelled===true;
      if(cancelled&&!controller.signal.aborted)controller.abort();
      return {paused:value?.paused===true,cancelled};
    }catch(error){if(error.code==='ENOENT')return {paused:false,cancelled:false};return {paused:false,cancelled:false};}
  }
  function schedulerState(){return scheduler?.snapshot?.()??{calls,lastRequestStartedAt,lastRequestStartedByProvider:{},providerCooldowns:{},providerResponses:0,providerFailures:0,fallbackHttpAttempts:0,rateLimitResponses:0};}
  async function saveCheckpoint(phase,currentCase,resumeEligible=true){
    if(diagnosticOnly||counted)return;
    const state=schedulerState();
    await writeLiveCheckpoint(checkpointFile,{
      schemaVersion:2,worker:p.name,artifactHash:context.artifactHash,suiteHash:context.suiteHash,configHash,providerConfigHash,scheduleHash,
      updatedAt:new Date().toISOString(),scenarioDelayMs,turnDelayMs,fallbackDelayMs,adaptiveQuotaHandling,maxRetries,
      calls:state.calls,conversationTurns,workerChatRequests,requestAccounting:state,
      lastRequestStartedAt:state.lastRequestStartedAt??lastRequestStartedAt,
      lastRequestStartedByProvider:state.lastRequestStartedByProvider??{},providerCooldowns:state.providerCooldowns??{},
      cases:cases.map(item=>{const safe=normalizeCompletedScenario(item);if(!safe)throw new Error('Refusing to persist an invalid completed scenario checkpoint record.');return safe;}),
      ...(activeRetryState?{retryState:structuredClone(activeRetryState)}:{}),
      evaluator,
      currentCase:typeof currentCase==='string'?currentCase:null,phase,resumeEligible
    });
  }
  function progress(phase,extra={}){
    const state=schedulerState();
    emitLiveProgress({
      phase,caseId:extra.caseId??activeCaseId,completedCases:cases.length,totalCases,
      calls:state.providerHttpAttempts??state.calls??calls,maxRequests:cap,
      scenarioDelayMs,turnDelayMs,fallbackDelayMs,adaptiveQuotaHandling,
      conversationTurns,workerChatRequests,
      providerHttpAttempts:state.providerHttpAttempts??state.calls??calls,
      providerResponses:state.providerResponses??0,providerFailures:state.providerFailures??0,
      fallbackHttpAttempts:state.fallbackHttpAttempts??0,evaluatorHttpAttempts:state.evaluatorHttpAttempts??0,rateLimitResponses:state.rateLimitResponses??0,
      nextRequestInMs:extra.nextRequestInMs??0,retryAttempt:extra.retryAttempt,maxRetries:extra.maxRetries??maxRetries,
      scenarioAttempt:extra.scenarioAttempt,maxScenarioAttempts:extra.maxScenarioAttempts,nextScenarioAttempt:extra.nextScenarioAttempt,
      provider:extra.provider??p.provider,model:extra.model??p.model,fallback:extra.fallback,tier:extra.tier,
      quotaType:extra.quotaType,message:extra.message,elapsedMs:Date.now()-runStartedAt,
      totalWaitMs:pacingWaitMs,currentWaitMs:extra.currentWaitMs
    });
  }
  async function waitPacing(ms,phase,caseId,message,extra={}){
    if(ms<=0){
      await waitForLiveDelay(0,{signal:controller.signal,readControl,onProgress:event=>progress(event.phase,{...extra,caseId,currentWaitMs:event.currentWaitMs,message:event.message}),phase,caseId,message});
      return;
    }
    const started=Date.now();
    const eventType=phase==='scenario_wait'?'scenario_wait':phase==='scenario_retry_wait'?'scenario_retry_wait':phase==='quota_wait'?'quota_wait':phase==='retry_wait'?'provider_retry_wait':'turn_wait';
    emitLiveEvent({type:`${eventType}_started`,source:'scheduler',caseId,waitMs:ms,scenarioDelayMs,turnDelayMs,fallbackDelayMs,retryAttempt:extra.retryAttempt,maxRetries:extra.maxRetries,
      adaptiveQuotaHandling,message:message??'Qualification pacing wait started.'});
    await waitForLiveDelay(ms,{
      signal:controller.signal,readControl,phase,caseId,message,
      onProgress:event=>progress(event.phase,{...extra,caseId,nextRequestInMs:event.nextRequestInMs,currentWaitMs:event.currentWaitMs,message:event.message})
    });
    const waitedMs=Math.max(0,Date.now()-started);pacingWaitMs+=waitedMs;
    emitLiveEvent({type:`${eventType}_completed`,source:'scheduler',caseId,waitMs:waitedMs,scenarioDelayMs,turnDelayMs,fallbackDelayMs,retryAttempt:extra.retryAttempt,maxRetries:extra.maxRetries,
      adaptiveQuotaHandling,message:message??'Qualification pacing wait completed.'});
    progress(phase,{...extra,caseId,nextRequestInMs:0,currentWaitMs:0,message:'Pacing wait completed.'});
  }

  const providerRequestScheduler={
    request:(...args)=>scheduler.request(...args).catch(error=>{lastSchedulerError=error;throw error;}),
    getProviderCooldown:provider=>scheduler.getProviderCooldown(provider)
  };
  const fallbackAllowsRateLimit=(provider,model)=>{
    const index=fallback.entries.findIndex(entry=>entry.provider===provider&&entry.model===model);
    return index<0?fallback.entries[0]?.onRateLimit===true:fallback.entries[index]?.onRateLimit===true;
  };
  let arm;
  try{
    const runtimeSources=await verifyKnownRuntime(root,p);
    arm=await createLocalArm(root,{...p,library:p.examples,runtimeSources},1,2000,apiKey,{
      exactLibrary:true,fallbackConfig,providerRequestScheduler,fallbackAllowsRateLimit,fallbackDelayMs,adaptiveQuotaHandling,providerTimeouts:LIVE_PROVIDER_TIMEOUTS,
      onDiagnostic:event=>emitLiveEvent({...event,caseId:event.caseId??activeCaseId})
    });
  }catch{return report('BLOCKED','Unable to initialize exact-library local runtime or fallback adapter.');}

  const controllerReadControl=readControl;
  scheduler=createLiveRequestScheduler({
    maxRequests:cap,initialCalls:calls,
    initialProviderResponses:resume?(checkpoint.requestAccounting?.providerResponses??0):0,
    initialProviderFailures:resume?(checkpoint.requestAccounting?.providerFailures??0):0,
    initialFallbackHttpAttempts:resume?(checkpoint.requestAccounting?.fallbackHttpAttempts??0):0,
    initialEvaluatorHttpAttempts:resume?(checkpoint.requestAccounting?.evaluatorHttpAttempts??0):0,
    initialRateLimitResponses:resume?(checkpoint.requestAccounting?.rateLimitResponses??0):0,
    lastRequestStartedAt,
    lastRequestStartedByProvider:resume?checkpoint.lastRequestStartedByProvider:{},
    providerCooldowns:resume?checkpoint.providerCooldowns:{},
    signal:controller.signal,readControl:controllerReadControl,
    onAttemptStarted:event=>{
      calls=event.calls;lastRequestStartedAt=event.startedAt;attemptNumber++;
      emitLiveEvent({type:'provider_attempt_started',source:'scheduler',caseId:event.caseId,provider:event.provider,model:event.model,
        fallback:event.fallback,tier:event.tier,purpose:event.purpose,attempt:attemptNumber,calls:event.calls,maxRequests:cap,
        providerHttpAttempts:event.calls,fallbackHttpAttempts:event.fallbackHttpAttempts});
      progress(event.purpose==='evaluator'?'evaluator':'request',{caseId:event.caseId,provider:event.provider,model:event.model,fallback:event.fallback,tier:event.tier,
        message:event.purpose==='evaluator'?'Independent evaluator is checking response meaning.':'Starting an actual outbound provider HTTP request.'});
    },
    onAttempt:event=>{pendingCheckpoint=pendingCheckpoint.catch(()=>{}).then(()=>saveCheckpoint('request_in_flight',event.caseId,true));},
    onRateLimit:event=>{
      emitLiveEvent({type:'provider_rate_limited',source:'scheduler',caseId:event.caseId,provider:event.provider,model:event.model,
        fallback:event.fallback,tier:event.tier,purpose:event.purpose,quotaType:event.quotaType,retryAfterSeconds:event.retryAfterSeconds,
        calls:event.calls,providerHttpAttempts:event.calls});
      pendingCheckpoint=pendingCheckpoint.catch(()=>{}).then(()=>saveCheckpoint('rate_limited',event.caseId,true));
    }
  });

  async function waitForProviderCooldowns(caseId){
    if(!adaptiveQuotaHandling)return;
    const cooldowns=scheduler.snapshot().providerCooldowns??{};
    const providers=[p.provider,...fallback.entries.map(entry=>entry.provider),...(evaluator.enabled?['gemini']:[])];
    const until=Math.max(0,...providers.map(provider=>Number(cooldowns[provider])||0));
    const remaining=Math.max(0,until-Date.now());
    if(remaining>0){
      await waitPacing(remaining,'quota_wait',caseId,'Respecting the saved provider Retry-After cooldown before starting another Worker chat request.');
    }
  }

  async function scheduledChat(payload,{caseId='unknown',forceProviderFailures=[]}={}){
    await waitForProviderCooldowns(caseId);
    if(lastTurnCaseId===caseId&&lastTurnCompletedAt!==null){
      await waitPacing(turnDelayMs,'turn_wait',caseId,'Waiting between conversational turns in the same scenario.');
    }
    conversationTurns++;
    const turnNumber=conversationTurns;
    emitLiveEvent({type:'conversation_turn_started',source:'scenario',caseId,conversationTurns:turnNumber,message:'Starting a new conversational turn.'});
    let retry=0,result;

    const send=async()=>{
      if(controller.signal.aborted)throw Object.assign(Error('Live AI Qualification cancelled by operator.'),{code:'cancelled',source:'provider'});
      workerChatRequests++;
      emitLiveEvent({type:'worker_chat_request_started',source:'scenario',caseId,conversationTurns:turnNumber,workerChatRequests,
        message:'Sending one isolated Worker chat request; provider HTTP attempts are counted separately.'});
      progress('request',{caseId,message:`Sending conversational turn ${turnNumber} (Worker chat request ${workerChatRequests}).`});
      lastSchedulerError=null;
      try{
        const response=await arm.chat(payload,controller.signal,{forceProviderFailures,caseId,turnNumber});
        await pendingCheckpoint.catch(()=>{});
        calls=scheduler.calls;lastRequestStartedAt=scheduler.lastRequestStartedAt;
        const schedulerFailure=lastSchedulerError;lastSchedulerError=null;
        if(controller.signal.aborted||schedulerFailure?.code==='cancelled')throw Object.assign(Error('Live AI Qualification cancelled by operator.'),{code:'cancelled',source:'provider'});
        if(schedulerFailure?.code==='request_budget_exhausted')throw schedulerFailure;
        return response;
      }catch(error){
        await pendingCheckpoint.catch(()=>{});
        calls=scheduler.calls;lastRequestStartedAt=scheduler.lastRequestStartedAt;
        const schedulerFailure=lastSchedulerError;lastSchedulerError=null;
        if(controller.signal.aborted||schedulerFailure?.code==='cancelled'||error?.code==='cancelled')throw Object.assign(Error('Live AI Qualification cancelled by operator.'),{code:'cancelled',source:'provider'});
        if(schedulerFailure?.code==='request_budget_exhausted')throw schedulerFailure;
        // Keep the original error source and safe provider diagnostics. In
        // particular, provider_invalid_response after a completed generation
        // is a model-quality failure, not an infrastructure outage.
        throw preserveLiveRequestError(error,schedulerFailure);
      }
    };

    for(;;){
      result=await runWithLiveProviderRetries(send,{
      onRetry:(retryInfo,details)=>{
        const responseRetry=retryInfo.retryKind==='model_response';
        const providerAttempts=details.result?.body?.providerDiagnostics?.attempts ?? details.error?.providerDiagnostics?.attempts;
        const lastAttempt=Array.isArray(providerAttempts)?[...providerAttempts].reverse().find(item=>item?.attempted!==false):null;
        emitLiveEvent({type:responseRetry?'provider_response_retry_scheduled':'provider_transport_retry_scheduled',source:'scheduler',caseId,
          provider:lastAttempt?.provider??p.provider,model:lastAttempt?.model??p.model,fallback:lastAttempt?.fallback===true,
          tier:Number.isInteger(lastAttempt?.tier)?lastAttempt.tier:0,
          retryAttempt:retryInfo.retryAttempt,maxRetries:retryInfo.maxRetries,waitMs:retryInfo.waitMs,errorCode:retryInfo.errorCode,
          ...(Array.isArray(providerAttempts)?{attempts:providerAttempts}:{}),
          message:responseRetry
            ?'The Worker exhausted its schema-repair/fallback path with an invalid model response; retrying this side-effect-free qualification chat request once.'
            :`Transient provider failure; retrying the complete chat request (${retryInfo.retryAttempt}/${retryInfo.maxRetries}).`});
      },
      wait:retryInfo=>waitPacing(retryInfo.waitMs,'retry_wait',caseId,
        retryInfo.retryKind==='model_response'
          ?'The model returned an invalid response after repair/fallback; retrying the same qualification request once.'
          :`Temporary provider failure. Safe retry ${retryInfo.retryAttempt}/${retryInfo.maxRetries}.`,
        {retryAttempt:retryInfo.retryAttempt,maxRetries:retryInfo.maxRetries})
    });

    calls=scheduler.calls;lastRequestStartedAt=scheduler.lastRequestStartedAt;
    if(controller.signal.aborted)throw Object.assign(Error('Live AI Qualification cancelled by operator.'),{code:'cancelled',source:'provider'});
    if(result?.httpStatus===200){
      lastTurnCompletedAt=Date.now();lastTurnCaseId=caseId;
      emitLiveEvent({type:'conversation_turn_completed',source:'scenario',caseId,conversationTurns:turnNumber,workerChatRequests,status:'success',
        providerHttpAttempts:calls,message:'Conversational turn completed.'});
      lastProviderFailure=null;
      return result.body;
    }
    const code=typeof result?.body?.error==='string'?result.body.error:'provider_runtime_error';
    if(code==='provider_cancelled')throw Object.assign(Error('Live AI Qualification cancelled by operator.'),{code:'cancelled',source:'provider'});
    const attempts=Array.isArray(result.body?.providerDiagnostics?.attempts)?result.body.providerDiagnostics.attempts:[];
    const lastAttempt=[...attempts].reverse().find(item=>item?.attempted!==false);
    const quotaType=['short_window','daily','monthly','exhausted','unknown'].includes(result.quotaType??result.body?.quotaType??lastAttempt?.quotaType)
      ?(result.quotaType??result.body?.quotaType??lastAttempt?.quotaType):null;
    const rawRetry=result.retryAfterSeconds??result.body?.retryAfterSeconds??lastAttempt?.retryAfterSeconds;
    const retryAfterSeconds=Number.isFinite(Number(rawRetry))&&Number(rawRetry)>0?Math.min(3600,Math.ceil(Number(rawRetry))):null;
    const providerDiagnostics=summarizeProviderDiagnostics(result.body?.providerDiagnostics??result.body?.fallback??null);
    lastProviderFailure={code,quotaType,retryAfterSeconds,upstreamStatus:result.body?.providerStatus??lastAttempt?.upstreamStatus??null,
      ...(providerDiagnostics?{providerDiagnostics}:{})};

    if(code==='provider_rate_limited'&&adaptiveQuotaHandling){
      if(['daily','monthly','exhausted'].includes(quotaType)){
        throw Object.assign(Error(`Provider quota classified as ${quotaType}; automatic retries stopped.`),{code:'provider_quota_exhausted',source:'provider',quotaType,retryAfterSeconds});
      }
      if(retryAfterSeconds!==null&&retry<maxRetries){
        const cooldowns=Object.values(scheduler.snapshot().providerCooldowns??{});
        const cooldownUntil=cooldowns.length?Math.max(...cooldowns):0;
        const waitMs=Math.max(retryAfterSeconds*1000,cooldownUntil-Date.now(),0);
        retry++;
        emitLiveEvent({type:'quota_wait_started',source:'scheduler',caseId,provider:lastAttempt?.provider??p.provider,
          model:lastAttempt?.model??p.model,retryAttempt:retry,maxRetries,quotaType,retryAfterSeconds,waitMs,
          message:'Provider returned a temporary quota response; retrying only after its explicit Retry-After window.'});
        await waitPacing(waitMs,'quota_wait',caseId,`Provider Retry-After: ${retryAfterSeconds}s. Retry ${retry}/${maxRetries}.`);
        // The next quota retry is a new logical chat request; provider retry
        // counters above remain local to each request.
        forceProviderFailures=[];
        continue;
      }
    }
    if(code==='provider_rate_limited'){
      if(['daily','monthly','exhausted'].includes(quotaType))throw Object.assign(Error(`Provider quota classified as ${quotaType}; automatic retries stopped.`),{code:'provider_quota_exhausted',source:'provider',quotaType,retryAfterSeconds});
      throw Object.assign(Error(retryAfterSeconds===null
        ?'Provider rate limit returned without a usable Retry-After value; automatic retry was not guessed.'
        :`Provider rate limit persisted after ${retry} safe retries.`),{code:'provider_rate_limit_retry_exhausted',source:'provider',quotaType,retryAfterSeconds});
    }
    // A completed generation with an unusable reply is this scenario's failure, not an outage:
    // the scenario retry policy handles it and the remaining suite continues.
    const source=classifyFailureSource(result?.httpStatus,result?.body)==='model'?'model':'provider';
    throw Object.assign(Error(source==='model'?`The model returned an unusable reply (${code}).`:`Provider/runtime returned ${code}.`),{code,source,quotaType,retryAfterSeconds,
      ...(source==='model'?{stage:'model_response',providerStatus:lastProviderFailure.upstreamStatus,...(providerDiagnostics?{providerDiagnostics}:{}),
        ...(typeof result.body?.requestId==='string'?{requestId:result.body.requestId}:{})}:{})});
    }
  }

  if(controlFile){
    controlWatcher=setInterval(async()=>{
      if(controlWatchBusy)return;controlWatchBusy=true;
      try{const state=await readControl();if(state.cancelled)controller.abort();}
      finally{controlWatchBusy=false;}
    },250);
    controlWatcher.unref?.();
  }

  async function stopRun(error,currentCase){
    haltReason=error?.code??'provider_runtime_error';
    scheduler.close();
    if(!controller.signal.aborted)controller.abort();
    await scheduler.drain().catch(()=>{});
    await pendingCheckpoint.catch(()=>{});
    const interruption=classifyLiveInterruption(error);
    const {cancelled,resumeEligible,retryable}=interruption;
    await saveCheckpoint('interrupted',currentCase,resumeEligible);
    emitLiveEvent({type:'run_interrupted',source:'qualification',caseId:currentCase,status:cancelled?'cancelled':interruption.status,
      errorCode:haltReason,retryable,resumeEligible,calls:scheduler.calls,providerHttpAttempts:scheduler.calls,completedCases:cases.length,totalCases,
      message:retryable?'Temporary provider failure. Passing scenarios were saved; resume will retry the interrupted scenario.':cancelled?'Operator cancelled the run.':'Run stopped after an infrastructure or qualification failure.'});
    progress(cancelled?'cancelled':'interrupted',{caseId:currentCase,quotaType:error?.quotaType,
      message:retryable?'Provider temporarily unavailable. Progress saved; resume later to retry this scenario.':cancelled?'Run cancelled. No further provider requests will be started.':'Scenario stopped after a provider or infrastructure failure.'});
    return report(interruption.status,error?.message??'Live AI qualification interrupted.',{
      retryable,resumeEligible,currentCase,cases,calls,planned:totalCases,scenarioDelayMs,turnDelayMs,fallbackDelayMs,adaptiveQuotaHandling,maxRetries,
      resumedCases,evaluator,lastProviderFailure,requestAccounting:scheduler.snapshot(),conversationTurns,workerChatRequests
    });
  }

  try{
    emitLiveEvent({type:'run_started',source:'qualification',status:'running',totalCases,calls,maxRequests:cap,
      message:'Starting Live AI Qualification with scenario-level and conversational-turn pacing.'});
    progress('starting',{message:resume?`Resuming ${resumedCases} previously completed scenario outcomes${activeRetryState?`; continuing ${activeRetryState.caseId} at attempt ${activeRetryState.nextAttempt}/${MAX_SCENARIO_ATTEMPTS}`:''}.`:'Starting a new Live AI qualification run.'});
    if(!resume)await saveCheckpoint('starting',null,true);

    // A counted rerun finishes one scenario's streak before the next one and ends it at the first failure.
    const order=counted?suite.live.flatMap(c=>Array.from({length:suite.repeats},(_,index)=>({repeat:index+1,c})))
      :Array.from({length:suite.repeats},(_,index)=>suite.live.map(c=>({repeat:index+1,c}))).flat();
    const endedStreaks=new Set();
    {
      for(const {repeat,c} of order){
        if(endedStreaks.has(c.id))continue;
        const key=`${repeat}:${c.id}`;
        if(completedKeys.has(key)){
          const saved=cases.find(item=>item.id===c.id&&item.repeat===repeat);
          if(saved?.status==='PASS')emitLiveEvent({type:'scenario_passed',source:'scenario',caseId:c.id,repeat,status:'PASS',
            evaluationMethod:saved.evaluationMethod??'deterministic',scenarioAttempt:saved.attemptCount??1,maxScenarioAttempts:MAX_SCENARIO_ATTEMPTS,
            flakyRecovered:saved.flakyRecovered===true,attemptHistory:saved.attemptHistory,completedCases:cases.length,totalCases,
            message:'Restored a verified completed PASS outcome from the checkpoint; scenario was not rerun.'});
          else emitLiveEvent({type:'scenario_failed',source:'scenario',caseId:c.id,repeat,status:saved.status,
            evaluationMethod:saved.evaluationMethod??'deterministic',scenarioAttempt:saved.attemptCount??1,maxScenarioAttempts:MAX_SCENARIO_ATTEMPTS,
            diagnosticCategory:saved.diagnosticCategory,diagnosticStage:saved.diagnosticStage,assertionFailures:saved.assertionFailures,
            attemptHistory:saved.attemptHistory,completedCases:cases.length,totalCases,
            message:`Restored the completed ${saved.status} outcome from the checkpoint; scenario was not rerun.`});
          progress('scenario_completed',{caseId:c.id,message:`Restored the completed ${saved?.status??'unknown'} outcome from the verified checkpoint without rerunning the scenario.`});
          continue;
        }
        activeCaseId=c.id;
        const savedRetry=activeRetryState?.caseId===c.id&&activeRetryState?.repeat===repeat?activeRetryState:null;
        let attemptHistory=savedRetry?structuredClone(savedRetry.attempts):[];
        const firstAttempt=savedRetry?.nextAttempt??1;
        let finalPass=null,finalFailure=null,finalInconclusive=null;
        try{
          if(lastScenarioCompletedAt!==null){
            await waitPacing(scenarioDelayMs,'scenario_wait',c.id,'Cooldown between completed scenarios.');
          }else{
            await waitPacing(0,'scenario_wait',c.id,'Checking pause/cancel controls before the first scenario.');
          }
          for(let scenarioAttempt=firstAttempt;scenarioAttempt<=MAX_SCENARIO_ATTEMPTS;scenarioAttempt++){
            if(scenarioAttempt>firstAttempt){
              await waitPacing(scenarioDelayMs,'scenario_retry_wait',c.id,
                `Cooldown before scenario retry ${scenarioAttempt}/${MAX_SCENARIO_ATTEMPTS}.`,
                {scenarioAttempt:scenarioAttempt-1,maxScenarioAttempts:MAX_SCENARIO_ATTEMPTS,nextScenarioAttempt:scenarioAttempt});
            }
            if(controller.signal.aborted)throw Object.assign(Error('Live AI Qualification cancelled by operator.'),{code:'cancelled',source:'provider'});
            lastTurnCompletedAt=null;lastTurnCaseId=null;
            emitLiveEvent({type:'scenario_started',source:'scenario',caseId:c.id,repeat,status:'running',scenarioAttempt,
              maxScenarioAttempts:MAX_SCENARIO_ATTEMPTS,completedCases:cases.length,totalCases,
              message:`Starting isolated scenario attempt ${scenarioAttempt}/${MAX_SCENARIO_ATTEMPTS}.`});
            progress('scenario_started',{caseId:c.id,scenarioAttempt,maxScenarioAttempts:MAX_SCENARIO_ATTEMPTS,
              message:`Attempt ${scenarioAttempt}/${MAX_SCENARIO_ATTEMPTS}: evaluating with the real provider. Actions are simulated locally.`});
            try{
              const expected=c.steps;let index=0;const parameterMatches=[];
              const check=action=>{
                const step=expected[index];
                if(!step)throw Object.assign(Error('Unexpected action.'),{code:'unexpected_action',stage:'action_validation',assertionFailures:['unexpected_action']});
                if(step.actionId!==action.id)throw Object.assign(Error('Unexpected action ID.'),{code:'action_id_mismatch',stage:'action_validation',assertionFailures:['action_id_mismatch']});
                const match=matchExpectedParams(step,action.params);
                parameterMatches[index]={step:index+1,actionId:step.actionId,mode:match.mode,matched:match.matches,alternatives:match.alternativesCount,
                  ...(match.matchedAlternative?{matchedAlternative:match.matchedAlternative}:{}),...(match.mismatch?{mismatch:match.mismatch}:{})};
                if(!match.matches)throw Object.assign(Error('Unexpected action parameters.'),{code:'action_params_mismatch',stage:'action_validation',assertionFailures:['action_params_mismatch']});
                return step;
              };
              const annotateParameterMatches=trace=>{
                for(const item of trace??[]){
                  const stepNumber=Number.isInteger(item.step)?item.step:null;
                  const nextProposal=item.stage==='after_action_result'&&item.proposedAction;
                  const match=stepNumber?parameterMatches[stepNumber-1]:nextProposal?parameterMatches[index]:null;
                  if(match)item.parameterMatch=match;
                }
              };
              let r;
              try{
                r=await runSimulatedWorkflow({message:c.prompt,actions:p.actions,worker:p.name,maxSteps:Math.max(1,expected.length),confirm:async({action})=>check(action).confirm,
                  simulateResult:async({action})=>{const step=check(action);index++;return step.result;},
                  chat:payload=>scheduledChat(payload,{caseId:c.id})});
              }catch(error){annotateParameterMatches(error?.actionTrace);throw error;}
              annotateParameterMatches(r.actionTrace);
              const assertionResult=evaluateLiveScenarioAssertionsDetailed(c,r,p.actions);
              const assertionFailures=assertionResult.failures;
              const evaluation=await resolveLanguageEvaluation({scenario:c,workflow:r,failures:assertionFailures,config:evaluator,
                secrets:Object.entries(process.env).filter(([k])=>/(?:API_KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL)/i.test(k)).map(([,v])=>v),
                evaluate:async input=>{
                  if(evaluatorQuotaBlocked)throw Error('Evaluator quota unavailable for this run.');
                  // Respect pause, cancellation and explicit quota hints OUTSIDE request timeout.
                  const wait=Math.max(turnDelayMs,adaptiveQuotaHandling?scheduler.getProviderCooldown('gemini')-Date.now():0);
                  await waitPacing(wait,'turn_wait',c.id,'Waiting before independent evaluator request.');
                  const started=Date.now();
                  let result;
                  try{
                    result=await scheduler.request(signal=>requestGeminiEvaluation(input,{model:evaluator.model,apiKey:evaluatorKey,signal,timeoutMs:30_000}),{caseId:c.id,provider:'gemini',model:evaluator.model,purpose:'evaluator',passThroughErrors:true});
                    if(result.httpStatus===429&&(!result.retryAfterSeconds||['daily','monthly','exhausted'].includes(result.quotaType)))evaluatorQuotaBlocked=true;
                    emitLiveEvent({type:'provider_response_received',source:'provider-transport',caseId:c.id,purpose:'evaluator',provider:'gemini',model:evaluator.model,httpStatus:result.httpStatus,status:result.httpStatus===200?'success':'failure',durationMs:result.durationMs});
                    emitLiveEvent({type:'evaluator_completed',source:'evaluator',caseId:c.id,repeat,provider:'gemini',model:evaluator.model,status:result.evaluation?.verdict==='UNCERTAIN'||!result.evaluation?'INCONCLUSIVE':result.evaluation.verdict,inputTokens:result.inputTokens,outputTokens:result.outputTokens,durationMs:result.durationMs});
                  }catch(error){
                    if(controller.signal.aborted||error?.code==='cancelled')throw Object.assign(Error('Evaluation cancelled.'),{code:'cancelled',source:'provider'});
                    if(error?.code!=='request_budget_exhausted')emitLiveEvent({type:'provider_transport_failed',source:'provider-transport',caseId:c.id,purpose:'evaluator',provider:'gemini',model:evaluator.model,status:'failure',errorCode:'evaluator_unavailable',durationMs:Date.now()-started});
                    emitLiveEvent({type:'evaluator_completed',source:'evaluator',caseId:c.id,repeat,provider:'gemini',model:evaluator.model,status:'INCONCLUSIVE',durationMs:Date.now()-started,errorCode:error?.code==='request_budget_exhausted'?'request_budget_exhausted':'evaluator_unavailable'});
                    throw error;
                  }finally{await pendingCheckpoint.catch(()=>{});}
                  return result;
                }});
              if(controller.signal.aborted)throw Object.assign(Error('Evaluation cancelled.'),{code:'cancelled',source:'provider'});
              if(evaluation.status!=='PASS')throw Object.assign(Error(`Scenario assertions ${evaluation.status==='INCONCLUSIVE'?'inconclusive':'failed'}: ${assertionFailures.join(', ')}.`),{code:'scenario_assertion_failed',stage:'response_assertions',assertionFailures,actionTrace:r.actionTrace,evaluation});

              const transition=advanceScenarioAttempt({caseId:c.id,repeat,attempts:attemptHistory,attempt:scenarioAttempt,status:'PASS',evaluationMethod:evaluation.method});
              attemptHistory=transition.attempts;
              if(transition.decision==='retry'){
                activeRetryState=transition.retryState;
                await saveCheckpoint('scenario_retry',c.id,true);
                emitLiveEvent({type:'scenario_retry_scheduled',source:'scenario',caseId:c.id,repeat,status:'running',
                  scenarioAttempt,nextScenarioAttempt:transition.nextAttempt,maxScenarioAttempts:MAX_SCENARIO_ATTEMPTS,
                  retryReason:transition.reason,attemptHistory,
                  message:'The scenario passed after an earlier failure; a third attempt will confirm stability.'});
                progress('scenario_retry_wait',{caseId:c.id,scenarioAttempt,nextScenarioAttempt:transition.nextAttempt,
                  maxScenarioAttempts:MAX_SCENARIO_ATTEMPTS,message:`Attempt ${scenarioAttempt} passed after an earlier failure. Scheduling confirmation attempt ${transition.nextAttempt}/${MAX_SCENARIO_ATTEMPTS}.`});
                continue;
              }
              finalPass={workflow:r,evaluation,assertionFailures,anyOfMatch:assertionResult.anyOfMatch,parameterMatches:assertionResult.parameterMatches,attemptCount:scenarioAttempt,attemptHistory,flakyRecovered:transition.flakyRecovered===true};
              activeRetryState=null;
              break;
            }catch(error){
              if(error?.code==='cancelled'||controller.signal.aborted||['provider','scheduler'].includes(error?.source)||
                 ['provider_rate_limit_retry_exhausted','provider_quota_exhausted','request_budget_exhausted','local_runtime_failure'].includes(error?.code))throw error;
              const outcome=error?.evaluation?.status==='INCONCLUSIVE'?'INCONCLUSIVE':'FAIL';
              const diagnostic=safeScenarioFailure(error,error?.stage??'workflow');
              if(outcome==='INCONCLUSIVE')diagnostic.category='evaluation';
              const assertionFailures=Array.isArray(error?.assertionFailures)?error.assertionFailures:[];
              const attemptRecord={attempt:scenarioAttempt,status:outcome,evaluationMethod:error?.evaluation?.method??'deterministic',
                diagnosticCategory:diagnostic.category,diagnosticStage:diagnostic.stage,
                errorCode:typeof error?.code==='string'?error.code:'scenario_assertion_failed',assertionFailures};
              if(outcome==='INCONCLUSIVE'){
                const transition=advanceScenarioAttempt({caseId:c.id,repeat,attempts:attemptHistory,attempt:scenarioAttempt,status:'INCONCLUSIVE',
                  evaluationMethod:attemptRecord.evaluationMethod,diagnosticCategory:diagnostic.category,diagnosticStage:diagnostic.stage,
                  errorCode:attemptRecord.errorCode,assertionFailures});
                finalInconclusive={error,diagnostic,assertionFailures,actionTrace:Array.isArray(error?.actionTrace)?error.actionTrace:[],
                  attemptCount:scenarioAttempt,attemptHistory:transition.attempts};
                activeRetryState=null;
                break;
              }
              const transition=advanceScenarioAttempt({caseId:c.id,repeat,attempts:attemptHistory,attempt:scenarioAttempt,status:'FAIL',
                evaluationMethod:attemptRecord.evaluationMethod,diagnosticCategory:diagnostic.category,diagnosticStage:diagnostic.stage,
                errorCode:attemptRecord.errorCode,assertionFailures});
              attemptHistory=transition.attempts;
              if(transition.decision==='retry'&&!counted){
                activeRetryState=transition.retryState;
                await saveCheckpoint('scenario_retry',c.id,true);
                emitLiveEvent({type:'scenario_retry_scheduled',source:'scenario',caseId:c.id,repeat,status:'running',
                  scenarioAttempt,nextScenarioAttempt:transition.nextAttempt,maxScenarioAttempts:MAX_SCENARIO_ATTEMPTS,
                  retryReason:transition.reason,attemptHistory,
                  diagnosticCategory:diagnostic.category,diagnosticStage:diagnostic.stage,
                  requestId:error?.requestId,upstreamStatus:error?.providerStatus,fallbackAttempted:error?.providerDiagnostics?.fallbackAttempted,
                  fallbackUsed:error?.providerDiagnostics?.fallbackUsed,fallbackReason:error?.providerDiagnostics?.fallbackReason,
                  attempts:error?.providerDiagnostics?.attempts,
                  message:scenarioAttempt===1?'The first attempt failed. Retrying the scenario once.':'The second attempt passed after an initial failure; scheduling a third confirmation attempt.'});
                progress('scenario_retry_wait',{caseId:c.id,scenarioAttempt,nextScenarioAttempt:transition.nextAttempt,
                  maxScenarioAttempts:MAX_SCENARIO_ATTEMPTS,message:`Attempt ${scenarioAttempt} failed. Scheduling retry ${transition.nextAttempt}/${MAX_SCENARIO_ATTEMPTS}.`});
                continue;
              }
              finalFailure={error,diagnostic,assertionFailures,actionTrace:Array.isArray(error?.actionTrace)?error.actionTrace:[],
                attemptCount:scenarioAttempt,attemptHistory:transition.attempts};
              activeRetryState=null;
              break;
            }
          }

          if(finalPass){
            const record={id:c.id,repeat,status:'PASS',stepCount:finalPass.workflow.steps.length,evaluationMethod:finalPass.evaluation.method,
              attemptCount:finalPass.attemptCount,flakyRecovered:finalPass.flakyRecovered,attemptHistory:finalPass.attemptHistory};
            cases.push(record);completedKeys.add(key);lastScenarioCompletedAt=Date.now();lastTurnCompletedAt=null;lastTurnCaseId=null;
            await saveCheckpoint('scenario_completed',null,true);
            emitLiveEvent({type:'scenario_passed',source:'scenario',caseId:c.id,repeat,status:'PASS',completedCases:cases.length,totalCases,
              scenarioAttempt:finalPass.attemptCount,maxScenarioAttempts:MAX_SCENARIO_ATTEMPTS,flakyRecovered:finalPass.flakyRecovered,
              attemptHistory:finalPass.attemptHistory,actionTrace:finalPass.workflow.actionTrace,evaluationMethod:finalPass.evaluation.method,
              assertionFailures:finalPass.assertionFailures,evaluatorChecks:finalPass.evaluation.checks,anyOfMatch:finalPass.anyOfMatch,
              message:finalPass.flakyRecovered?'Passed after retry and third-attempt confirmation.':'Scenario passed.'});
            progress('scenario_completed',{caseId:c.id,scenarioAttempt:finalPass.attemptCount,maxScenarioAttempts:MAX_SCENARIO_ATTEMPTS,
              message:finalPass.flakyRecovered?'Scenario passed after flaky-result confirmation.':'Scenario passed.'});
          }else if(finalFailure||finalInconclusive){
            const outcome=finalFailure?'FAIL':'INCONCLUSIVE';
            if(finalFailure)failure=true;else inconclusive=true;
            const result=finalFailure??finalInconclusive;
            cases.push({id:c.id,repeat,status:outcome,evaluationMethod:result.error?.evaluation?.method??'deterministic',
              diagnosticCategory:result.diagnostic.category,diagnosticStage:result.diagnostic.stage,assertionFailures:result.assertionFailures,
              attemptCount:result.attemptCount,attemptHistory:result.attemptHistory});
            completedKeys.add(key);
            if(counted){endedStreaks.add(c.id);totalCases-=suite.repeats-repeat;}
            lastScenarioCompletedAt=Date.now();lastTurnCompletedAt=null;lastTurnCaseId=null;
            emitLiveEvent({type:'scenario_failed',source:'scenario',caseId:c.id,repeat,status:outcome,completedCases:cases.length,totalCases,
              scenarioAttempt:result.attemptCount,maxScenarioAttempts:MAX_SCENARIO_ATTEMPTS,attemptHistory:result.attemptHistory,
              evaluationMethod:result.error?.evaluation?.method??'deterministic',evaluatorChecks:result.error?.evaluation?.checks,
              evaluationReason:result.error?.evaluation?.reason,errorCode:typeof result.error?.code==='string'?result.error.code:'scenario_assertion_failed',
              diagnosticCategory:result.diagnostic.category,diagnosticStage:result.diagnostic.stage,diagnosticMessage:result.diagnostic.error,
              assertionFailures:result.assertionFailures,actionTrace:result.actionTrace,
              requestId:result.error?.requestId,upstreamStatus:result.error?.providerStatus,
              fallbackAttempted:result.error?.providerDiagnostics?.fallbackAttempted,
              fallbackUsed:result.error?.providerDiagnostics?.fallbackUsed,
              fallbackReason:result.error?.providerDiagnostics?.fallbackReason,
              attempts:result.error?.providerDiagnostics?.attempts,
              message:`Scenario ${outcome.toLowerCase()} after ${result.attemptCount} attempt(s) · ${result.diagnostic.category} · ${result.assertionFailures.join(', ')||result.diagnostic.stage}`});
            activeRetryState=null;
            // The scenario outcome is terminal, but the remaining suite is still resumable.
            // Preserve FAIL/INCONCLUSIVE exactly and continue to block the final gate.
            await saveCheckpoint('scenario_completed_with_failures',null,true);
            progress('scenario_completed',{caseId:c.id,scenarioAttempt:result.attemptCount,maxScenarioAttempts:MAX_SCENARIO_ATTEMPTS,
              message:`Scenario ${outcome.toLowerCase()} after ${result.attemptCount} attempt(s) · ${result.diagnostic.category} · ${result.assertionFailures.join(', ')||result.diagnostic.stage}`});
          }else{
            throw Object.assign(Error('Scenario retry policy ended without a terminal result.'),{code:'scenario_retry_state_invalid'});
          }
          activeCaseId=null;
        }catch(error){
          if(error?.code==='cancelled'||controller.signal.aborted||['provider','scheduler'].includes(error?.source)||
             ['provider_rate_limit_retry_exhausted','provider_quota_exhausted','request_budget_exhausted','local_runtime_failure'].includes(error?.code)){
            emitLiveEvent({type:'scenario_interrupted',source:'scenario',caseId:c.id,repeat,status:error?.code==='cancelled'?'cancelled':'ERROR',errorCode:error?.code,
              ...(activeRetryState?{attemptHistory:activeRetryState.attempts}:{}),scenarioAttempt:activeRetryState?.nextAttempt??firstAttempt,maxScenarioAttempts:MAX_SCENARIO_ATTEMPTS,
              requestId:error?.requestId,upstreamStatus:error?.providerStatus,fallbackAttempted:error?.providerDiagnostics?.fallbackAttempted,
              fallbackUsed:error?.providerDiagnostics?.fallbackUsed,fallbackReason:error?.providerDiagnostics?.fallbackReason,
              attempts:error?.providerDiagnostics?.attempts,actionTrace:error?.actionTrace});
            const result=await stopRun(error,c.id);
            return result;
          }
          throw error;
        }
      }
    }

    if(failure||inconclusive){
      haltReason='scenario_assertion_failed';
      await saveCheckpoint('failed',null,false);
      progress('completed_with_failures',{message:'All selected scenarios executed; one or more failed assertions.'});
      emitLiveEvent({type:'run_completed_with_failures',source:'qualification',status:failure?'FAIL':'INCONCLUSIVE',errorCode:'scenario_assertion_failed',calls,providerHttpAttempts:calls,completedCases:cases.length,totalCases});
      return report(failure?'FAIL':'ERROR',failure?'One or more mandatory scenarios failed their assertions.':'One or more scenarios are inconclusive; qualification remains blocked.',{
        cases,calls,planned:totalCases,scenarioDelayMs,turnDelayMs,fallbackDelayMs,adaptiveQuotaHandling,maxRetries,
        resumedCases,evaluator,requestAccounting:scheduler.snapshot(),conversationTurns,workerChatRequests
      });
    }

    if(fallback.enabled&&!skipProbes){
      const message='For this qualification check, reply briefly that the service is available. Do not propose or execute any actions.';
      for(let index=0;index<fallback.entries.length;index++){
        const target=fallback.entries[index];
        const caseId=`fallback-tier-${index+1}`;
        await waitPacing(0,'turn_wait',caseId,'Checking pause/cancel controls before a fallback qualification probe.');
        emitLiveEvent({type:'fallback_probe_started',source:'qualification',provider:target.provider,model:target.model,fallback:true,tier:index+1,caseId});
        const forced=[{provider:p.provider,model:p.model,status:503},...fallback.entries.slice(0,index).map(entry=>({provider:entry.provider,model:entry.model,status:503}))];
        let result;
        try{result=await scheduledChat({message,history:[],actionProtocol:3},{caseId,forceProviderFailures:forced});}
        catch(error){return await stopRun(error?.source==='model'?Object.assign(error,{source:'provider'}):error,caseId);}
        const checked=assertFallbackProbeResult({httpStatus:200,body:result,telemetry:null},{primaryProvider:p.provider,primaryModel:p.model,target,preceding:fallback.entries.slice(0,index)});
        fallbackCases.push({id:caseId,status:checked.pass?'PASS':'FAIL',provider:target.provider,model:target.model,...(checked.pass?{attemptCount:checked.attemptCount,finalProvider:checked.finalProvider}:{reason:checked.reason})});
        emitLiveEvent({type:'fallback_probe_completed',source:'qualification',provider:target.provider,model:target.model,fallback:true,tier:index+1,
          caseId,status:checked.pass?'PASS':'FAIL'});
        progress('fallback',{caseId,provider:target.provider,model:target.model,fallback:true,tier:index+1,message:checked.pass?'Fallback tier passed.':'Fallback tier failed.'});
        if(!checked.pass){await saveCheckpoint('fallback_failed',caseId,false);return report('FAIL','Fallback tier qualification failed.',{
          cases,calls,planned:totalCases,fallback:{status:'FAIL',cases:fallbackCases},scenarioDelayMs,turnDelayMs,fallbackDelayMs,adaptiveQuotaHandling,maxRetries,
          resumedCases,evaluator,requestAccounting:scheduler.snapshot(),conversationTurns,workerChatRequests
        });}
      }
      const rateLimitTarget=fallback.entries.find(entry=>entry.onRateLimit===true);
      if(rateLimitTarget){
        const caseId='fallback-rate-limit';
        await waitPacing(0,'turn_wait',caseId,'Checking pause/cancel controls before the rate-limit fallback probe.');
        let result;
        try{result=await scheduledChat({message,history:[],actionProtocol:3},{caseId,forceProviderFailures:[{provider:p.provider,model:p.model,status:429}]});}
        catch(error){return await stopRun(error?.source==='model'?Object.assign(error,{source:'provider'}):error,caseId);}
        const checked=assertRateLimitFallbackResult({httpStatus:200,body:result,telemetry:null},{primaryProvider:p.provider,primaryModel:p.model,target:rateLimitTarget});
        fallbackCases.push({id:caseId,status:checked.pass?'PASS':'FAIL',provider:rateLimitTarget.provider,model:rateLimitTarget.model,...(checked.pass?{attemptCount:checked.attemptCount}:{reason:checked.reason})});
        if(!checked.pass){await saveCheckpoint('fallback_failed',caseId,false);return report('FAIL','Opt-in rate-limit fallback qualification failed.',{
          cases,calls,planned:totalCases,fallback:{status:'FAIL',cases:fallbackCases},scenarioDelayMs,turnDelayMs,fallbackDelayMs,adaptiveQuotaHandling,maxRetries,
          resumedCases,evaluator,requestAccounting:scheduler.snapshot(),conversationTurns,workerChatRequests
        });}
      }
    }
    if(!skipProbes)await fs.rm(checkpointFile,{force:true});
    progress('completed',{message:diagnosticOnly?'Selected diagnostic scenarios passed; production gate unchanged.':counted?`Every selected scenario passed ${suite.repeats} times in a row.`:'All Live AI scenarios and fallback probes passed.'});
    emitLiveEvent({type:'run_completed',source:'qualification',status:'PASS',calls,providerHttpAttempts:calls,completedCases:cases.length,totalCases});
    return report('PASS',diagnosticOnly?'Selected diagnostic repetitions passed; full qualification and fallback probes were not run.':counted?`Every selected scenario passed ${suite.repeats} times in a row.`:'All configured repetitions passed; tool results simulated. Fallback paths were independently qualified when enabled.',{
      cases,calls,planned:totalCases,provider:p.provider,model:p.model,scenarioDelayMs,turnDelayMs,fallbackDelayMs,adaptiveQuotaHandling,maxRetries,
      resumedCases,evaluator,requestAccounting:scheduler.snapshot(),conversationTurns,workerChatRequests,
      ...(fallback.enabled&&!skipProbes?{fallback:{status:'PASS',adapterVersion:1,cases:fallbackCases}}:{})
    });
  }finally{
    if(controlWatcher)clearInterval(controlWatcher);
    scheduler.close();
    if(!controller.signal.aborted)controller.abort();
    await scheduler.drain().catch(()=>{});
    try{await arm.close();}catch{}
  }
}

try{
 const [cmd,folder,arg,extra,scenarioDelayArg,turnDelayArg,fallbackDelayArg,adaptiveArg,retriesArg,resumeArg,selectionArg]=process.argv.slice(2);if(!cmd||!folder)throw Error('Usage: qualification-cli.mjs status|import|technical|live|manual|approve|revoke <folder> [suite.json|result.json|exact Worker name] [provider HTTP attempt cap|operator] [scenario-delay-ms] [turn-delay-ms] [fallback-delay-ms] [adaptive-quota true|false] [max-rate-limit-retries] [fresh|resume]');
 const p=await readProject(root,folder);let result;
 if(cmd==='status')result=await qualificationStatus(p);
 else if(cmd==='import')result=await importQualification(p,JSON.parse(await fs.readFile(arg,'utf8')));
 else if(cmd==='technical')result=await runQualificationGate(p,'technical',()=>technical(p));
 else if(cmd==='live'){
  if(arg!==p.name)throw Error('Explicitly authorize real model calls by typing the exact Worker name.');
  const scenarioDelayMs=scenarioDelayArg===undefined?5_000:Number(scenarioDelayArg);
  const turnDelayMs=turnDelayArg===undefined?1_000:Number(turnDelayArg);
  const fallbackDelayMs=fallbackDelayArg===undefined?1_000:Number(fallbackDelayArg);
  const adaptiveQuotaHandling=adaptiveArg===undefined?true:adaptiveArg==='true'?true:adaptiveArg==='false'?false:null;
  const maxRetries=retriesArg===undefined?3:Number(retriesArg);
  const resume=resumeArg==='resume';
  if(resumeArg!==undefined&&!['resume','fresh'].includes(resumeArg))throw Error('Live qualification resume mode must be fresh or resume.');
  const options={scenarioDelayMs,turnDelayMs,fallbackDelayMs,adaptiveQuotaHandling,maxRetries,resume};
  if(selectionArg!==undefined){
    if(resume)throw Error('Selected-scenario runs cannot resume a full qualification.');
    const selection=normalizeDiagnosticSelection(JSON.parse(selectionArg));
    if(selection.counted)result=await runCountedRerun(p,selection.ids,(suite,{completes,...identity})=>live(p,suite,Number(extra),{...options,counted:true,completes},identity));
    else result=await withProjectLock(p.output,async()=>{const locked=await readProject(root,folder);return runDiagnosticOnly({selection,readStatus:async()=>qualificationStatus(await readProject(root,folder)),run:(suite,identity)=>live(locked,suite,Number(extra),{...options,diagnosticOnly:true},identity)});});
  }else result=await runQualificationGate(p,'live',(suite,identity)=>live(p,suite,Number(extra),options,identity));
}
 else if(cmd==='manual')result=await recordManual(p,JSON.parse(await fs.readFile(arg,'utf8')));
 else if(cmd==='approve'||cmd==='revoke')result=await approveQualification(p,{confirmation:arg,operator:extra,revoke:cmd==='revoke'});
 else throw Error('Unknown qualification command.');
 // Reports contain operator-provided evidence and tests; don't dump them to terminals by default.
 console.log(JSON.stringify({status:result.status,productionReady:result.productionReady,artifactHash:result.artifactHash,missing:result.missing,technical:result.technical,live:result.live,...(result.rerun?{rerun:result.rerun}:{})},null,2));
 if(['technical','live'].includes(cmd)&&(result.rerun??result[cmd])?.status!=='PASS')process.exitCode=1;
}catch(e){console.error('Qualification: '+String(e.message).slice(0,240));process.exitCode=1;}
