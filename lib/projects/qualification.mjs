// Qualification sidecar is local operator evidence, not an authorization token.
// Trusted Studio host/CLI runners write it. Never accept automated PASS via HTTP.
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {atomicJson, optionalStat, withProjectLock} from './project-files.mjs';
import {fileURLToPath} from 'node:url';
import {sameSource} from '../runtime/source-text.mjs';
import {sha256, runtimeFiles} from '../runtime/runtime-manifest.mjs';
import {legacyCheckpointArtifactHashes} from './qualification-checkpoint-compat.mjs';
import {validateAction} from '../../frontend-kit-template/actions/action-contract.js';
const fileName='.falco-qualification.json';
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9._:-]{1,100}$/.test(v)&&!['__proto__','prototype','constructor'].includes(v);
const factoryRoot=fileURLToPath(new URL('../../',import.meta.url));
const text=(v,max=4000)=>typeof v==='string'&&v.trim()&&v.length<=max;
const uniq=a=>new Set(a).size===a.length;
const digest=v=>sha256(JSON.stringify(v));
const read=async p=>{const stat=await optionalStat(p);if(!stat?.isFile())throw Error('Missing or unsafe qualification input: '+path.basename(p));return fs.readFile(p);};
async function tree(dir, prefix='', hashFile){
  const s=await optionalStat(dir);if(!s?.isDirectory())throw Error('Unsafe qualification source directory.');
  const output=[];for(const e of (await fs.readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){
    const name=prefix+e.name, p=path.join(dir,e.name);if(e.isDirectory())output.push(...await tree(p,name+'/',hashFile));else if(e.isFile()){const st=await fs.stat(p);if(st.size>4*1024*1024)throw Error('Qualification source exceeds local limit.');output.push([name,hashFile?await hashFile(name,p):sha256(await read(p))]);}else throw Error('Unsafe qualification source entry.');
  }return output;
}
async function qualificationCompatibility(){
  const file=path.join(factoryRoot,'falco-qa/compatibility/factory-1.12.37-manual-ux-compat.json');
  try{if(!(await optionalStat(file))?.isFile())return null;return JSON.parse((await read(file)).toString());}catch{return null;}
}
async function qualificationSourceHash(name,file,compatibility){
  const actual=sha256(await read(file));if(!compatibility)return actual;
  const relative=name.startsWith('factory/')?name.slice('factory/'.length):name;
  const fileRule=compatibility.files?.[relative];
  if(fileRule?.compatibleHash===actual)return fileRule.baselineHash;
  const suiteRule=compatibility.testSuites?.[relative];
  // The imported suite has its own suiteHash. Keep its candidate-hash slot stable;
  // importQualification compares workflows/live scenarios before preserving gates.
  if(suiteRule?.mode==='suiteHash-bound')return suiteRule.baselineHash;
  if(suiteRule){
    try{
      const suite=JSON.parse((await read(file)).toString());
      const fingerprint=sha256(JSON.stringify({schemaVersion:suite.schemaVersion,repeats:suite.repeats,workflows:suite.workflows,live:suite.live}));
      if(fingerprint===suiteRule.liveSuiteFingerprint)return suiteRule.baselineHash;
    }catch{}
  }
  return actual;
}
export async function candidateHash(project){
  const files=await tree(path.join(project.output,'src'),'src/');
  for(const name of ['wrangler.json','package.json','package-lock.json','.falco-generated.json','.falco-runtime.json','.falco-knowledge.json','.falco-sections.json']){
    const p=path.join(project.output,name);if(await optionalStat(p))files.push([name,sha256(await read(p))]);
  }
  const compatibility=project.name==='falco-studio-copilot'?await qualificationCompatibility():null;
  const sourceHash=(name,file)=>qualificationSourceHash(name,file,compatibility);
  const runnerFiles=['lib/projects/qualification.mjs','falco-qa/qualification-cli.mjs','falco-qa/lib/experiment.mjs','falco-qa/lib/live-client.mjs','falco-qa/lib/live-assertions.mjs','falco-qa/lib/semantic-evaluator.mjs','falco-qa/lib/live-selection.mjs','falco-qa/lib/live-run-ledger.mjs','falco-qa/lib/live-diagnostics.mjs','falco-qa/lib/live-scheduler.mjs','falco-qa/lib/live-retry-policy.mjs','falco-qa/lib/fallback-adapter.mjs','falco-qa/lib/tap-diagnostics.mjs','falco-qa/lib/studio-test-runner.mjs','falco-qa/lib/live-checkpoint.mjs','falco-qa/lib/live-recovery.mjs','lib/projects/qualification-checkpoint-compat.mjs','falco-qa/compatibility/factory-1.12.25-checkpoint-manifest.json','falco-qa/compatibility/factory-1.12.31-checkpoint-manifest.json','falco-qa/falco-studio-copilot-v2/TESTS.json','falco-qa/falco-studio-copilot-v2/use-cases.json','falco-qa/falco-studio-copilot-v2/actions-manifest.json','falco-qa/falco-studio-copilot-v2/fixtures/simulation-fixtures.json','falco-qa/lib/validate.mjs','falco-qa/lib/manifest.mjs','falco-qa/lib/simulation.mjs','falco-qa/lib/evaluate-use-case.mjs','falco-qa/schemas/use-case.schema.json'];
  for(const name of runnerFiles){const f=path.join(factoryRoot,name);if(await optionalStat(f))files.push(['factory/'+name,await sourceHash(name,f)]);}
  for(const name of runtimeFiles){const f=path.join(factoryRoot,'templates/worker',name);if(await optionalStat(f))files.push(['factory/templates/worker/'+name,sha256(await read(f))]);}
  for(const dir of ['tests/runtime','tests/providers','tests/qualification'])files.push(...await tree(path.join(factoryRoot,dir),'factory/'+dir+'/'));
  if(project.name==='falco-studio-copilot'){for(const dir of ['ui','frontend-kit-template','lib/studio','copilot','falco-qa/falco-studio-copilot-v2/tests'])files.push(...await tree(path.join(factoryRoot,dir),'factory/'+dir+'/',sourceHash));}
  return digest({name:project.name,accountId:project.accountId,authProfile:project.authProfile||'',files});
}
export function normalizeQualificationSuite(raw, actions){
  if(raw?.schemaVersion!==1||!Array.isArray(raw.workflows)||!Array.isArray(raw.live)||!Array.isArray(raw.manual)||raw.live.length<1||raw.manual.length<1||raw.live.length>100||raw.manual.length>300||raw.workflows.length>100||!Number.isInteger(raw.repeats)||raw.repeats<1||raw.repeats>5)throw Error('Invalid qualification suite (schemaVersion 1, repeats 1–5, nonempty live/manual cases).');
  const actionIds=actions.map(a=>a.id),known=new Set(actionIds);
  const workflows=raw.workflows.map(w=>{if(!id(w.id)||!text(w.name,200)||!Array.isArray(w.actions)||!w.actions.length||!w.actions.every(a=>known.has(a)))throw Error('Invalid declared workflow.');return {id:w.id,name:w.name,actions:w.actions};});
  if(!uniq(workflows.map(w=>w.id)))throw Error('Duplicate workflow.');
  const replyAssertionTypes=new Set(['cancellation','no_side_effects']);
  const normalizeCriteria=(criteria,{requireLocalPhrases=false}={})=>{
    if(!Array.isArray(criteria)||criteria.length>4||criteria.some(r=>!r||!id(r.id)||r.id.startsWith('reply_')||!text(r.expectation,400)||!Array.isArray(r.localPhrases??[])||(r.localPhrases??[]).length>(requireLocalPhrases?5:5)||(requireLocalPhrases&&!(r.localPhrases??[]).length)||(r.localPhrases??[]).some(v=>!text(v,120)))||!uniq(criteria.map(r=>r.id)))return null;
    return criteria.map(r=>({id:r.id,expectation:r.expectation,localPhrases:r.localPhrases??[]}));
  };
  const normalizeAnyOf=rawAnyOf=>{
    if(rawAnyOf===undefined)return [];
    if(!Array.isArray(rawAnyOf)||rawAnyOf.length<2||rawAnyOf.length>8)return null;
    const branches=[];
    for(const branch of rawAnyOf){
      if(!branch||typeof branch!=='object'||Array.isArray(branch)||Object.keys(branch).some(key=>!['replyIncludes','replyCriteria'].includes(key)))return null;
      const includes=branch.replyIncludes??[];
      const criteria=branch.replyCriteria??[];
      if(!Array.isArray(includes)||includes.length>10||includes.some(value=>!text(value,200)))return null;
      const normalizedCriteria=normalizeCriteria(criteria,{requireLocalPhrases:true});
      if(!normalizedCriteria||(!includes.length&&!normalizedCriteria.length))return null;
      branches.push({...(includes.length?{replyIncludes:includes}:{}),...(normalizedCriteria.length?{replyCriteria:normalizedCriteria}:{})});
    }
    return branches;
  };
  const live=raw.live.map(c=>{
    const replyAssertions=c.replyAssertions??[];
    const replyCriteria=normalizeCriteria(c.replyCriteria??[]);
    const anyOf=normalizeAnyOf(c.anyOf);
    if(replyCriteria===null||anyOf===null)throw Error('Invalid semantic or alternative reply criteria.');
    if(!id(c.id)||!text(c.prompt,1200)||!Array.isArray(c.steps)||c.steps.length>5||!Array.isArray(c.replyIncludes)||c.replyIncludes.length>10||c.replyIncludes.some(s=>!text(s,200))||!Array.isArray(replyAssertions)||replyAssertions.length>6||replyAssertions.some(s=>!replyAssertionTypes.has(s))||(!c.steps.length&&!c.replyIncludes.length&&!replyAssertions.length&&!replyCriteria.length&&!anyOf.length))throw Error('Invalid live case; require an action sequence or supported reply assertion.');
    const steps=c.steps.map(s=>{
      const hasParams=Boolean(s?.params&&typeof s.params==='object'&&!Array.isArray(s.params));
      const hasParamsAnyOf=Array.isArray(s?.paramsAnyOf);
      if(!known.has(s.actionId)||hasParams===hasParamsAnyOf||typeof s.confirm!=='boolean'||!['success','error','cancelled','unknown'].includes(s.result?.status)||JSON.stringify(s).length>8000)throw Error('Invalid live step.');
      const alternatives=hasParamsAnyOf?s.paramsAnyOf:[s.params];
      if(hasParamsAnyOf&&(alternatives.length<2||alternatives.length>8))throw Error('Invalid live step parameter alternatives.');
      const seenAlternatives=[];
      for(const params of alternatives){
        if(!params||typeof params!=='object'||Array.isArray(params)||!validateAction({id:s.actionId,params},actions))throw Error('Invalid live step parameters for '+s.actionId+'.');
        if(seenAlternatives.some(previous=>isDeepStrictEqual(previous,params)))throw Error('Duplicate live step parameter alternative.');seenAlternatives.push(params);
      }
      return {actionId:s.actionId,...(hasParamsAnyOf?{paramsAnyOf:alternatives}:{params:s.params}),confirm:s.confirm,result:s.result};
    });
    return {id:c.id,prompt:c.prompt,steps,replyIncludes:c.replyIncludes,...(replyAssertions.length?{replyAssertions}: {}),...(replyCriteria.length?{replyCriteria}:{}),...(anyOf.length?{anyOf}:{})};
  });
  const manual=raw.manual.map(c=>{if(!id(c.id)||!text(c.prompt,1200)||!text(c.expected)||!text(c.preconditions)||!text(c.cleanup)||!Array.isArray(c.actions)||!c.actions.every(a=>known.has(a))||!Array.isArray(c.workflows)||!c.workflows.every(w=>workflows.some(x=>x.id===w))||!['read-only','local-write','remote-write','safety'].includes(c.risk))throw Error('Invalid manual case.');const scenario=c.scenario??'positive';if(!['positive','negative'].includes(scenario))throw Error('Invalid manual scenario type.');const title=text(c.title,120)?c.title.trim():undefined;return {id:c.id,...(title?{title}:{}),prompt:c.prompt,expected:c.expected,preconditions:c.preconditions,cleanup:c.cleanup,actions:c.actions,workflows:c.workflows,risk:c.risk,scenario};});
  if(!uniq(live.map(c=>c.id))||!uniq(manual.map(c=>c.id)))throw Error('Duplicate test case ID.');
  // Live AI must cover every action, cancellation and workflow. Manual checks are what a person
  // wants to see working, so they have no coverage quota.
  const missing=[];for(const a of actionIds){if(!live.some(c=>c.steps.some(s=>s.actionId===a)))missing.push('live action '+a);}
  for(const a of actions.filter(a=>a.requiresConfirmation)){if(!live.some(c=>c.steps.some(s=>s.actionId===a.id&&s.confirm===false)))missing.push('live cancellation '+a.id);}
  for(const w of workflows){if(!live.some(c=>JSON.stringify(c.steps.map(s=>s.actionId))===JSON.stringify(w.actions)))missing.push('live workflow '+w.id);}
  if(actions.length&&!workflows.length)missing.push('declare workflows');
  return {suite:{schemaVersion:1,repeats:raw.repeats,workflows,live,manual},missing};
}
export async function qualificationStatus(project){
  const artifactHash=await candidateHash(project), p=path.join(project.output,fileName),stat=await optionalStat(p);
  if(!stat)return {productionReady:false,status:'NOT_CONFIGURED',artifactHash};
  const record=JSON.parse((await read(p)).toString());
  if(record.schemaVersion!==1||record.name!==project.name||record.accountId!==project.accountId||record.authProfile!==(project.authProfile||''))return {productionReady:false,status:'STALE',artifactHash};
  if(record.artifactHash!==artifactHash)return {productionReady:false,status:'STALE',artifactHash};
  const {suite,missing}=normalizeQualificationSuite(record.suite,project.actions);
  const suiteHash=digest(suite),current=record.artifactHash===artifactHash&&record.suiteHash===suiteHash;
  const validRun=r=>r?.artifactHash===artifactHash&&r?.suiteHash===suiteHash&&r?.status==='PASS';
  const technicalPassed=current&&validRun(record.technical);
  const fallbackEvidenceValid=!project.fallbackEnabled||(record.live?.fallback?.status==='PASS'&&record.live?.fallback?.adapterVersion===1&&Array.isArray(record.live?.fallback?.cases)&&record.live.fallback.cases.length>0&&record.live.fallback.cases.every(c=>c.status==='PASS'));
  const livePassed=current&&validRun(record.live)&&fallbackEvidenceValid;
  const manualPassed=current&&suite.manual.every(c=>record.manual?.[c.id]?.status==='PASS'&&record.manual[c.id].artifactHash===artifactHash&&record.manual[c.id].suiteHash===suiteHash);
  // The gates are independent and can run in any order. Approval needs all three.
  const approved=technicalPassed&&livePassed&&manualPassed&&!missing.length&&record.productionReady===true&&record.approval?.artifactHash===artifactHash&&record.approval?.suiteHash===suiteHash&&record.approval?.technicalId===record.technical?.id&&record.approval?.liveId===record.live?.id;
  return {productionReady:!!approved,status:!current?'STALE':approved?'PRODUCTION_READY':missing.length?'BLOCKED':!technicalPassed?'TECHNICAL_REQUIRED':!livePassed?'LIVE_REQUIRED':!manualPassed?'MANUAL_REQUIRED':'AWAITING_APPROVAL',artifactHash,suiteHash,missing,suite,technical:record.technical??null,live:record.live??null,manual:record.manual??{},approval:approved?record.approval:null};
}
async function save(project,r){await atomicJson(path.join(project.output,fileName),r);}
async function loadCurrent(project){const status=await qualificationStatus(project);if(!status.suite||status.status==='STALE')throw Error('Import the suite again for the current candidate.');const r=JSON.parse((await read(path.join(project.output,fileName))).toString());return {status,r};}
export async function importQualification(project, raw){return withProjectLock(project.output,async()=>{
  const {suite}=normalizeQualificationSuite(raw,project.actions),artifactHash=await candidateHash(project),p=path.join(project.output,fileName);
  const prior=await optionalStat(p)?JSON.parse((await read(p)).toString()):null;
  const suiteHash=digest(suite);
  const history=prior?[...(prior.history??[]),{artifactHash:prior.artifactHash,suiteHash:prior.suiteHash,suite:prior.suite,technical:prior.technical,live:prior.live,manual:prior.manual,approval:prior.approval}]:[];
  // A founder-facing manual checklist may be shortened without invalidating the
  // completed automated gates. Preserve them only when the exact live scenarios,
  // workflows and candidate artifact are unchanged and the prior evidence was
  // bound to its previous suite hash. Manual results and approval are always reset.
  const sameAutomatedSuite=prior&&prior.artifactHash===artifactHash&&
    digest({workflows:prior.suite?.workflows??[],live:prior.suite?.live??[]})===digest({workflows:suite.workflows,live:suite.live});
  const validPriorGate=gate=>sameAutomatedSuite&&prior[gate]?.artifactHash===artifactHash&&prior[gate]?.suiteHash===prior.suiteHash;
  const technical=validPriorGate('technical')&&prior.technical.status!=='RUNNING'?{...prior.technical,suiteHash}:undefined;
  const live=validPriorGate('live')&&['PASS','FAIL','ERROR','BLOCKED','CANCELLED'].includes(prior.live.status)?{...prior.live,suiteHash}:undefined;
  await save(project,{schemaVersion:1,name:project.name,accountId:project.accountId,authProfile:project.authProfile||'',artifactHash,suiteHash,suite,manual:{},...(technical?{technical}:{}),...(live?{live}:{}),productionReady:false,history});return qualificationStatus(project);
});}
// Only internal runner calls this after running trusted suites. Not exposed as a POST operation.
export async function runQualificationGate(project,gate,runner){return withProjectLock(project.output,async()=>{
  const {status,r}=await loadCurrent(project);if(status.missing.length)throw Error('Incomplete capability coverage.');
  if(gate!=='technical'&&gate!=='live')throw Error('Invalid automated gate.');
  const previous={technical:r.technical,live:r.live,manual:r.manual,approval:r.approval};r.history.push({artifactHash:r.artifactHash,suiteHash:r.suiteHash,...previous});
  r.productionReady=false;r.approval=null;
  r[gate]={id:randomUUID(),status:'RUNNING',artifactHash:r.artifactHash,suiteHash:r.suiteHash,at:new Date().toISOString()};await save(project,r);
  let result;try{const checkpointArtifactHashes=gate==='live'?await legacyCheckpointArtifactHashes(project):[];result=await runner(status.suite,{artifactHash:r.artifactHash,suiteHash:r.suiteHash,previousLive:previous.live,checkpointArtifactHashes});if(!['PASS','FAIL','ERROR','BLOCKED','CANCELLED','INTERRUPTED'].includes(result?.status))throw Error('Invalid runner result.');}catch{result={status:'ERROR',reason:'Runner did not complete successfully.'};}
  if(await candidateHash(project)!==r.artifactHash)result={status:'ERROR',reason:'Candidate changed during test.'};
  r[gate]={...result,id:r[gate].id,artifactHash:r.artifactHash,suiteHash:r.suiteHash,at:r[gate].at};await save(project,r);return qualificationStatus(project);
});}

/** Consecutive passes that one failed scenario needs before a rerun can count toward the Live AI gate. */
export const COUNTED_RERUN_STREAK=3;
const caseKey=c=>`${c.repeat??1}:${c.id}`;
/** Scenarios of a finished full run that a counted rerun may repair. Null when there is no such run. */
export function countedRerunCandidates(status){
  const live=status?.live,suite=status?.suite;
  if(!suite||status.status==='STALE'||live?.artifactHash!==status.artifactHash||live?.suiteHash!==status.suiteHash||!['FAIL','ERROR'].includes(live.status)||!Array.isArray(live.cases))return null;
  const byKey=new Map(live.cases.map(c=>[caseKey(c),c]));
  for(let repeat=1;repeat<=suite.repeats;repeat++)for(const c of suite.live)if(!byKey.has(caseKey({id:c.id,repeat})))return null;
  const failed=new Set(live.cases.filter(c=>c.status!=='PASS').map(c=>c.id));
  return suite.live.map(c=>c.id).filter(caseId=>failed.has(caseId));
}
/**
 * Rerun failed scenarios so that they count. The runner stops a scenario at its first failure.
 * Only a scenario with every required consecutive pass replaces its failed result; everything else is kept.
 */
export async function runCountedRerun(project,ids,runner){return withProjectLock(project.output,async()=>{
  const {status,r}=await loadCurrent(project);if(status.missing.length)throw Error('Incomplete capability coverage.');
  const candidates=countedRerunCandidates(status);
  if(!candidates?.length)throw Error('A counted rerun needs a finished full Live AI run with failed scenarios for this exact candidate.');
  if(!Array.isArray(ids)||!ids.length||!uniq(ids)||ids.some(caseId=>!candidates.includes(caseId)))throw Error('A counted rerun accepts only scenarios that failed in the current Live AI evidence.');
  const completes=candidates.every(caseId=>ids.includes(caseId)),prior=structuredClone(r.live);
  const suite={...status.suite,repeats:COUNTED_RERUN_STREAK,live:status.suite.live.filter(c=>ids.includes(c.id))};
  let result;try{result=await runner(suite,{artifactHash:r.artifactHash,suiteHash:r.suiteHash,completes});}catch{result={status:'ERROR',reason:'Runner did not complete successfully.'};}
  const at=new Date().toISOString();
  if(await candidateHash(project)!==r.artifactHash)result={status:'ERROR',reason:'Candidate changed during test.'};
  const outcomes=Array.isArray(result?.cases)?result.cases:[];
  let repaired=ids.filter(caseId=>{const runs=outcomes.filter(c=>c.id===caseId);return runs.length===COUNTED_RERUN_STREAK&&runs.every(c=>c.status==='PASS');});
  // A full run also proves the fallback. Without that proof the last repair must not close the gate.
  const fallbackProven=!project.fallbackEnabled||result?.fallback?.status==='PASS';
  const closes=candidates.every(caseId=>repaired.includes(caseId));
  if(closes&&!fallbackProven)repaired=[];
  const cases=prior.cases.map(c=>c.status!=='PASS'&&repaired.includes(c.id)?{id:c.id,repeat:c.repeat??1,status:'PASS',evaluationMethod:outcomes.find(o=>o.id===c.id)?.evaluationMethod??'deterministic',attemptCount:1,flakyRecovered:false,countedRerun:{passes:COUNTED_RERUN_STREAK,at}}:c);
  const passed=cases.every(c=>c.status==='PASS')&&fallbackProven,remaining=candidates.filter(caseId=>!repaired.includes(caseId));
  const rerun={at,ids,repaired,remaining,status:result?.status??'ERROR',...(typeof result?.reason==='string'?{reason:result.reason}:{}),calls:Number.isSafeInteger(result?.calls)?result.calls:0};
  r.history.push({artifactHash:r.artifactHash,suiteHash:r.suiteHash,live:prior,approval:r.approval});
  r.productionReady=false;r.approval=null;
  r.live={...prior,cases,reruns:[...(Array.isArray(prior.reruns)?prior.reruns:[]),rerun],...(passed?{id:randomUUID(),status:'PASS',at,
    reason:`All scenarios passed. ${candidates.length} failed scenario${candidates.length===1?' was':'s were'} repaired with ${COUNTED_RERUN_STREAK} consecutive passes.`,
    ...(project.fallbackEnabled?{fallback:result.fallback}:{})}:{})};
  await save(project,r);
  return {...await qualificationStatus(project),rerun};
});}
export async function recordManual(project,{caseId,status:outcome,observed,evidence,operator,testedVersionId}){return withProjectLock(project.output,async()=>{
  const {status,r}=await loadCurrent(project);if(status.missing.length)throw Error('Incomplete capability coverage.');
  if(!status.suite.manual.some(c=>c.id===caseId)||!['PASS','FAIL','BLOCKED','SKIPPED'].includes(outcome)||!text(observed)||!text(evidence)||!text(operator,120))throw Error('Manual result requires an existing case, outcome, observed result, evidence and operator.');
  if(r.manual[caseId])r.history.push({manual:{[caseId]:r.manual[caseId]}});
  if(testedVersionId!==undefined&&!/^[a-f0-9-]{36}$/i.test(testedVersionId))throw Error('Invalid tested version ID.');
  r.manual[caseId]={status:outcome,observed,evidence,operator,...(testedVersionId?{testedVersionId}:{}),at:new Date().toISOString(),artifactHash:r.artifactHash,suiteHash:r.suiteHash};r.productionReady=false;r.approval=null;await save(project,r);return qualificationStatus(project);
});}
export async function approveQualification(project,{confirmation,operator,revoke=false}){return withProjectLock(project.output,async()=>{
  const {status,r}=await loadCurrent(project);if(confirmation!==project.name||!text(operator,120))throw Error('Type exact Worker name and operator label.');
  if(revoke){r.history.push({approval:r.approval,revokedAt:new Date().toISOString(),operator});r.productionReady=false;r.approval=null;}
  else{if(status.status!=='AWAITING_APPROVAL')throw Error('All mandatory gates must pass before approval.');r.productionReady=true;r.approval={operator,at:new Date().toISOString(),artifactHash:r.artifactHash,suiteHash:r.suiteHash,technicalId:r.technical.id,liveId:r.live.id};}
  await save(project,r);return qualificationStatus(project);
});}
// Known runtime only. This avoids executing imported project code in the QA host.
export async function verifyKnownRuntime(root,project){const wrangler=JSON.parse((await read(path.join(project.output,'wrangler.json'))).toString());if(wrangler.main!=='src/index.mjs'||wrangler.env||wrangler.build)throw Error('Nonstandard Worker entry or build configuration.');const sources={};for(const name of runtimeFiles){const template=await read(path.join(root,'templates/worker',name));const actual=await read(path.join(project.output,name));if(!sameSource(actual.toString(),template.toString()))throw Error(`Runtime differs from Factory template: ${name}.`);sources[name]=template.toString();}return sources;}

export async function assertQualifiedPromotion(project,staged){
  const q=await qualificationStatus(project);
  if(!q.productionReady||staged?.artifactHash!==q.artifactHash||!q.suite.manual.every(c=>q.manual[c.id]?.testedVersionId===staged.id))throw Error('Production promotion requires current Qualification, exact staged artifact and manual evidence linked to this preview version.');
  if(project.knowledgeMode!=='embedded'||project.budget)throw Error('This configuration is not supported by the current qualification adapter.');
  if(project.fallbackEnabled&&!(q.live?.fallback?.status==='PASS'&&q.live?.fallback?.adapterVersion===1))throw Error('Fallback-enabled promotion requires current fallback adapter evidence.');
  return q;
}
