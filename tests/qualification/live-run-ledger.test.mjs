import test from 'node:test';
import assert from 'node:assert/strict';
import {initializeLiveLedger,recordLiveEvent,liveRunSummary,LIVE_VIEW_LIMIT,LIVE_JOURNAL_LIMIT} from '../../falco-qa/lib/live-run-ledger.mjs';
import {normalizeLiveDiagnosticEvent} from '../../falco-qa/lib/live-diagnostics.mjs';
const event=(type,extra={})=>normalizeLiveDiagnosticEvent({type,source:'scenario',...extra});
test('602 diagnostic events retain all 32 outcomes, totals and first event after 250-entry view rollover',()=>{
  const run={};initializeLiveLedger(run);
  recordLiveEvent(run,event('run_started'));
  for(let i=1;i<=32;i++){
    const caseId=`CASE-${i}`;
    recordLiveEvent(run,event('scenario_started',{caseId,repeat:1}));
    for(let j=0;j<2;j++){
      recordLiveEvent(run,event('conversation_turn_started',{caseId}));
      recordLiveEvent(run,event('worker_chat_request_started',{caseId}));
      recordLiveEvent(run,event('provider_attempt_started',{caseId}));
      recordLiveEvent(run,event('provider_response_received',{caseId,status:'success',httpStatus:200}));
      recordLiveEvent(run,event('provider_chat_telemetry',{caseId,inputTokens:100,outputTokens:20}));
      recordLiveEvent(run,event('conversation_turn_completed',{caseId}));
    }
    recordLiveEvent(run,event(i===1||i===22?'scenario_failed':'scenario_passed',{caseId,repeat:1,status:i===1||i===22?'FAIL':'PASS',actionTrace:[{request:1,stage:'initial_user_message',finalReply:true,replyPreview:'Safe reply.'}]}));
  }
  while(run.liveJournal.length<601)recordLiveEvent(run,event('scenario_wait_started',{waitMs:60000}));
  recordLiveEvent(run,event('run_completed_with_failures',{status:'FAIL',completedCases:32,totalCases:32}));
  assert.equal(run.liveJournal.length,602);assert.equal(run.liveJournalOmitted,0);assert.equal(run.liveEvents.length,250);assert.equal(run.liveEventsDropped,352);
  assert.equal(run.liveJournal[0].type,'run_started');assert.equal(run.liveScenarioLedger.length,32);assert.equal(run.liveScenarioLedger[0].type,'scenario_failed');assert.equal(run.liveScenarioLedger[0].actionTrace[0].replyPreview,'Safe reply.');
  assert.equal(run.liveSummary.scenariosPassed,30);assert.equal(run.liveSummary.scenariosFailed,2);assert.equal(run.liveSummary.providerAttempts,64);assert.equal(run.liveSummary.inputTokens,6400);assert.equal(run.liveSummary.outputTokens,1280);assert.equal(run.liveTerminal.type,'run_completed_with_failures');
  assert.ok(!run.liveEvents.some(e=>e.caseId==='CASE-1'));
  const roundTrip=JSON.parse(JSON.stringify(run));assert.deepEqual(roundTrip.liveScenarioLedger,run.liveScenarioLedger);
});
test('repetitions have independent stable outcomes, interrupted case is not queued or counted failed',()=>{
  const run={};initializeLiveLedger(run);
  for(const [repeat,type] of [[1,'scenario_passed'],[2,'scenario_failed'],[3,'scenario_interrupted']]){
    recordLiveEvent(run,event('scenario_started',{caseId:'CASE-1',repeat}));recordLiveEvent(run,event(type,{caseId:'CASE-1',repeat}));
  }
  assert.equal(run.liveScenarioLedger.length,3);assert.equal(run.liveSummary.scenariosPassed,1);assert.equal(run.liveSummary.scenariosFailed,1);assert.equal(run.liveScenarioLedger[2].type,'scenario_interrupted');
});
test('resumed scheduler counts are cumulative while observed token totals are not invented',()=>{
  const run={};initializeLiveLedger(run);recordLiveEvent(run,event('provider_attempt_started'));recordLiveEvent(run,event('provider_chat_telemetry',{inputTokens:123}));run.progress={providerHttpAttempts:31,providerResponses:30,workerChatRequests:29,conversationTurns:28};
  const summary=liveRunSummary(run);assert.equal(summary.providerAttempts,31);assert.equal(summary.providerResponses,30);assert.equal(summary.workerChatRequests,29);assert.equal(summary.inputTokens,123);assert.equal(run.liveSummary.providerAttempts,1);
});
test('journal capacity does not evict scenario outcomes or stop cumulative counters',()=>{
  const run={};initializeLiveLedger(run);const item=event('provider_attempt_started');
  for(let i=0;i<LIVE_JOURNAL_LIMIT+1;i++)recordLiveEvent(run,item);
  recordLiveEvent(run,event('scenario_passed',{caseId:'CASE-1',repeat:1,status:'PASS'}));
  assert.equal(run.liveJournal.length,LIVE_JOURNAL_LIMIT);assert.equal(run.liveJournalOmitted,2);assert.equal(run.liveEvents.length,LIVE_VIEW_LIMIT);assert.equal(run.liveSummary.providerAttempts,LIVE_JOURNAL_LIMIT+1);assert.equal(run.liveSummary.scenariosPassed,1);
});


