import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {normalizeConfig} from '../../lib/shared/args.mjs';
import {generate} from '../../lib/projects/generate.mjs';
import {readProject} from '../../lib/projects/projects.mjs';
import {normalizeTelemetry,emitChatTelemetry} from '../../templates/worker/src/telemetry.mjs';
import {queryTelemetry,probeObservabilityPermission,observabilitySession} from '../../lib/studio/observability-query.mjs';
import {normalizeQualificationSuite,qualificationStatus,importQualification,runQualificationGate,runCountedRerun,countedRerunCandidates,recordManual,approveQualification,assertQualifiedPromotion,verifyKnownRuntime,candidateHash} from '../../lib/projects/qualification.mjs';
const accountId='a'.repeat(32), name='falco-qualification-test';
const suite={schemaVersion:1,repeats:1,workflows:[],live:[{id:'L1',prompt:'Hello',steps:[],replyIncludes:['hello']}],manual:[{id:'M1',prompt:'Hello',expected:'Greeting',preconditions:'Disposable test environment',cleanup:'None',actions:[],workflows:[],risk:'read-only'}]};
async function fixture(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-qualification-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));const c=normalizeConfig({name,business:'Test',provider:'gemini',model:'test-model','account-id':accountId},root);await generate(c);return readProject(root,name);}
const manual={caseId:'M1',status:'PASS',observed:'Greeting observed',evidence:'local test evidence',operator:'test operator',testedVersionId:'22222222-2222-2222-2222-222222222222'};
test('new projects use full-fidelity telemetry by default',async t=>{const p=await fixture(t);assert.equal(p.telemetry.profile,'full');assert.equal(p.observability,true);assert.equal(p.productionReady,false);assert.equal(p.telemetry.capture.userMessages,true);await verifyKnownRuntime(process.cwd(),p);});
test('known runtime verification identifies the exact mismatching source module',async t=>{
  const p=await fixture(t);
  await fs.appendFile(path.join(p.output,'src/providers/shared.mjs'),'\n// controlled test drift\n');
  await assert.rejects(verifyKnownRuntime(process.cwd(),p),/Runtime differs from Factory template: src\/providers\/shared\.mjs\./);
});
test('debug capture requires explicit consent, bounded expiry and strips known secrets; expiry stops content',()=>{const now=Date.now();assert.throws(()=>normalizeTelemetry({profile:'basic',capture:{userMessages:true}}),/requires/);const cfg=normalizeTelemetry({profile:'interaction-debug',capture:{userMessages:true,assistantResponses:true},debugConsent:true,debugUntil:new Date(now+10000).toISOString()},{now});const env={FALCO_TELEMETRY:'true',FALCO_TELEMETRY_CONFIG:JSON.stringify(cfg),GEMINI_API_KEY:'short-sensitive-test'};let events=[];const emit=v=>events.push(JSON.parse(v));emitChatTelemetry(env,{requestId:'test',status:'ok',message:'Key short-sensitive-test',reply:'Bearer abcdefgh'}, {now,emit});assert.match(events[0].userMessage,/REDACTED/);assert.doesNotMatch(JSON.stringify(events),/short-sensitive-test|abcdefgh/);emitChatTelemetry(env,{requestId:'test',status:'ok',message:'do not log'}, {now:now+20000,emit});assert.equal(events[1].userMessage,undefined);});
test('OFF disables custom telemetry and BASIC omits detailed fields',()=>{let events=[];const emit=v=>events.push(JSON.parse(v));const data={requestId:'test',status:'ok',examples:{selected:[{id:'e1'}]},message:'private'};emitChatTelemetry({FALCO_TELEMETRY:'true',FALCO_TELEMETRY_CONFIG:JSON.stringify({profile:'off'})},data,{emit});assert.equal(events.length,0);emitChatTelemetry({FALCO_TELEMETRY:'true',FALCO_TELEMETRY_CONFIG:JSON.stringify({profile:'basic'})},data,{emit});assert.equal(events.length,1);assert.equal(events[0].examples,undefined);assert.equal(events[0].userMessage,undefined);});
test('telemetry query scopes account, worker, time and strips raw upstream payload',async()=>{const now=Date.now(),p={name,accountId};let sent;const row={$metadata:{service:name,account:accountId,id:'event1'},source:{event:'falco_chat',requestId:'req1',userMessage:'private',rawSecret:'DO NOT EXPORT'},timestamp:now};const fetcher=async(url,o)=>{sent={url,body:JSON.parse(o.body)};return Response.json({success:true,result:{events:{events:[row]}}});};const data=await queryTelemetry(p,{accountId,token:'secret'},{from:now-1000,to:now,limit:1},{fetcher,now});assert.equal(data.events.length,1);assert.equal(data.complete,false);assert.equal(data.events[0].userMessage,undefined);assert.doesNotMatch(JSON.stringify(data),/DO NOT EXPORT|private|secret/);assert.equal(sent.body.dry,true);assert.equal(sent.body.parameters.filters[0].value,name);assert.equal(data.nextOffset,'event1');await assert.rejects(queryTelemetry(p,{accountId:'b'.repeat(32),token:'secret'},{from:now-1000,to:now},{fetcher,now}),/mismatch/);row.$metadata.account='b'.repeat(32);await assert.rejects(queryTelemetry(p,{accountId,token:'secret'},{from:now-1000,to:now},{fetcher,now}),/identity/);});
test('Observability permission probe distinguishes denied, passed and inconclusive scopes without returning credentials',async()=>{
  const denied=await probeObservabilityPermission({accountId,token:'private-token'},{fetcher:async(url,options)=>{assert.match(url,new RegExp(accountId));assert.equal(options.method,'POST');assert.match(options.headers.Authorization,/private-token/);return new Response(null,{status:403});}});
  assert.equal(denied.status,'denied');assert.equal(denied.httpStatus,403);assert.match(denied.label,/Workers Observability Read/);assert.doesNotMatch(JSON.stringify(denied),/private-token/);
  const passed=await probeObservabilityPermission({accountId,token:'private-token'},{fetcher:async()=>new Response(null,{status:200})});assert.equal(passed.status,'passed');
  const inconclusive=await probeObservabilityPermission({accountId,token:'private-token'},{fetcher:async()=>new Response(null,{status:400})});assert.equal(inconclusive.status,'not_tested');
});

