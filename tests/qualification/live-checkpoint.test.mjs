import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  liveCheckpointPath, liveConfigurationFingerprint, liveProviderConfigurationFingerprint, liveScheduleFingerprint, readLiveCheckpoint,
  writeLiveCheckpoint, validateLiveCheckpoint, inspectLiveCheckpoint, normalizeCompletedScenario, restoreLiveScenarioState
} from '../../falco-qa/lib/live-checkpoint.mjs';

const project={folder:'falco-studio-copilot',name:'falco-studio-copilot',provider:'gemini',model:'gemini-3.5-flash-lite',
  fallbackEnabled:true,fallbackProvider:'openai',fallbackModel:'gpt-4.1-mini',fallbackOnRateLimit:false,fallbackChain:[]};

test('Live AI checkpoint stores only safe identity, progress and passing case summaries',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-live-checkpoint-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const file=liveCheckpointPath(root,project.folder);
  const data={schemaVersion:1,worker:project.name,artifactHash:'a'.repeat(64),suiteHash:'b'.repeat(64),
    configHash:liveConfigurationFingerprint(project),updatedAt:new Date().toISOString(),calls:17,lastRequestStartedAt:12345,
    intervalMs:60000,cases:[{id:'UC-ONE',repeat:1,status:'PASS',stepCount:1}],currentCase:'UC-TWO',phase:'interrupted',resumeEligible:true};
  await writeLiveCheckpoint(file,data);
  const loaded=await readLiveCheckpoint(file);
  assert.deepEqual(loaded,data);
  assert.equal(validateLiveCheckpoint(loaded,{worker:project.name,artifactHash:data.artifactHash,suiteHash:data.suiteHash,configHash:data.configHash}).valid,true);
  const inspected=await inspectLiveCheckpoint({root,project,artifactHash:data.artifactHash,suiteHash:data.suiteHash});
  assert.equal(inspected.available,true);assert.equal(inspected.completedCases,1);assert.equal(inspected.calls,17);
});

test('Live AI checkpoint refuses stale candidate, changed provider config and malformed terminal outcomes',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-live-checkpoint-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const file=liveCheckpointPath(root,project.folder);
  const data={schemaVersion:1,worker:project.name,artifactHash:'a'.repeat(64),suiteHash:'b'.repeat(64),
    configHash:liveConfigurationFingerprint(project),calls:3,lastRequestStartedAt:0,
    cases:[{id:'UC-ONE',repeat:1,status:'PASS',stepCount:1}],resumeEligible:true};
  await writeLiveCheckpoint(file,data);
  assert.equal(validateLiveCheckpoint(data,{worker:project.name,artifactHash:'c'.repeat(64),suiteHash:data.suiteHash,configHash:data.configHash}).valid,false);
  assert.equal(validateLiveCheckpoint(data,{worker:project.name,artifactHash:data.artifactHash,suiteHash:data.suiteHash,configHash:'d'.repeat(64)}).valid,false);
  assert.equal(validateLiveCheckpoint({...data,resumeEligible:false},{worker:project.name,artifactHash:data.artifactHash,suiteHash:data.suiteHash,configHash:data.configHash}).valid,false);
  assert.equal(validateLiveCheckpoint({...data,cases:[{id:'UC-ONE',repeat:1,status:'FAIL'}]},{worker:project.name,artifactHash:data.artifactHash,suiteHash:data.suiteHash,configHash:data.configHash}).valid,false);
});


test('Live AI checkpoint persists safe per-provider cooldown state and rejects malformed pacing state',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-live-checkpoint-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const file=liveCheckpointPath(root,project.folder);
  const data={schemaVersion:1,worker:project.name,artifactHash:'a'.repeat(64),suiteHash:'b'.repeat(64),
    configHash:liveConfigurationFingerprint(project),calls:4,lastRequestStartedAt:90_000,
    lastRequestStartedByProvider:{gemini:90_000,openai:30_000},providerCooldowns:{gemini:150_000},
    cases:[{id:'UC-ONE',repeat:1,status:'PASS',stepCount:1}],resumeEligible:true};
  await writeLiveCheckpoint(file,data);
  const loaded=await readLiveCheckpoint(file);
  assert.deepEqual(loaded,data);
  assert.equal(validateLiveCheckpoint(loaded,{worker:project.name,artifactHash:data.artifactHash,suiteHash:data.suiteHash,configHash:data.configHash}).valid,true);
  assert.equal(validateLiveCheckpoint({...loaded,providerCooldowns:{gemini:'later'}},{worker:project.name,artifactHash:data.artifactHash,suiteHash:data.suiteHash,configHash:data.configHash}).valid,false);
  assert.equal(validateLiveCheckpoint({...loaded,lastRequestStartedByProvider:{'../../secrets':1}},{worker:project.name,artifactHash:data.artifactHash,suiteHash:data.suiteHash,configHash:data.configHash}).valid,false);
});