test('resumed terminal FAIL and INCONCLUSIVE outcomes remain visible and continue to block the gate',()=>{
  const run={};initializeLiveLedger(run);
  recordLiveEvent(run,event('scenario_failed',{caseId:'UC-FAILED',repeat:1,status:'FAIL',scenarioAttempt:2,maxScenarioAttempts:3,
    diagnosticCategory:'reasoning',diagnosticStage:'workflow',attemptHistory:[{attempt:1,status:'FAIL'},{attempt:2,status:'FAIL'}],
    message:'Restored the completed FAIL outcome from the checkpoint; scenario was not rerun.'}));
  recordLiveEvent(run,event('scenario_failed',{caseId:'UC-UNCERTAIN',repeat:1,status:'INCONCLUSIVE',scenarioAttempt:1,maxScenarioAttempts:3,
    diagnosticCategory:'evaluation',diagnosticStage:'response_assertions',attemptHistory:[{attempt:1,status:'INCONCLUSIVE'}],
    message:'Restored the completed INCONCLUSIVE outcome from the checkpoint; scenario was not rerun.'}));
  assert.equal(run.liveScenarioLedger.length,2);
  assert.equal(run.liveSummary.scenariosFailed,1);
  assert.equal(run.liveSummary.scenariosInconclusive,1);
  assert.equal(run.liveScenarioLedger[0].status,'FAIL');
  assert.equal(run.liveScenarioLedger[1].status,'INCONCLUSIVE');
});

test('recovered flaky scenarios count as passed and are visible separately from clean first-pass results',()=>{
  const run={};initializeLiveLedger(run);
  recordLiveEvent(run,event('scenario_started',{caseId:'UC-FLAKY',repeat:1,status:'running'}));
  recordLiveEvent(run,event('scenario_retry_scheduled',{caseId:'UC-FLAKY',repeat:1,status:'running',scenarioAttempt:1,nextScenarioAttempt:2,maxScenarioAttempts:3}));
  recordLiveEvent(run,event('scenario_passed',{caseId:'UC-FLAKY',repeat:1,status:'PASS',scenarioAttempt:3,maxScenarioAttempts:3,flakyRecovered:true,attemptHistory:[
    {attempt:1,status:'FAIL'},{attempt:2,status:'PASS'},{attempt:3,status:'PASS'}
  ]}));
  assert.equal(run.liveScenarioLedger.length,1);
  assert.equal(run.liveSummary.scenariosPassed,1);
  assert.equal(run.liveSummary.scenariosFailed,0);
  assert.equal(run.liveSummary.scenariosRecovered,1);
  assert.equal(run.liveScenarioLedger[0].flakyRecovered,true);
});