test('telemetry upstream 403 remains an HTTP 403 with a dedicated permission code',async()=>{
  await assert.rejects(queryTelemetry({name,accountId},{accountId,token:'private-token'},{from:Date.now()-60000,to:Date.now()},{fetcher:async()=>new Response(null,{status:403})}),error=>{
    assert.equal(error.httpStatus,403);assert.equal(error.upstreamStatus,403);assert.equal(error.code,'cloudflare_observability_permission_denied');assert.match(error.message,/Set up log access/);assert.doesNotMatch(error.message,/private-token/);return true;
  });
});

test('gates run in any order, approval needs all three, preserves failure, and becomes stale after source change',async t=>{const p=await fixture(t);await importQualification(p,suite);await recordManual(p,manual);await assert.rejects(approveQualification(p,{confirmation:name,operator:'operator'}),/gates/);await runQualificationGate(p,'technical',async()=>({status:'PASS'}));await runQualificationGate(p,'live',async()=>({status:'FAIL'}));assert.equal((await qualificationStatus(p)).status,'LIVE_REQUIRED');assert.equal((await qualificationStatus(p)).manual.M1.status,'PASS','automated runs keep manual results');await assert.rejects(approveQualification(p,{confirmation:name,operator:'operator'}),/gates/);await runQualificationGate(p,'live',async()=>({status:'PASS'}));await recordManual(p,{...manual,status:'SKIPPED'});await assert.rejects(approveQualification(p,{confirmation:name,operator:'operator'}),/gates/);await recordManual(p,manual);await assert.rejects(approveQualification(p,{confirmation:'wrong',operator:'operator'}),/exact/);const q=await approveQualification(p,{confirmation:name,operator:'operator'});assert.equal(q.productionReady,true);await assertQualifiedPromotion(p,{artifactHash:q.artifactHash,id:manual.testedVersionId});await assert.rejects(assertQualifiedPromotion(p,{artifactHash:q.artifactHash,id:'wrong'}),/preview/);await fs.appendFile(path.join(p.output,'src/business-context.mjs'),'\n// change\n');assert.equal((await qualificationStatus(p)).status,'STALE');assert.equal((await qualificationStatus(p)).productionReady,false);});
test('fallback-enabled candidates require adapter-versioned fallback evidence before AI and promotion gates pass',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-qualification-fallback-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const c=normalizeConfig({name:'falco-qualification-fallback',business:'Fallback test',provider:'gemini',model:'gemini-2.5-flash',
    'fallback-enabled':true,'fallback-provider':'openai','fallback-model':'gpt-4.1-mini','account-id':accountId},root);await generate(c);const p=await readProject(root,c.name);
  await importQualification(p,suite);await runQualificationGate(p,'technical',async()=>({status:'PASS'}));
  await runQualificationGate(p,'live',async()=>({status:'PASS',calls:1}));assert.equal((await qualificationStatus(p)).status,'LIVE_REQUIRED');
  await runQualificationGate(p,'live',async()=>({status:'PASS',calls:2,fallback:{status:'PASS',adapterVersion:1,cases:[{id:'fallback-tier-1',status:'PASS'}]}}));
  assert.equal((await qualificationStatus(p)).status,'MANUAL_REQUIRED');await recordManual(p,manual);
  const ready=await approveQualification(p,{confirmation:p.name,operator:'qualification test'});assert.equal(ready.productionReady,true);
  await assertQualifiedPromotion(p,{artifactHash:ready.artifactHash,id:manual.testedVersionId});
});

