import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {inspectCopilotExamples} from '../scripts/check-copilot-examples.mjs';
import {retrieveExamples,exampleSource} from '../templates/worker/src/examples.mjs';
import {exampleHash} from '../lib/examples.mjs';
import {generate} from '../lib/generate.mjs';
import {normalizeConfig} from '../lib/args.mjs';
import {readProject} from '../lib/projects.mjs';
import {deployedExamples} from '../lib/project-refresh.mjs';

const data=inspectCopilotExamples();
test('curated Copilot examples validate with all canonical contracts and five demonstrations per use case',async()=>{
  const {library,cases,usage}=await data;
  assert.equal(library.examples.length,90);assert.equal(cases.length,18);
  assert.equal(usage.coverage,18);assert.ok(usage.remaining>0);
  assert.equal(library.examples.filter(e=>cases.find(c=>c.id===e.useCaseId).status==='draft').length,15);
  assert.ok(library.examples.some(e=>e.steps.length===5));
});
test('curated library retrieves relevant demonstrations for independent English and Spanish probes',async()=>{
  const {library}=await data;
  const {cases}=await data;
  const probes=['Switch to the workspace for Cloudflare profiles','Fill the Create form fields for a new worker with OpenAI and a business label','Which Wrangler profiles are available locally?','Verify account access and Workers read permissions','Muéstrame los proyectos locales','Inspect local project configuration and knowledge mode','Discover remote Falco workers in the selected account','Inspect remote worker runtime version and redacted bindings','Link the inspected Worker locally','Check whether the deployment has drifted','Review recent operation history and latest status','Generate local source for the current project without publishing','Delete the local project copy','Start isolated Test Lab preview','Import a remote Worker from the verified account','Review a local project including remote drift and operation history','From Connections open Create and configure a new Falco','Already in Create, prefill the current form'];
  assert.equal(probes.length,cases.length);
  for(const [i,message] of probes.entries()){
    const expected=cases[i].id;
    const r=retrieveExamples(library,{message});
    assert.ok(r.diagnostics.selected.some(s=>library.examples.find(e=>e.id===s.id).useCaseId===expected),message);
    assert.ok(r.diagnostics.selected.length<=3);assert.ok(r.diagnostics.estimatedTokens<=2000);
    assert.deepEqual(retrieveExamples(library,{message}).diagnostics.selected,r.diagnostics.selected);
  }
  assert.equal(retrieveExamples(library,{message:'Explain quantum entanglement'}).prompt,'');
  assert.equal(retrieveExamples({...library,enabled:false},{message:'Delete the local project copy'}).prompt,'');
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
test('full 90-example library generates and loads offline with checksum and static recovery',async t=>{
  const {library,actions}=await data;
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-release-c-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const name='falco-example-library-check';
  const config=normalizeConfig({name,business:'Synthetic offline test',provider:'gemini',model:'synthetic-model'},root);
  Object.assign(config,{instructions:await fs.readFile(new URL('../copilot/WORKER_INSTRUCTIONS.md',import.meta.url),'utf8'),faq:await fs.readFile(new URL('../copilot/WORKER_KNOWLEDGE.md',import.meta.url),'utf8'),actions,examples:library});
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
