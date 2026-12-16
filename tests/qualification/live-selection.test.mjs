import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeDiagnosticSelection,selectDiagnosticSuite,runDiagnosticOnly} from '../../falco-qa/lib/live-selection.mjs';
const suite={schemaVersion:1,repeats:1,live:[{id:'CASE-A',steps:[]},{id:'CASE-B',steps:[]}],manual:[{id:'MANUAL-A'}],workflows:[]};
test('selected diagnostic suite uses exact known IDs, retains order and bounds repeat count',()=>{
  assert.deepEqual(selectDiagnosticSuite(suite,{ids:['CASE-B'],repeats:5}).live,[suite.live[1]]);
  assert.equal(selectDiagnosticSuite(suite,{ids:['CASE-B'],repeats:5}).repeats,5);assert.equal(suite.live.length,2);
  for(const bad of [{ids:[],repeats:1},{ids:['CASE-B','CASE-B'],repeats:1},{ids:['CASE-B'],repeats:6},{ids:['../../bad'],repeats:1}])assert.throws(()=>normalizeDiagnosticSelection(bad));
  assert.throws(()=>selectDiagnosticSuite(suite,{ids:['CASE-NOT-FOUND'],repeats:1}),/not in/);
});
test('passing selected diagnostics never replace the full qualification status or production approval',async()=>{
  const current={suite,artifactHash:'artifact',suiteHash:'suite',technical:{status:'PASS'},live:{status:'FAIL'},status:'LIVE_REQUIRED',productionReady:false};const before=structuredClone(current);
  const result=await runDiagnosticOnly({selection:{ids:['CASE-B'],repeats:3},readStatus:async()=>current,run:async(selected,identity)=>{assert.equal(selected.live.length,1);assert.equal(selected.repeats,3);assert.equal(identity.artifactHash,'artifact');return {status:'PASS',cases:[{id:'CASE-B',status:'PASS'}]};}});
  assert.equal(result.status,'DIAGNOSTIC_ONLY');assert.equal(result.live.status,'PASS');assert.equal(result.productionReady,false);assert.deepEqual(current,before);
  await assert.rejects(runDiagnosticOnly({selection:{ids:['CASE-B'],repeats:1},readStatus:async()=>({...current,technical:{status:'FAIL'}}),run:async()=>assert.fail('Must not run')}),/technical qualification/);
  let calls=0;await assert.rejects(runDiagnosticOnly({selection:{ids:['CASE-B'],repeats:1},readStatus:async()=>({...current,artifactHash:++calls===1?'artifact':'changed'}),run:async()=>({status:'PASS'})}),/Candidate changed/);
});