test('qualification suite accepts only the supported semantic reply assertions',()=>{const valid=normalizeQualificationSuite({...suite,live:[{...suite.live[0],replyAssertions:['cancellation','no_side_effects']}]},[]);assert.deepEqual(valid.suite.live[0].replyAssertions,['cancellation','no_side_effects']);assert.throws(()=>normalizeQualificationSuite({...suite,live:[{...suite.live[0],replyAssertions:['guessing']}]},[]),/Invalid live case/);});
test('missing action coverage and dangerous IDs do not qualify',()=>{const x=normalizeQualificationSuite(suite,[{id:'test.action'}]);assert.ok(!x.missing.some(item=>item.startsWith('manual')),'manual checks have no coverage quota');assert.ok(x.missing.includes('live action test.action'));assert.throws(()=>normalizeQualificationSuite({...suite,manual:[{...suite.manual[0],id:'__proto__'}]},[]),/Invalid manual/);});
test('requalification revokes old approval and preserves prior evidence',async t=>{const p=await fixture(t);await importQualification(p,suite);await runQualificationGate(p,'technical',async()=>({status:'PASS'}));await runQualificationGate(p,'live',async()=>({status:'PASS'}));await recordManual(p,manual);await approveQualification(p,{confirmation:name,operator:'operator'});const result=await approveQualification(p,{confirmation:name,operator:'operator',revoke:true});assert.equal(result.productionReady,false);await importQualification(p,suite);const state=JSON.parse(await fs.readFile(path.join(p.output,'.falco-qualification.json'),'utf8'));assert.ok(state.history.length>=2);assert.equal(state.productionReady,false);});
test('local telemetry settings preserve identity and require a fresh revision',async t=>{const p=await fixture(t);const {saveTelemetryCandidate}=await import('../../lib/projects/observability.mjs');const changed=await saveTelemetryCandidate(p,{profile:'detailed',samplingRate:0.5});assert.equal(changed.telemetry.profile,'detailed');assert.equal(changed.telemetry.samplingRate,0.5);assert.equal(changed.accountId,p.accountId);assert.notEqual(changed.revision,p.revision);await assert.rejects(saveTelemetryCandidate(p,{profile:'off'}),/changed/);});

 test('dedicated Observability token cannot cross accounts or replace unbound Wrangler credentials',()=>{const session={accountId,token:'wrangler'};const env={FALCO_OBSERVABILITY_API_TOKEN:'dedicated',FALCO_OBSERVABILITY_ACCOUNT_ID:accountId};assert.equal(observabilitySession(session,env).token,'dedicated');assert.equal(observabilitySession({...session,accountId:'b'.repeat(32)},env).token,'wrangler');assert.equal(observabilitySession(session,{FALCO_OBSERVABILITY_API_TOKEN:'dedicated'}).token,'wrangler');});


