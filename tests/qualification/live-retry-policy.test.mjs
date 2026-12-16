import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceScenarioAttempt,isValidScenarioRetryState,MAX_SCENARIO_ATTEMPTS} from '../../falco-qa/lib/live-retry-policy.mjs';

const step=(attempts,attempt,status,extra={})=>advanceScenarioAttempt({caseId:'UC-EXAMPLE',repeat:1,attempts,attempt,status,...extra});

test('a clean first-attempt pass is accepted without additional provider calls',()=>{
  const result=step([],1,'PASS',{evaluationMethod:'deterministic'});
  assert.equal(result.decision,'passed');
  assert.equal(result.flakyRecovered,false);
  assert.equal(result.attempts.length,1);
  assert.equal(MAX_SCENARIO_ATTEMPTS,3);
});

test('a first failure followed by a second failure is terminal',()=>{
  const first=step([],1,'FAIL',{diagnosticCategory:'reasoning',diagnosticStage:'workflow',assertionFailures:['unexpected_action']});
  assert.equal(first.decision,'retry');
  assert.equal(first.nextAttempt,2);
  assert.equal(isValidScenarioRetryState(first.retryState),true);
  const second=step(first.attempts,2,'FAIL',{diagnosticCategory:'reasoning',diagnosticStage:'workflow'});
  assert.equal(second.decision,'failed');
  assert.equal(second.attempts.length,2);
});

test('a first failure and second pass require a third confirmation attempt',()=>{
  const first=step([],1,'FAIL',{diagnosticCategory:'reasoning'});
  const second=step(first.attempts,2,'PASS',{evaluationMethod:'ai'});
  assert.equal(second.decision,'retry');
  assert.equal(second.nextAttempt,3);
  assert.deepEqual(second.retryState.attempts.map(x=>x.status),['FAIL','PASS']);
  assert.equal(isValidScenarioRetryState(second.retryState),true);
  const third=step(second.attempts,3,'PASS',{evaluationMethod:'deterministic'});
  assert.equal(third.decision,'passed');
  assert.equal(third.flakyRecovered,true);
  assert.deepEqual(third.attempts.map(x=>x.status),['FAIL','PASS','PASS']);
});

test('a third-attempt failure remains a final failure',()=>{
  const first=step([],1,'FAIL');
  const second=step(first.attempts,2,'PASS');
  const third=step(second.attempts,3,'FAIL',{diagnosticCategory:'response_quality'});
  assert.equal(third.decision,'failed');
  assert.equal(third.flakyRecovered,false);
  assert.deepEqual(third.attempts.map(x=>x.status),['FAIL','PASS','FAIL']);
});

test('inconclusive evaluation is not silently retried or converted into a pass',()=>{
  const result=step([],1,'INCONCLUSIVE');
  assert.equal(result.decision,'inconclusive');
  assert.equal(result.attempts.length,1);
});

test('retry checkpoints accept only the exact resumable FAIL and FAIL-PASS prefixes',()=>{
  assert.equal(isValidScenarioRetryState({caseId:'UC-EXAMPLE',repeat:1,nextAttempt:2,attempts:[{attempt:1,status:'FAIL'}]}),true);
  assert.equal(isValidScenarioRetryState({caseId:'UC-EXAMPLE',repeat:1,nextAttempt:3,attempts:[{attempt:1,status:'FAIL'},{attempt:2,status:'PASS'}]}),true);
  assert.equal(isValidScenarioRetryState({caseId:'UC-EXAMPLE',repeat:1,nextAttempt:3,attempts:[{attempt:1,status:'PASS'},{attempt:2,status:'PASS'}]}),false);
  assert.equal(isValidScenarioRetryState({caseId:'UC-EXAMPLE',repeat:1,nextAttempt:2,attempts:[{attempt:1,status:'FAIL'},{attempt:2,status:'PASS'}]}),false);
  assert.equal(isValidScenarioRetryState({caseId:'../bad',repeat:1,nextAttempt:2,attempts:[{attempt:1,status:'FAIL'}]}),false);
});