test('schema v2 checkpoint reports exact compatibility mismatches for safe resume guidance',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-live-checkpoint-v2-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const file=liveCheckpointPath(root,project.folder);
  const schedule={scenarioDelayMs:60000,turnDelayMs:3000,fallbackDelayMs:1000,adaptiveQuotaHandling:true,maxRetries:3,evaluator:{enabled:false}};
  const data={schemaVersion:2,worker:project.name,artifactHash:'a'.repeat(64),suiteHash:'b'.repeat(64),
    configHash:liveConfigurationFingerprint(project,schedule),providerConfigHash:liveProviderConfigurationFingerprint(project),scheduleHash:liveScheduleFingerprint(schedule),
    scenarioDelayMs:60000,turnDelayMs:3000,fallbackDelayMs:1000,adaptiveQuotaHandling:true,maxRetries:3,evaluator:{enabled:false},
    calls:19,cases:[{id:'UC-ONE',repeat:1,status:'PASS',stepCount:1}],currentCase:'UC-TWO',phase:'interrupted',resumeEligible:true};
  await writeLiveCheckpoint(file,data);
  assert.deepEqual(await readLiveCheckpoint(file),data);
  const valid=validateLiveCheckpoint(data,{worker:project.name,artifactHash:data.artifactHash,suiteHash:data.suiteHash,
    configHash:data.configHash,providerConfigHash:data.providerConfigHash,scheduleHash:data.scheduleHash});
  assert.equal(valid.valid,true);assert.equal(valid.currentCase,'UC-TWO');assert.equal(valid.calls,19);
  const migrated=validateLiveCheckpoint({...data,schemaVersion:1,artifactHash:'e'.repeat(64),configHash:liveConfigurationFingerprint(project,schedule)},
    {worker:project.name,artifactHash:data.artifactHash,artifactHashAliases:[{artifactHash:'e'.repeat(64),factoryVersion:'1.12.25'}],suiteHash:data.suiteHash,configHash:liveConfigurationFingerprint(project,schedule)});
  assert.equal(migrated.valid,true);assert.equal(migrated.legacyFactoryRevision,'1.12.25');
  const invalid=validateLiveCheckpoint(data,{worker:project.name,artifactHash:'c'.repeat(64),suiteHash:data.suiteHash,
    configHash:data.configHash,providerConfigHash:'changed-provider',scheduleHash:'changed-schedule'});
  assert.equal(invalid.valid,false);
  assert.deepEqual(invalid.mismatches,['candidate or Factory qualification revision','primary/fallback provider configuration','pacing or evaluator settings']);
  assert.match(invalid.reason,/candidate or Factory qualification revision, primary\/fallback provider configuration, pacing or evaluator settings/);
});