test('provider interruption is recorded as resumable but never satisfies the Live AI production gate',async t=>{
  const p=await fixture(t);await importQualification(p,suite);await runQualificationGate(p,'technical',async()=>({status:'PASS'}));
  const result=await runQualificationGate(p,'live',async()=>({status:'INTERRUPTED',reason:'Provider temporarily unavailable.',resumeEligible:true,retryable:true}));
  assert.equal(result.live.status,'INTERRUPTED');
  assert.equal(result.productionReady,false);
  assert.equal(result.status,'LIVE_REQUIRED');
});


test('qualification suite accepts validated paramsAnyOf and additive anyOf reply groups',()=>{
  const action={id:'test.action',description:'Verify a selected test connection.',parameters:{
    accountId:{type:'string',minLength:1,maxLength:64,required:true},
    authProfile:{type:'string',maxLength:64,required:false}
  },requiresConfirmation:false};
  const raw={...suite,live:[{id:'L-ANY-OF',prompt:'Verify the selected connection.',steps:[{
    actionId:'test.action',paramsAnyOf:[{accountId:'account-1'},{authProfile:'profile-1',accountId:'account-1'}],confirm:false,result:{status:'success'}
  }],replyIncludes:[],anyOf:[{replyIncludes:['verified']},{replyCriteria:[{id:'connected',expectation:'Confirms connection status.',localPhrases:['connection is active']}]}]}]};
  const normalized=normalizeQualificationSuite(raw,[action]);
  assert.deepEqual(normalized.suite.live[0].steps[0].paramsAnyOf,raw.live[0].steps[0].paramsAnyOf);
  assert.equal(normalized.suite.live[0].anyOf.length,2);
  assert.throws(()=>normalizeQualificationSuite({...raw,live:[{...raw.live[0],steps:[{...raw.live[0].steps[0],params:{accountId:'account-1'}}]}]},[action]),/Invalid live step/);
  assert.throws(()=>normalizeQualificationSuite({...raw,live:[{...raw.live[0],steps:[{...raw.live[0].steps[0],paramsAnyOf:[{accountId:'account-1',extra:'not-registered'},{accountId:'account-1'}]}]}]},[action]),/Invalid live step parameters/);
  assert.throws(()=>normalizeQualificationSuite({...raw,live:[{...raw.live[0],anyOf:[{replyIncludes:['valid']},{replyAssertions:['no_side_effects']}]}]},[action]),/Invalid semantic or alternative reply criteria/);
});

test('reimporting a manual-only suite revision preserves valid Technical and Live AI passes',async t=>{
  const p=await fixture(t);
  const original={...suite,manual:[{...suite.manual[0]}]};
  await importQualification(p,original);
  await runQualificationGate(p,'technical',async()=>({status:'PASS',total:1,passed:1}));
  await runQualificationGate(p,'live',async()=>({status:'PASS',calls:1}));
  await recordManual(p,manual);
  const before=await qualificationStatus(p);
  assert.equal(before.status,'AWAITING_APPROVAL');
  const revised={...original,manual:[{...original.manual[0]},{...original.manual[0],id:'M2'}]};
  const after=await importQualification(p,revised);
  assert.equal(after.artifactHash,before.artifactHash);
  assert.notEqual(after.suiteHash,before.suiteHash);
  assert.equal(after.technical.status,'PASS');
  assert.equal(after.live.status,'PASS');
  assert.equal(after.status,'MANUAL_REQUIRED');
  assert.deepEqual(after.manual,{});
  assert.equal(after.suite.manual.length,2);
  const persisted=JSON.parse(await fs.readFile(path.join(p.output,'.falco-qualification.json'),'utf8'));
  assert.ok(persisted.history.length>=1);
});

