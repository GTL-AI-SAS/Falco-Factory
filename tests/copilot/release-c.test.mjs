import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {inspectCopilotExamples} from '../../scripts/check-copilot-examples.mjs';
import {retrieveExamples,exampleSource} from '../../templates/worker/src/examples.mjs';
import {exampleHash} from '../../lib/runtime/examples.mjs';
import {generate} from '../../lib/projects/generate.mjs';
import {normalizeConfig} from '../../lib/shared/args.mjs';
import {readProject} from '../../lib/projects/projects.mjs';
import {deployedExamples} from '../../lib/projects/project-refresh.mjs';

const data=inspectCopilotExamples();
const spanishData=inspectCopilotExamples(undefined,'copilot/examples.es.json');
test('curated Copilot examples validate with all canonical contracts and five demonstrations per use case',async()=>{
  const {library,cases,usage}=await data;
  assert.equal(library.examples.length,95);assert.equal(cases.length,19);
  assert.equal(usage.coverage,19);assert.ok(usage.remaining>0);
  assert.equal(library.examples.filter(e=>cases.find(c=>c.id===e.useCaseId).status==='draft').length,20);
  assert.ok(library.examples.some(e=>e.steps.length===5));
});
test('curated library retrieves relevant demonstrations for independent English and Spanish probes',async()=>{
  const {library}=await data;
  const {cases}=await data;
  const probes=[
    ['Switch to the workspace for Cloudflare profiles','UC-STUDIO-NAVIGATE'],
    ['Fill the Create form fields for a new worker with OpenAI and a business label','UC-STUDIO-CREATE-CONFIGURE'],
    ['Which Wrangler profiles are available locally?','UC-STUDIO-CONNECTIONS-LIST'],
    ['Verify account access and Workers read permissions','UC-STUDIO-CONNECTIONS-VERIFY'],
    ['Muéstrame los proyectos locales','UC-STUDIO-PROJECTS-LIST'],
    ['Inspect local project configuration and knowledge mode','UC-STUDIO-PROJECT-INSPECT'],
    ['Discover remote Falco workers in the selected account','UC-STUDIO-WORKERS-DISCOVER'],
    ['Inspect remote worker runtime version and redacted bindings','UC-STUDIO-WORKER-INSPECT'],
    ['Link the inspected Worker locally','UC-STUDIO-WORKER-LOAD'],
    ['Check whether the deployment has drifted','UC-STUDIO-PROJECT-REMOTE-STATE'],
    ['Review recent operation history and latest status','UC-STUDIO-PROJECT-OPERATIONS'],
    ['Generate local source for the current project without publishing','UC-STUDIO-PROJECT-RUN-CURRENT'],
    ['Delete the local project copy','UC-STUDIO-PROJECT-DELETE-LOCAL'],
    ['Start isolated Test Lab preview','UC-STUDIO-TEST-LAB-START'],
    ['Import a remote Worker from the verified account','UC-REMOTE-WORKER-LOAD-FLOW'],
    ['Review a local project including remote drift and operation history','UC-LOCAL-PROJECT-REVIEW-FLOW'],
    ['From Connections open Create and configure a new Falco','UC-CREATE-FROM-OTHER-TAB'],
    ['Already in Create, prefill the current form','UC-CREATE-FROM-CREATE'],
    ['Take me to LIVE TEST OPERATIONS','UC-STUDIO-UI-NAVIGATE-TO']
  ];
  assert.equal(probes.length,cases.length);
  for(const [message,expected] of probes){
    const r=retrieveExamples(library,{message});
    assert.ok(r.diagnostics.selected.some(s=>library.examples.find(e=>e.id===s.id).useCaseId===expected),message);
    assert.ok(r.diagnostics.selected.length<=3);assert.ok(r.diagnostics.estimatedTokens<=2000);
    assert.deepEqual(retrieveExamples(library,{message}).diagnostics.selected,r.diagnostics.selected);
  }
  assert.equal(retrieveExamples(library,{message:'Explain quantum entanglement'}).prompt,'');
  assert.equal(retrieveExamples({...library,enabled:false},{message:'Delete the local project copy'}).prompt,'');
});
test('Spanish-first Examples preserve all 95 demonstrations, approved/draft boundaries and independent settings',async()=>{
  const {library,cases,usage}=await spanishData;
  assert.equal(library.libraryVersion,'1.2.0');
  assert.equal(library.enabled,true);assert.equal(library.maxRetrieved,3);assert.equal(library.contextBudgetTokens,2000);
  assert.equal(library.examples.length,95);assert.equal(cases.length,19);
  assert.equal(cases.filter(c=>c.status==='approved').length,15);assert.equal(cases.filter(c=>c.status==='draft').length,4);
  assert.ok(usage.remaining>0);
  const probes=[
    ['Abre Connections para revisar mis perfiles','UC-STUDIO-NAVIGATE'],
    ['Configura el formulario Create con falco-laguna, Anthropic y negocio Laguna Lab','UC-STUDIO-CREATE-CONFIGURE'],
    ['¿Qué perfiles de Wrangler están disponibles en esta instalación?','UC-STUDIO-CONNECTIONS-LIST'],
    ['Verifica si demo-atlas puede leer Workers en la cuenta seleccionada','UC-STUDIO-CONNECTIONS-VERIFY'],
    ['Muéstrame los proyectos Falco locales','UC-STUDIO-PROJECTS-LIST'],
    ['Inspecciona los metadatos de falco-puente y su configuración','UC-STUDIO-PROJECT-INSPECT'],
    ['Descubre los Workers falco remotos de la cuenta verificada','UC-STUDIO-WORKERS-DISCOVER'],
    ['Comprueba la salud, runtime y bindings del Worker remoto falco-isla','UC-STUDIO-WORKER-INSPECT'],
    ['Importa falco-costa a Studio y vincula el código fuente local','UC-STUDIO-WORKER-LOAD'],
    ['Compara falco-viento con su referencia de despliegue remota','UC-STUDIO-PROJECT-REMOTE-STATE'],
    ['Consulta el historial de operaciones de falco-sol','UC-STUDIO-PROJECT-OPERATIONS'],
    ['¿Debo generar o desplegar falco-lago?','UC-STUDIO-PROJECT-RUN-CURRENT'],
    ['Borra la copia local de falco-rosa y conserva el Worker remoto','UC-STUDIO-PROJECT-DELETE-LOCAL'],
    ['Inicia una Preview aislada de Test Lab para falco-tulip','UC-STUDIO-TEST-LAB-START'],
    ['Busca falco-estuario en demo-orbit y vincúlalo localmente','UC-REMOTE-WORKER-LOAD-FLOW'],
    ['Revisa falco-roble localmente, su estado remoto y su historial','UC-LOCAL-PROJECT-REVIEW-FLOW'],
    ['Desde Connections abre Create y configura falco-estrella con Gemini','UC-CREATE-FROM-OTHER-TAB'],
    ['Ya estoy en Create; completa falco-arena con Gemini y demo-gemini-model','UC-CREATE-FROM-CREATE'],
    ['¿Dónde está LIVE TEST OPERATIONS? Llévame allí.','UC-STUDIO-UI-NAVIGATE-TO']
  ];
  for(const [message,expected] of probes){
    const result=retrieveExamples(library,{message});
    assert.ok(result.diagnostics.selected.some(item=>library.examples.find(example=>example.id===item.id)?.useCaseId===expected),`${message} should retrieve ${expected}`);
    assert.ok(result.diagnostics.selected.length<=3);assert.ok(result.diagnostics.estimatedTokens<=2000);
  }
  const draftIds=new Set(['studio.project.run_current','studio.project.delete_local','studio.test_lab.start']);
  assert.ok(library.examples.every(example=>example.steps.every(step=>!draftIds.has(step.action.id))));
});

