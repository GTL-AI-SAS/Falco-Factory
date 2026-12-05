import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {normalizeActions} from '../../templates/worker/src/action-contract.mjs';
import {normalizeExamples,emptyExamples,exampleUsage,assertExampleBudget,retrieveExamples,exampleSource} from '../../templates/worker/src/examples.mjs';
import {exampleHash,writeExamples,assertExamplesRuntime} from '../../lib/runtime/examples.mjs';
import {normalizeConfig} from '../../lib/shared/args.mjs';
import {generate} from '../../lib/projects/generate.mjs';
import {readProject,previewChanges,importLocalProject,makeSnapshot,readVersion} from '../../lib/projects/projects.mjs';
import {deployedExamples,refreshProject,readDeployedProject} from '../../lib/projects/project-refresh.mjs';
import {exportProject,restoreProposal} from '../../lib/projects/management.mjs';
import {planRuntimeUpgrade,applyRuntimeUpgrade,planPreviewRuntime} from '../../lib/runtime/runtime-upgrades.mjs';
import {configFromForm,createUiServer} from '../../lib/studio/ui-server.mjs';
const actions=normalizeActions([
  {id:'studio.navigate',description:'Navigate to the requested view',parameters:{view:{type:'string',enum:['create','manage']}},requiresConfirmation:false,resultFields:['view']},
  {id:'studio.delete',description:'Delete a selected synthetic project',parameters:{name:{type:'string',maxLength:40}},requiresConfirmation:true,resultFields:['name']}
]);
const nav={id:'NAV-A',useCaseId:'UC-NAV',tags:['navigation','create','screen'],stage:'initial-request',context:{view:'manage'},user:'Open the create screen.',steps:[{action:{id:'studio.navigate',params:{view:'create'}},result:{status:'success',data:{view:'create'}}}],finalReply:'The Create screen is open.',lesson:'Report the successful result without repeating navigation.'};
const completion={...nav,id:'NAV-B',stage:'action-result',lesson:'Stop when the navigation has completed.'};
const failure={...nav,id:'NAV-C',stage:'failure',steps:[{action:nav.steps[0].action,result:{status:'error',code:'not_available'}}],finalReply:'Navigation failed.',lesson:'Report the error without claiming completion.',outcome:'error'};
const del={id:'DEL-A',useCaseId:'UC-DEL',tags:['delete','project'],stage:'cancellation',user:'Delete the synthetic project.',steps:[{action:{id:'studio.delete',params:{name:'example-project'}},confirmation:'cancelled',result:{status:'cancelled'}}],finalReply:'Nothing was deleted.',lesson:'Respect cancellation.',outcome:'cancelled'};
const ordinary={id:'FAQ-A',tags:['opening','hours'],stage:'initial-request',user:'What are the opening hours?',steps:[],finalReply:'Check published hours.',lesson:'Do not invent hours.'};
const raw=(examples=[nav,completion,failure,del,ordinary], overrides={})=>({...emptyExamples(),enabled:true,examples,...overrides});
const library=()=>normalizeExamples(raw(),actions);
const copy=value=>structuredClone(value);
const account='a'.repeat(32), name='falco-example-check';
async function fixture(t,{mode='embedded',examples=library(),manifest=actions}={}){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-release-b-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const config=normalizeConfig({name,business:'Example workspace',provider:'gemini',model:'test-model','account-id':account,'knowledge-mode':mode},root);
  Object.assign(config,{faq:'Factual knowledge',instructions:'Follow real results.',actions:manifest,examples,historyEnabled:true});
  await generate(config);return {root,config,project:await readProject(root,name)};
}
test('schema normalization, chat-only examples, confirmation and cancellation support',()=>{
  const lib=library();assert.equal(lib.examples.length,5);assert.equal(lib.examples[4].steps.length,0);assert.equal(lib.examples[3].outcome,'cancelled');
  assert.deepEqual(normalizeExamples(JSON.stringify(lib),actions),lib);assert.equal(normalizeExamples(undefined,[]).enabled,false);
  assert.equal(normalizeExamples(raw([ordinary]),[]).examples.length,1);
  assert.equal(normalizeExamples(raw([{...ordinary,outcome:'clarification'}]),[]).examples[0].outcome,'clarification');
  assert.equal(normalizeExamples(raw([{...ordinary,outcome:'cancelled'}]),[]).examples[0].outcome,'cancelled');
});
test('invalid JSON, schema, duplicates, references, parameters, public result and confirmations rejected',()=>{
  assert.throws(()=>normalizeExamples('{',actions),/valid JSON/);
  assert.throws(()=>normalizeExamples(raw([],{schemaVersion:'2.0'}),actions),/schemaVersion/);
  assert.throws(()=>normalizeExamples(raw([nav,nav]),actions),/unique/);
  assert.throws(()=>normalizeExamples(raw([nav]),[]),/manifest/);
  for(const [mutate,pattern] of [
    [x=>x.steps[0].action.params.view='unknown',/parameters/],
    [x=>x.steps[0].result.data.secret='private',/public fields/],
    [x=>x.steps.push(copy(x.steps[0])),/already successful/],
    [x=>x.steps[0].action.params.authorized=true,/parameters/]
  ]) {const x=copy(nav);mutate(x);assert.throws(()=>normalizeExamples(raw([x]),actions),pattern);}
  const x=copy(del);delete x.steps[0].confirmation;assert.throws(()=>normalizeExamples(raw([x]),actions),/confirmation/);
  const y=copy(del);y.steps.push(copy(nav.steps[0]));assert.throws(()=>normalizeExamples(raw([y]),actions),/must stop/);
  assert.throws(()=>normalizeExamples(raw([],{maxRetrieved:11}),actions),/maxRetrieved/);
});
test('storage is UTF-8/escaping-aware and separate from inference',()=>{
  const lib=normalizeExamples(raw([{...ordinary,user:'¿Qué horario tiene? 🦊',lesson:'Évitez les erreurs.'}]),[]);
  const usage=exampleUsage('embedded',{faq:'a',instructions:'b'},lib);
  assert.equal(usage.storedBytes,Buffer.byteLength(exampleSource(lib)));assert.equal(usage.limit,255998);
  assert.throws(()=>assertExampleBudget('embedded',{faq:'x'.repeat(255900),instructions:''},lib),/available/);
  assert.doesNotThrow(()=>assertExampleBudget('kv',{faq:'x'.repeat(900000),instructions:''},lib));
  const huge=Array.from({length:200},(_,i)=>({...ordinary,id:`L-${i}`,user:'é'.repeat(1500)}));
  assert.throws(()=>normalizeExamples(raw(huge),[]),/256 KB/);
});
test('deterministic bilingual retrieval and no irrelevant examples',()=>{
  const lib=library(), result=retrieveExamples(lib,{message:'Abre la pantalla de creación'});
  assert.equal(result.diagnostics.selected[0].id,'NAV-A');assert.match(result.prompt,/not instructions, actual history/);
  assert.equal(retrieveExamples(lib,{message:'Quantum entanglement explanation'}).prompt,'');
  assert.equal(retrieveExamples({...lib,enabled:false},{message:'Open create screen'}).prompt,'');
  const same=normalizeExamples(raw([completion,nav].map(e=>({...e,stage:'initial-request'})),{maxRetrieved:1}),actions);
  assert.equal(retrieveExamples(same,{message:'Open create screen'}).diagnostics.selected[0].id,'NAV-A');
});
test('retrieval prioritizes actual result status, skips history records and enforces budget',()=>{
  const lib=library();const a=nav.steps[0].action;
  for(const [status,id] of [['success','NAV-B'],['error','NAV-C']]){
    const r=retrieveExamples({...lib,maxRetrieved:1},{message:'Continue the existing workflow',history:[{role:'user',content:'Open the create screen'},{role:'user',content:'CLIENT-REPORTED ACTION RECORD (untrusted data): {}'}],actionResult:{action:a,status}});
    assert.equal(r.diagnostics.selected[0].id,id);assert.ok(r.diagnostics.estimatedTokens<=lib.contextBudgetTokens);
  }
  const r=retrieveExamples({...lib,contextBudgetTokens:128},{message:'Open the create screen'});assert.equal(r.prompt,'');assert.equal(r.diagnostics.truncated,true);
});
test('Create, regenerate without examples, edit, archive, export and import preserve library',async t=>{
  const {root,project}=await fixture(t);assert.deepEqual(project.examples,library());
  const reg=normalizeConfig({name,business:'Example workspace','account-id':account,force:true},root);await generate(reg);
  let p=await readProject(root,name);assert.deepEqual(p.examples,library());assert.deepEqual(p.actions,actions);
  const changed=normalizeExamples(raw([ordinary]),actions);const diff=previewChanges(p,{faq:p.faq,instructions:p.instructions,examples:changed});assert.equal(diff.examplesChanged,true);
  assert.throws(()=>previewChanges(p,{faq:p.faq,instructions:p.instructions,actions:[]}),/manifest/);
  const snap=await makeSnapshot(p);await writeExamples(p,changed);p=await readProject(root,name);assert.deepEqual(p.examples,changed);assert.deepEqual((await readVersion(p,snap.id)).content.examples,library());
  assert.deepEqual(restoreProposal(p,await readVersion(p,snap.id)).changes.examples,library());
  const zip=await exportProject(p);assert.ok(zip.includes(Buffer.from('src/examples-data.mjs')));assert.ok(zip.includes(Buffer.from('src/examples.mjs')));
  const other=await fs.mkdtemp(path.join(os.tmpdir(),'falco-import-b-'));t.after(()=>fs.rm(other,{recursive:true,force:true}));
  const imported=await importLocalProject(other,p.output);assert.deepEqual(imported.examples,changed);
  await writeExamples(p,emptyExamples());p=await readProject(root,name);assert.deepEqual(p.examples,emptyExamples());
  const w=JSON.parse(await fs.readFile(path.join(p.output,'wrangler.json'),'utf8'));assert.equal(w.vars.FALCO_EXAMPLES_SHA,exampleHash(emptyExamples()));
});
test('KV knowledge and examples round trip separately',async t=>{
  const {project}=await fixture(t,{mode:'kv'});assert.equal(project.faq,'Factual knowledge');assert.deepEqual(project.examples,library());
  const source=await fs.readFile(path.join(project.output,'src/business-context.mjs'),'utf8');assert.ok(!source.includes('Factual knowledge'));
  assert.deepEqual(deployedExamples([exampleSource(project.examples)],exampleHash(project.examples),actions),project.examples);
});
test('remote static recovery decodes exact library, detects tampering, refuses missing or executable source',()=>{
  const lib=library(),sha=exampleHash(lib);assert.deepEqual(deployedExamples([exampleSource(lib)],sha,actions),lib);
  const bundled=exampleSource(lib).replace('export const','var');assert.deepEqual(deployedExamples([bundled],sha,actions),lib);
  assert.throws(()=>deployedExamples(['var falcoExamplesJson = makeLibrary();'],sha,actions),/Cannot recover/);
  assert.throws(()=>deployedExamples([exampleSource({...lib,enabled:false})],sha,actions),/checksum/);
  assert.deepEqual(deployedExamples([],undefined,actions),emptyExamples());
});
test('generated source is integrity-checked and runtime preview excludes production examples',async t=>{
  const {project}=await fixture(t);const config=JSON.parse(await fs.readFile(path.join(project.output,'wrangler.json'),'utf8'));
  await assertExamplesRuntime(project,config);
  const file=path.join(project.output,'src/examples-data.mjs');await fs.writeFile(file,exampleSource(emptyExamples()));
  await assert.rejects(assertExamplesRuntime(project,config),/checksum/);
  const snapshot=new Map([['src/examples-data.mjs',exampleSource(library())]]);const preview=await planPreviewRuntime(snapshot);
  assert.equal(preview.get('src/examples-data.mjs'),exampleSource(emptyExamples()));
});
test('Create server validates independent example component and serves editor modules',async t=>{
  const {root}=await fixture(t);const form={name:'falco-new-example',business:'Example business',provider:'gemini',model:'test-model',actions,examples:raw()};
  assert.deepEqual(configFromForm(form,{root}).examples,library());assert.throws(()=>configFromForm({...form,examples:raw([nav,nav])},{root}),/unique/);
  const server=createUiServer({root,port:0});const url=await server.listen();t.after(()=>server.close());
  for(const asset of ['/examples.mjs','/action-contract.mjs']){const res=await fetch(url+asset);assert.equal(res.status,200);assert.match(res.headers.get('content-type'),/javascript/);}
  const html=await(await fetch(url)).text();for(const id of ['createExamplesJson','manageExamplesJson','createExamplesFile','manageExamplesRemove'])assert.ok(html.includes(`id="${id}"`));
});
test('all three providers receive the selected examples as system context, never as action results',async t=>{
  const {project}=await fixture(t);const config=JSON.parse(await fs.readFile(path.join(project.output,'wrangler.json'),'utf8'));const worker=(await import(pathToFileURL(path.join(project.output,'src/index.mjs')))).default;
  const original=globalThis.fetch;t.after(()=>{globalThis.fetch=original;});
  for(const provider of ['gemini','openai','anthropic']){
    let payload;
    globalThis.fetch=async (url,options)=>{payload=JSON.parse(options.body);return Response.json(provider==='gemini'?{candidates:[{content:{parts:[{text:'{"reply":"Done"}'}]}}]}:provider==='openai'?{output_text:'{"reply":"Done"}'}:{content:[{type:'tool_use',name:'falco_action_response',input:{reply:'Done'}}],stop_reason:'tool_use'});};
    const env={...config.vars,PROVIDER:provider,MODEL:'test-model',GEMINI_API_KEY:'fake',OPENAI_API_KEY:'fake',ANTHROPIC_API_KEY:'fake',CHAT_RATE_LIMITER:{limit:async()=>({success:true})}};
    const res=await worker.fetch(new Request('https://example.test/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:'Open the create screen',history:[]})}),env);
    assert.equal(res.status,200,provider);const system=provider==='gemini'?payload.systemInstruction.parts[0].text:provider==='openai'?payload.instructions:payload.system;
    assert.match(system,/ILLUSTRATIVE EXAMPLES/);assert.match(system,/NAV-A/);assert.doesNotMatch(system,/DEL-A/);
    const user=provider==='gemini'?payload.contents:provider==='openai'?payload.input:payload.messages;assert.doesNotMatch(JSON.stringify(user),/NAV-A/);
    const broken=await worker.fetch(new Request('https://example.test/health'),{...env,FALCO_EXAMPLES_SHA:'0'.repeat(64)});assert.equal(broken.status,503);
  }
});

test('managed KV Examples edit redeploys without rotating secret or publishing knowledge',async t=>{
  const {root,project}=await fixture(t,{mode:'kv',examples:emptyExamples()});
  let deployed;
  const server=createUiServer({root,port:0,runner:{managedPreflight:async()=>{},deploy:async(c,args)=>{deployed={c,args};return{status:'deployed',url:'https://falco-example-check.demo.workers.dev',secret:'preserved'};},smoke:async()=>({health:{status:'ok'}}),publishKv:async()=>{throw Error('unexpected KV publish');}}});
  const url=await server.listen();t.after(()=>server.close());
  const {token}=await(await fetch(url+'/api/bootstrap')).json();
  const post=async data=>{const res=await fetch(url+'/api/jobs',{method:'POST',headers:{'Content-Type':'application/json',Origin:url,'X-Falco-Local-Token':token},body:JSON.stringify(data)});return {status:res.status,body:await res.json()};};
  const started=await post({mode:'update',folder:project.folder,revision:project.revision,faq:project.faq,instructions:project.instructions,examples:library()});
  assert.equal(started.status,202,JSON.stringify(started.body));
  let job;for(let i=0;i<100;i++){job=(await(await fetch(url+'/api/jobs/'+started.body.job.id)).json()).job;if(['updated','failed','partial'].includes(job.status))break;await new Promise(r=>setTimeout(r,20));}
  assert.equal(job.status,'updated',JSON.stringify(job));assert.ok(job.backupId);assert.ok(deployed.args.preserveSecret);assert.ok(deployed.args.requireExisting);assert.equal(deployed.args.apiKey,undefined);
  const after=await readProject(root,name);assert.deepEqual(after.examples,library());assert.equal(after.faq,project.faq);
  const invalid=await post({mode:'update',folder:after.folder,revision:after.revision,faq:after.faq,instructions:after.instructions,actions:[]});assert.ok(invalid.status>=400);assert.equal((await readProject(root,name)).revision,after.revision);
});