test('full-fidelity runtime changes invalidate historical qualification evidence',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-qualification-legacy-fingerprint-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const config=normalizeConfig({name:'falco-studio-copilot',business:'Hash baseline',provider:'gemini',model:'test-model','account-id':accountId},root);
  await generate(config);const p=await readProject(root,config.name);
  const versions=[
    ['wrangler.json',doc=>{doc.vars.FALCO_FACTORY_VERSION='1.12.37';}],
    ['.falco-generated.json',doc=>{doc.version='1.12.37';}],
    ['package.json',doc=>{doc.version='1.12.37';}],
    ['package-lock.json',doc=>{doc.version='1.12.37';if(doc.packages?.[''])doc.packages[''].version='1.12.37';}]
  ];
  for(const [file,update] of versions){const target=path.join(p.output,file);const doc=JSON.parse(await fs.readFile(target,'utf8'));update(doc);await fs.writeFile(target,JSON.stringify(doc,null,2)+'\n');}
  const readme=path.join(p.output,'README.md');await fs.writeFile(readme,(await fs.readFile(readme,'utf8')).replace('Generated by GTL AI Falco Factory v1.12.38.','Generated by GTL AI Falco Factory v1.12.37.'));
  assert.notEqual(await candidateHash(p),'0a36d00b5e6f2352cc0cc965e79c6dcee560a1ce9d73b4c73e14ab3b8677b506');
  const current=await candidateHash(p);await fs.appendFile(path.join(p.output,'src/telemetry.mjs'),'\n// changed runtime\n');assert.notEqual(await candidateHash(p),current);
});

test('Explorer returns full evidence content only on explicit content request',async()=>{
  const now=Date.now();const row={$metadata:{service:name,account:accountId,id:'chunk1'},source:{event:'falco_interaction_chunk',schemaVersion:2,requestId:'req1',interactionId:'req1',documentId:'doc1',kind:'provider_request',chunkIndex:0,chunkCount:1,textLength:12,content:'actual input',rawSecret:'do-not-export'},timestamp:now};
  const fetcher=async()=>Response.json({success:true,result:{events:{events:[row]}}});
  for(const includeContent of [false,true]){const data=await queryTelemetry({name,accountId},{accountId,token:'secret'},{from:now-1000,to:now,includeContent},{fetcher,now});assert.equal(data.events.length,1);assert.equal(data.events[0].content,includeContent?'actual input':undefined);assert.doesNotMatch(JSON.stringify(data),/do-not-export/);}
});

const twoCases={...suite,live:[suite.live[0],{...suite.live[0],id:'L2'},{...suite.live[0],id:'L3'}]};
const pass=(id,repeat=1)=>({id,repeat,status:'PASS',evaluationMethod:'deterministic'}),fail=(id,repeat=1)=>({id,repeat,status:'FAIL'});
const streak=id=>[1,2,3].map(repeat=>pass(id,repeat));
async function finishedWithFailures(t,cases=[pass('L1'),fail('L2'),fail('L3')]){
  const p=await fixture(t);await importQualification(p,twoCases);
  await runQualificationGate(p,'live',async()=>({status:'FAIL',calls:9,cases}));return p;
}

test('Live AI and Technical are independent: running one keeps the other',async t=>{
  const p=await fixture(t);await importQualification(p,suite);
  await runQualificationGate(p,'live',async()=>({status:'PASS'}));
  const after=await runQualificationGate(p,'technical',async()=>({status:'PASS'}));
  assert.equal(after.live.status,'PASS');assert.equal(after.status,'MANUAL_REQUIRED');
});

test('a counted rerun repairs failed scenarios across runs and then passes the Live AI gate',async t=>{
  const p=await finishedWithFailures(t);
  assert.deepEqual(countedRerunCandidates(await qualificationStatus(p)),['L2','L3']);
  let given;const first=await runCountedRerun(p,['L2'],async(selected,identity)=>{given={selected,identity};return {status:'PASS',calls:3,cases:streak('L2')};});
  assert.equal(given.selected.repeats,3);assert.deepEqual(given.selected.live.map(c=>c.id),['L2']);assert.equal(given.identity.completes,false);
  assert.equal(first.live.status,'FAIL','another failed scenario remains');assert.deepEqual(first.rerun.remaining,['L3']);
  assert.deepEqual(countedRerunCandidates(first),['L3']);
  const done=await runCountedRerun(p,['L3'],async(_suite,{completes})=>{assert.equal(completes,true);return {status:'PASS',calls:3,cases:streak('L3')};});
  assert.equal(done.live.status,'PASS');assert.equal(done.live.reruns.length,2);assert.equal(done.status,'TECHNICAL_REQUIRED');
  assert.equal(done.live.cases.find(c=>c.id==='L2').countedRerun.passes,3);
  assert.equal(done.productionReady,false);
  await assert.rejects(runCountedRerun(p,['L3'],async()=>assert.fail('Must not run')),/finished full Live AI run with failed/);
});