test('schema v2 preserves completed PASS, FAIL and INCONCLUSIVE outcomes for a matching resume',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-live-checkpoint-outcomes-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const file=liveCheckpointPath(root,project.folder);
  const schedule={scenarioDelayMs:60000,turnDelayMs:3000,fallbackDelayMs:1000,adaptiveQuotaHandling:true,maxRetries:3,evaluator:{enabled:false}};
  const passed={id:'UC-PASSED',repeat:1,status:'PASS',stepCount:1,evaluationMethod:'deterministic',attemptCount:1,flakyRecovered:false,
    attemptHistory:[{attempt:1,status:'PASS',evaluationMethod:'deterministic'}]};
  const failed={id:'UC-FAILED',repeat:1,status:'FAIL',evaluationMethod:'deterministic',diagnosticCategory:'reasoning',diagnosticStage:'workflow',
    assertionFailures:[],attemptCount:2,attemptHistory:[
      {attempt:1,status:'FAIL',evaluationMethod:'deterministic',diagnosticCategory:'reasoning',diagnosticStage:'workflow',errorCode:'scenario_assertion_failed',assertionFailures:[]},
      {attempt:2,status:'FAIL',evaluationMethod:'deterministic',diagnosticCategory:'reasoning',diagnosticStage:'workflow',errorCode:'scenario_assertion_failed',assertionFailures:[]}
    ]};
  const inconclusive={id:'UC-UNCERTAIN',repeat:1,status:'INCONCLUSIVE',evaluationMethod:'ai',diagnosticCategory:'evaluation',diagnosticStage:'response_assertions',
    assertionFailures:[],attemptCount:1,attemptHistory:[{attempt:1,status:'INCONCLUSIVE',evaluationMethod:'ai'}]};
  const data={schemaVersion:2,worker:project.name,artifactHash:'a'.repeat(64),suiteHash:'b'.repeat(64),
    configHash:liveConfigurationFingerprint(project,schedule),providerConfigHash:liveProviderConfigurationFingerprint(project),scheduleHash:liveScheduleFingerprint(schedule),
    scenarioDelayMs:60000,turnDelayMs:3000,fallbackDelayMs:1000,adaptiveQuotaHandling:true,maxRetries:3,evaluator:{enabled:false},
    calls:24,cases:[passed,normalizeCompletedScenario(failed),normalizeCompletedScenario(inconclusive)],currentCase:'UC-NEXT',phase:'interrupted',resumeEligible:true};
  await writeLiveCheckpoint(file,data);
  const loaded=await readLiveCheckpoint(file);
  const valid=validateLiveCheckpoint(loaded,{worker:project.name,artifactHash:data.artifactHash,suiteHash:data.suiteHash,
    configHash:data.configHash,providerConfigHash:data.providerConfigHash,scheduleHash:data.scheduleHash});
  assert.equal(valid.valid,true);
  assert.equal(valid.completedCases,3);assert.equal(valid.completedPassed,1);assert.equal(valid.completedFailed,1);assert.equal(valid.completedInconclusive,1);
  const inspected=await inspectLiveCheckpoint({root,project,artifactHash:data.artifactHash,suiteHash:data.suiteHash});
  assert.equal(inspected.available,true);assert.equal(inspected.completedFailed,1);assert.equal(inspected.completedInconclusive,1);
  const restored=restoreLiveScenarioState(loaded.cases);
  assert.deepEqual([...restored.completedKeys].sort(),['1:UC-FAILED','1:UC-PASSED','1:UC-UNCERTAIN']);
  assert.equal(restored.hasFailure,true);assert.equal(restored.hasInconclusive,true);
  assert.deepEqual(loaded.cases[1].attemptHistory,[{attempt:1,status:'FAIL',evaluationMethod:'deterministic'},{attempt:2,status:'FAIL',evaluationMethod:'deterministic'}]);
  assert.equal(loaded.cases[1].diagnosticCategory,'reasoning');assert.deepEqual(loaded.cases[2].attemptHistory,[{attempt:1,status:'INCONCLUSIVE',evaluationMethod:'ai'}]);
});

test('completed scenario checkpoint summaries are allowlisted and malformed terminal histories are rejected',()=>{
  const safe={id:'UC-FAILED',repeat:1,status:'FAIL',evaluationMethod:'deterministic',diagnosticCategory:'reasoning',diagnosticStage:'workflow',
    assertionFailures:[],attemptCount:2,attemptHistory:[{attempt:1,status:'FAIL'},{attempt:2,status:'FAIL'}]};
  const sanitized=normalizeCompletedScenario({...safe,prompt:'private prompt',apiKey:'secret',actionTrace:[{params:{token:'secret'}}]});
  assert.equal(sanitized.id,safe.id);assert.equal(sanitized.status,'FAIL');
  assert.deepEqual(sanitized.attemptHistory,[{attempt:1,status:'FAIL'},{attempt:2,status:'FAIL'}]);
  assert.equal(JSON.stringify(sanitized).includes('scenario_assertion_failed'),false);
  assert.equal(normalizeCompletedScenario({...safe,attemptHistory:[{attempt:1,status:'PASS'},{attempt:2,status:'FAIL'}]}),null);
  assert.equal(normalizeCompletedScenario({...safe,attemptCount:1,attemptHistory:[{attempt:1,status:'FAIL'}]}),null);
  assert.equal(normalizeCompletedScenario({...safe,status:'ERROR'}),null);
  assert.equal(normalizeCompletedScenario({...safe,attemptHistory:[{attempt:1,status:'FAIL',errorCode:'scenario_assertion_failed'},{attempt:2,status:'FAIL'}]}).attemptHistory[0].errorCode,undefined);
  const manyAssertions=['step_count_mismatch','action_id_mismatch','action_params_mismatch','action_status_mismatch','reply_includes_mismatch','reply_cancellation_missing','reply_no_side_effects_missing','reply_assertion_unsupported','unexpected_action','continued_after_cancelled_action','reply_meaning_unresolved','reply_contradictory_side_effects','any_of_assertion_unmatched'];
  const bounded=normalizeCompletedScenario({...safe,assertionFailures:manyAssertions});
  assert.equal(bounded.assertionFailures.length,10);
});