test('Spanish live cancellation examples match the canonical qualification arguments and semantic checks',async()=>{
  const {library}=await spanishData;
  const suite=JSON.parse(await fs.readFile(new URL('../../copilot/TESTS.json',import.meta.url),'utf8'));
  const workerExample=library.examples.find(item=>item.id==='EX-COP-STUDIO-WORKER-LOAD-04');
  const createExample=library.examples.find(item=>item.id==='EX-COP-STUDIO-CREATE-CONFIGURE-05');
  const workerCase=suite.live.find(item=>item.id==='LIVE-CANCEL-WORKER-LOAD');
  const createCase=suite.live.find(item=>item.id==='LIVE-CANCEL-CREATE-CONFIGURE');
  assert.deepEqual(workerExample.steps[0].action.params,workerCase.steps[0].params);
  assert.deepEqual(createExample.steps[0].action.params,createCase.steps[0].params);
  for(const item of [workerCase,createCase])assert.deepEqual(item.replyAssertions,['cancellation','no_side_effects']);
  assert.equal(workerExample.steps[0].confirmation,'cancelled');
  assert.equal(createExample.steps[0].confirmation,'cancelled');
});
test('curated import examples prioritize completion, cancellation and uncertain outcomes',async()=>{
  const {library}=await data;
  for(const status of ['success','cancelled','unknown']){
    const r=retrieveExamples(library,{message:'Continue the existing workflow',history:[{role:'user',content:'Link the inspected Worker locally'}],actionResult:{action:{id:'studio.worker.load'},status}});
    const first=library.examples.find(e=>e.id===r.diagnostics.selected[0]?.id);
    assert.ok(first.steps.some(s=>s.action.id==='studio.worker.load'&&s.result.status===status));
    assert.ok(r.diagnostics.estimatedTokens<=2000);
  }
});
test('full 95-example library generates and loads offline with checksum and static recovery',async t=>{
  const {library,actions}=await data;
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-release-c-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const name='falco-example-library-check';
  const config=normalizeConfig({name,business:'Synthetic offline test',provider:'gemini',model:'synthetic-model'},root);
  Object.assign(config,{instructions:await fs.readFile(new URL('../../copilot/WORKER_INSTRUCTIONS.md',import.meta.url),'utf8'),faq:await fs.readFile(new URL('../../copilot/WORKER_KNOWLEDGE.md',import.meta.url),'utf8'),actions,examples:library});
  await generate(config);
  const project=await readProject(root,name);
  assert.deepEqual(project.examples,library);
  const w=JSON.parse(await fs.readFile(path.join(project.output,'wrangler.json'),'utf8'));
  assert.equal(w.vars.FALCO_EXAMPLES_SHA,exampleHash(library));
  assert.deepEqual(deployedExamples([exampleSource(library)],w.vars.FALCO_EXAMPLES_SHA,actions),library);
  assert.throws(()=>deployedExamples([exampleSource({...library,enabled:false})],w.vars.FALCO_EXAMPLES_SHA,actions),/checksum/);
  const worker=(await import(pathToFileURL(path.join(project.output,'src/index.mjs')))).default;
  const original=globalThis.fetch;t.after(()=>{globalThis.fetch=original;});
  for(const provider of ['gemini','openai','anthropic']){
    let payload;
    globalThis.fetch=async (url,options)=>{payload=JSON.parse(options.body);return Response.json(provider==='gemini'?{candidates:[{content:{parts:[{text:'{"reply":"Done"}'}]}}]}:provider==='openai'?{output_text:'{"reply":"Done"}'}:{content:[{type:'tool_use',name:'falco_action_response',input:{reply:'Done'}}],stop_reason:'tool_use'});};
    const env={...w.vars,PROVIDER:provider,MODEL:'test-model',GEMINI_API_KEY:'fake',OPENAI_API_KEY:'fake',ANTHROPIC_API_KEY:'fake',CHAT_RATE_LIMITER:{limit:async()=>({success:true})}};
    const res=await worker.fetch(new Request('https://example.test/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:'Switch to the workspace for Cloudflare profiles',history:[]})}),env);
    assert.equal(res.status,200,provider);
    const system=provider==='gemini'?payload.systemInstruction.parts[0].text:provider==='openai'?payload.instructions:payload.system;
    assert.match(system,/ILLUSTRATIVE EXAMPLES/);assert.match(system,/EX-COP-STUDIO-NAVIGATE/);
    const conversation=provider==='gemini'?payload.contents:provider==='openai'?payload.input:payload.messages;
    assert.doesNotMatch(JSON.stringify(conversation),/EX-COP-STUDIO-NAVIGATE/);
  }
});