test('two passes and a failure never count, and completed streaks survive an interrupted rerun',async t=>{
  const p=await finishedWithFailures(t);
  const mixed=await runCountedRerun(p,['L2','L3'],async()=>({status:'FAIL',calls:6,cases:[pass('L2',1),pass('L2',2),fail('L2',3),...streak('L3')]}));
  assert.equal(mixed.live.status,'FAIL');assert.deepEqual(mixed.rerun.repaired,['L3']);assert.deepEqual(countedRerunCandidates(mixed),['L2']);
  const outage=await runCountedRerun(p,['L2'],async()=>({status:'INTERRUPTED',cases:[pass('L2',1),pass('L2',2)]}));
  assert.equal(outage.live.status,'FAIL');assert.deepEqual(outage.rerun.repaired,[]);
});

test('counted reruns refuse passed or unknown scenarios, unfinished runs and changed candidates',async t=>{
  const p=await finishedWithFailures(t);
  for(const ids of [['L1'],['L2','L2'],['NOPE'],[]])await assert.rejects(runCountedRerun(p,ids,async()=>assert.fail('Must not run')),/only scenarios that failed/);
  const partial=await finishedWithFailures(t,[pass('L1'),fail('L2')]);
  await assert.rejects(runCountedRerun(partial,['L2'],async()=>assert.fail('Must not run')),/finished full Live AI run/);
  await runCountedRerun(p,['L2','L3'],async()=>{await fs.appendFile(path.join(p.output,'src/business-context.mjs'),'\n// change\n');return {status:'PASS',cases:[...streak('L2'),...streak('L3')]};});
  const saved=JSON.parse(await fs.readFile(path.join(p.output,'.falco-qualification.json'),'utf8'));
  assert.equal(saved.live.status,'FAIL');assert.equal(saved.live.reruns[0].reason,'Candidate changed during test.');
  await assert.rejects(runCountedRerun(p,['L2'],async()=>assert.fail('Must not run')),/Import the suite again/);
});

test('with a fallback configured, a counted rerun passes the gate only with fallback proof',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-counted-fallback-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const c=normalizeConfig({name:'falco-counted-fallback',business:'Fallback test',provider:'gemini',model:'gemini-2.5-flash',
    'fallback-enabled':true,'fallback-provider':'openai','fallback-model':'gpt-4.1-mini','account-id':accountId},root);await generate(c);const p=await readProject(root,c.name);
  await importQualification(p,twoCases);await runQualificationGate(p,'live',async()=>({status:'FAIL',cases:[pass('L1'),pass('L2'),fail('L3')]}));
  const unproven=await runCountedRerun(p,['L3'],async()=>({status:'FAIL',reason:'Fallback tier qualification failed.',cases:streak('L3'),fallback:{status:'FAIL',cases:[]}}));
  assert.equal(unproven.live.status,'FAIL');assert.deepEqual(countedRerunCandidates(unproven),['L3'],'the rerun stays available');
  const proven=await runCountedRerun(p,['L3'],async()=>({status:'PASS',cases:streak('L3'),fallback:{status:'PASS',adapterVersion:1,cases:[{id:'fallback-tier-1',status:'PASS'}]}}));
  assert.equal(proven.live.status,'PASS');assert.equal(proven.status,'TECHNICAL_REQUIRED');
  assert.equal((await runQualificationGate(p,'technical',async()=>({status:'PASS'}))).status,'MANUAL_REQUIRED');
});
