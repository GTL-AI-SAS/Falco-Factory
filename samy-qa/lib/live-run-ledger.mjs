// A bounded recent activity view is never the source of qualification outcomes.
export const LIVE_VIEW_LIMIT=250;
export const LIVE_JOURNAL_LIMIT=20000;
export function initializeLiveLedger(run){
  run.liveEvents=[];run.liveJournal=[];run.liveEventsDropped=0;run.liveJournalOmitted=0;run.liveScenarioLedger=[];
  run.liveSummary={providerAttempts:0,providerResponses:0,providerFailures:0,fallbackHttpAttempts:0,workerChatRequests:0,conversationTurns:0,rateLimitResponses:0,scenariosPassed:0,scenariosFailed:0,scenariosInconclusive:0,scenariosRecovered:0,deterministicPasses:0,aiAssistedPasses:0,evaluatorRequests:0,evaluatorInputTokens:0,evaluatorOutputTokens:0,inputTokens:0,outputTokens:0,lastEventAt:null};
}
export function recordLiveEvent(run,event){
  const s=run.liveSummary;
  if(run.liveJournal.length<LIVE_JOURNAL_LIMIT)run.liveJournal.push(event);else run.liveJournalOmitted++;
  run.liveEvents.push(event);if(run.liveEvents.length>LIVE_VIEW_LIMIT){run.liveEvents.shift();run.liveEventsDropped++;}
  switch(event.type){
    case 'provider_attempt_started':s.providerAttempts++;if(event.purpose==='evaluator')s.evaluatorRequests++;if(event.fallback)s.fallbackHttpAttempts++;break;
    case 'provider_response_received':s.providerResponses++;if(event.status==='failure')s.providerFailures++;break;
    case 'provider_transport_failed':s.providerFailures++;break;
    case 'worker_chat_request_started':s.workerChatRequests++;break;
    case 'conversation_turn_started':s.conversationTurns++;break;
    case 'provider_rate_limited':s.rateLimitResponses++;break;
    case 'evaluator_completed':s.evaluatorInputTokens+=event.inputTokens||0;s.evaluatorOutputTokens+=event.outputTokens||0;break;
    case 'provider_chat_telemetry':s.inputTokens+=event.inputTokens||0;s.outputTokens+=event.outputTokens||0;break;
  }
  if(event.caseId&&['scenario_started','scenario_passed','scenario_failed','scenario_interrupted'].includes(event.type)){
    const index=run.liveScenarioLedger.findIndex(x=>x.caseId===event.caseId&&(x.repeat||1)===(event.repeat||1));
    if(index<0)run.liveScenarioLedger.push(event);else run.liveScenarioLedger[index]=event;
    s.scenariosPassed=run.liveScenarioLedger.filter(x=>x.type==='scenario_passed').length;
    s.scenariosFailed=run.liveScenarioLedger.filter(x=>x.type==='scenario_failed'&&x.status!=='INCONCLUSIVE').length;
    s.scenariosInconclusive=run.liveScenarioLedger.filter(x=>x.status==='INCONCLUSIVE').length;
    s.scenariosRecovered=run.liveScenarioLedger.filter(x=>x.type==='scenario_passed'&&x.flakyRecovered===true).length;
    s.aiAssistedPasses=run.liveScenarioLedger.filter(x=>x.type==='scenario_passed'&&x.evaluationMethod==='ai').length;
    s.deterministicPasses=s.scenariosPassed-s.aiAssistedPasses;
  }
  if(['run_completed','run_interrupted','run_completed_with_failures'].includes(event.type))run.liveTerminal=event;
  s.lastEventAt=event.at;
}
// Scheduler totals are cumulative, including a resumed prefix. Token totals are
// observed in this execution only; no estimates or invented missing history.
export function liveRunSummary(run){
  const s={...run.liveSummary};const p=run.progress;
  if(p)for(const [target,key] of Object.entries({providerAttempts:'providerHttpAttempts',evaluatorRequests:'evaluatorHttpAttempts',providerResponses:'providerResponses',providerFailures:'providerFailures',fallbackHttpAttempts:'fallbackHttpAttempts',workerChatRequests:'workerChatRequests',conversationTurns:'conversationTurns',rateLimitResponses:'rateLimitResponses'})){
    if(Number.isSafeInteger(p[key]))s[target]=Math.max(s[target]||0,p[key]);
  }
  return s;
}
