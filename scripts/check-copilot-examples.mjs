/** Offline validation for the curated Copilot library; does not execute actions. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {normalizeActions} from '../templates/worker/src/action-contract.mjs';
import {normalizeExamples,assertExampleBudget} from '../templates/worker/src/examples.mjs';
import {exampleHash} from '../lib/runtime/examples.mjs';
import {falcoActions} from '../copilot/actions.manifest.js';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const QA='falco-qa/falco-studio-copilot-v2';
const normalizeText=s=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const draftActions=new Set(['studio.project.run_current','studio.project.delete_local','studio.test_lab.start']);
const workerPattern=/^falco-[a-z0-9](?:[a-z0-9-]{0,55}[a-z0-9])?$/;
const syntheticAccounts=new Set(['0123456789abcdef0123456789abcdef','fedcba9876543210fedcba9876543210','']);
export async function inspectCopilotExamples(root=ROOT,examplePath='copilot/examples.json'){
  const read=async p=>fs.readFile(path.join(root,p),'utf8');
  const [raw,caseJson,qaManifestJson,legacyJson,instructions,faq]=await Promise.all([
    read(examplePath),read(`${QA}/use-cases.json`),read(`${QA}/actions-manifest.json`),read('copilot/ACTIONS.json'),read('copilot/WORKER_INSTRUCTIONS.md'),read('copilot/WORKER_KNOWLEDGE.md')]);
  const actions=normalizeActions(falcoActions);
  assert.deepEqual(normalizeActions(JSON.parse(qaManifestJson).actions),actions,'QA manifest drift');
  assert.deepEqual(normalizeActions(JSON.parse(legacyJson)),actions,'Import manifest drift');
  const cases=JSON.parse(caseJson).useCases, library=normalizeExamples(raw,actions);
  assert.ok(cases.length>=18); assert.equal(library.examples.length,cases.length*5);
  assert.equal(library.enabled,true);assert.equal(library.maxRetrieved,3);assert.equal(library.contextBudgetTokens,2000);
  const seenPrompts=new Set(), heldOut=new Set(cases.map(c=>normalizeText(c.liveEvaluation.prompt)));
  const byCase=new Map(cases.map(c=>[c.id,[]]));
  for(const ex of library.examples){
    const label=ex.id;assert.ok(byCase.has(ex.useCaseId),`${label}: unknown use case`);byCase.get(ex.useCaseId).push(ex);
    const prompt=normalizeText(ex.user);assert.ok(!heldOut.has(prompt),`${label}: duplicates held-out prompt`);assert.ok(!seenPrompts.has(prompt),`${label}: duplicate demonstration prompt`);seenPrompts.add(prompt);
    assert.ok(ex.steps.length<=5,`${label}: exceeds protocol limit`);
    // Draft actions already exist in the manifest, but the library never proposes them.
    for(const [index,s] of ex.steps.entries()){
      assert.ok(!draftActions.has(s.action.id),`${label}: unapproved draft mutation`);
      if(s.result.status!=='success')assert.equal(index,ex.steps.length-1,`${label}: continues after failed/cancelled/unknown action`);
      const p=s.action.params,d=s.result.data??{};
      if(p.workerName)assert.match(p.workerName,workerPattern,`${label}: invalid Worker identity`);
      if(d.workerName)assert.match(d.workerName,workerPattern,`${label}: invalid result Worker identity`);
      if(p.workerName&&d.workerName)assert.equal(p.workerName,d.workerName,`${label}: result identity mismatch`);
      for(const a of [p.accountId,d.accountId,ex.context.selectedAccount])if(a!==undefined)assert.ok(syntheticAccounts.has(a),`${label}: non-synthetic account`);
      if(p.accountId&&d.accountId)assert.equal(p.accountId,d.accountId,`${label}: account mismatch`);
      if(s.action.id==='studio.worker.load'&&s.result.status==='success')assert.equal(d.remoteResourcesChanged,false,`${label}: import must not modify remote`);
    }
  }
  for(const c of cases){
    const entries=byCase.get(c.id);assert.equal(entries.length,5,`${c.id}: expected five examples`);
    assert.ok(entries.some(e=>e.stage==='clarification'),`${c.id}: missing ambiguity`);
    assert.ok(entries.some(e=>['failure','cancellation'].includes(e.stage)),`${c.id}: missing adverse outcome`);
    assert.ok(new Set(entries.map(e=>e.stage)).size>=3,`${c.id}: inadequate stage diversity`);
    if(c.status==='approved'){
      const canonical=c.workflow.steps.map(s=>s.actionId).join('|');
      assert.ok(entries.some(e=>e.steps.every(s=>s.result.status==='success')&&e.steps.map(s=>s.action.id).join('|')===canonical),`${c.id}: missing successful canonical action order`);
    }else{
      assert.equal(c.status,'draft');assert.ok(entries.some(e=>e.outcome==='cancelled'),`${c.id}: missing cancellation`);
      assert.ok(entries.some(e=>e.steps.length===0),`${c.id}: missing no-action boundary`);
    }
  }
  const usage=assertExampleBudget('embedded',{instructions,faq,actions},library);
  assertExampleBudget('kv',{instructions,faq,actions},library);
  return {library,cases,actions,usage,hash:exampleHash(library)};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{const fileIndex=process.argv.indexOf('--file');const examplePath=fileIndex>=0?process.argv[fileIndex+1]:'copilot/examples.json';if(!examplePath)throw new Error('Pass a file path after --file.');const r=await inspectCopilotExamples(ROOT,examplePath);console.log(JSON.stringify({file:examplePath,examples:r.library.examples.length,useCases:r.cases.length,approved:r.cases.filter(c=>c.status==='approved').length,draft:r.cases.filter(c=>c.status==='draft').length,libraryVersion:r.library.libraryVersion,sha256:r.hash,storage:r.usage},null,2));}
  catch(e){console.error('Copilot example validation:',e.message);process.exitCode=1;}
}