test('maximum 500-scenario checkpoint remains within the bounded checkpoint file limit',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-live-checkpoint-max-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const file=liveCheckpointPath(root,project.folder);
  const schedule={scenarioDelayMs:60000,turnDelayMs:3000,fallbackDelayMs:1000,adaptiveQuotaHandling:true,maxRetries:3,evaluator:{enabled:false}};
  const assertionFailures=['step_count_mismatch','action_id_mismatch','action_params_mismatch','action_status_mismatch','reply_includes_mismatch',
    'reply_cancellation_missing','reply_no_side_effects_missing','reply_assertion_unsupported','unexpected_action','continued_after_cancelled_action'];
  const cases=Array.from({length:500},(_,index)=>normalizeCompletedScenario({id:`UC-MAX-${String(index).padStart(3,'0')}`,repeat:1,status:'FAIL',
    evaluationMethod:'deterministic',diagnosticCategory:'reasoning',diagnosticStage:'workflow',assertionFailures,attemptCount:2,
    attemptHistory:[{attempt:1,status:'FAIL',evaluationMethod:'deterministic'},{attempt:2,status:'FAIL',evaluationMethod:'deterministic'}]}));
  const data={schemaVersion:2,worker:project.name,artifactHash:'a'.repeat(64),suiteHash:'b'.repeat(64),
    configHash:liveConfigurationFingerprint(project,schedule),providerConfigHash:liveProviderConfigurationFingerprint(project),scheduleHash:liveScheduleFingerprint(schedule),
    scenarioDelayMs:60000,turnDelayMs:3000,fallbackDelayMs:1000,adaptiveQuotaHandling:true,maxRetries:3,evaluator:{enabled:false},
    calls:0,cases,currentCase:null,phase:'interrupted',resumeEligible:true};
  await writeLiveCheckpoint(file,data);
  const loaded=await readLiveCheckpoint(file);
  assert.equal(loaded.cases.length,500);
  assert.equal(validateLiveCheckpoint(loaded,{worker:project.name,artifactHash:data.artifactHash,suiteHash:data.suiteHash,
    configHash:data.configHash,providerConfigHash:data.providerConfigHash,scheduleHash:data.scheduleHash}).valid,true);
});

test('schema v2 checkpoint preserves a provisional flaky retry and resumes the exact next attempt',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-live-checkpoint-retry-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const file=liveCheckpointPath(root,project.folder);
  const schedule={scenarioDelayMs:60000,turnDelayMs:3000,fallbackDelayMs:1000,adaptiveQuotaHandling:true,maxRetries:3,evaluator:{enabled:false}};
  const data={schemaVersion:2,worker:project.name,artifactHash:'a'.repeat(64),suiteHash:'b'.repeat(64),
    configHash:liveConfigurationFingerprint(project,schedule),providerConfigHash:liveProviderConfigurationFingerprint(project),scheduleHash:liveScheduleFingerprint(schedule),
    scenarioDelayMs:60000,turnDelayMs:3000,fallbackDelayMs:1000,adaptiveQuotaHandling:true,maxRetries:3,evaluator:{enabled:false},
    calls:22,cases:[{id:'UC-ONE',repeat:1,status:'PASS',stepCount:1}],currentCase:'UC-TWO',phase:'interrupted',resumeEligible:true,
    retryState:{caseId:'UC-TWO',repeat:1,nextAttempt:3,attempts:[{attempt:1,status:'FAIL',diagnosticCategory:'reasoning'}, {attempt:2,status:'PASS'}]}};
  await writeLiveCheckpoint(file,data);
  const loaded=await readLiveCheckpoint(file);
  assert.deepEqual(loaded,data);
  const valid=validateLiveCheckpoint(loaded,{worker:project.name,artifactHash:data.artifactHash,suiteHash:data.suiteHash,
    configHash:data.configHash,providerConfigHash:data.providerConfigHash,scheduleHash:data.scheduleHash});
  assert.equal(valid.valid,true);
  assert.equal(loaded.retryState.nextAttempt,3);
  assert.deepEqual(loaded.retryState.attempts.map(item=>item.status),['FAIL','PASS']);
  const inspected=await inspectLiveCheckpoint({root,project,artifactHash:data.artifactHash,suiteHash:data.suiteHash});
  assert.equal(inspected.available,true);
  assert.equal(inspected.pendingScenarioAttempt,3);
  assert.deepEqual(inspected.pendingScenarioAttemptsCompleted,[{attempt:1,status:'FAIL'},{attempt:2,status:'PASS'}]);
  assert.equal(validateLiveCheckpoint({...loaded,currentCase:'UC-OTHER'},{worker:project.name,artifactHash:data.artifactHash,suiteHash:data.suiteHash,
    configHash:data.configHash,providerConfigHash:data.providerConfigHash,scheduleHash:data.scheduleHash}).valid,false);
  assert.equal(validateLiveCheckpoint({...loaded,cases:[{id:'UC-ONE',repeat:1,status:'PASS',attemptCount:4}]},{worker:project.name,artifactHash:data.artifactHash,suiteHash:data.suiteHash,
    configHash:data.configHash,providerConfigHash:data.providerConfigHash,scheduleHash:data.scheduleHash}).valid,false);
});
