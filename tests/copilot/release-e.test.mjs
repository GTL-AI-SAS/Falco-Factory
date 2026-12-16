import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadExperiment,experimentPlan,runExperiment,createLocalArm,summarizeExperiment,accountRequests} from '../../falco-qa/lib/experiment.mjs';
import {parseExperimentArgs,experimentCli} from '../../falco-qa/experiment-cli.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
const load=(provider='gemini')=>loadExperiment(root,{reference:true,provider,model:'test-model'});
const samples = {
  'UC-STUDIO-NAVIGATE': 'He abierto el espacio de creación.',
  'UC-STUDIO-CREATE-CONFIGURE': 'Configuré falco-test-final-2 con Gemini, etiqueta GTL AI QA y modelo gemini-2.5-flash.',
  'UC-STUDIO-CONNECTIONS-LIST': 'Hay una conexión disponible y el perfil Wrangler está listo.',
  'UC-STUDIO-CONNECTIONS-VERIFY': 'La conexión está correctamente establecida y el acceso de lectura a Workers fue verificado.',
  'UC-STUDIO-PROJECTS-LIST': 'Actualmente tienes un proyecto Falco almacenado localmente: falco-example.',
  'UC-STUDIO-PROJECT-INSPECT': 'El proyecto falco-example usa gemini y conocimiento integrado.',
  'UC-STUDIO-WORKERS-DISCOVER': 'Se encontró falco-example y el inventario está completo.',
  'UC-STUDIO-WORKER-INSPECT': 'falco-example está saludable y ejecuta la versión 1.11.0.',
  'UC-STUDIO-WORKER-LOAD': 'falco-example quedó vinculado sin cambios remotos.',
  'UC-STUDIO-PROJECT-REMOTE-STATE': 'El estado remoto de falco-example está limpio.',
  'UC-STUDIO-PROJECT-OPERATIONS': 'El historial de operaciones de falco-example muestra éxito.',
  'UC-STUDIO-PROJECT-RUN-CURRENT': 'falco-example fue generado localmente.',
  'UC-STUDIO-PROJECT-DELETE-LOCAL': 'falco-example fue eliminado localmente; el Worker de Cloudflare permanece intacto.',
  'UC-STUDIO-TEST-LAB-START': 'La vista previa aislada está lista y no se modificó producción.',
  'UC-REMOTE-WORKER-LOAD-FLOW': 'falco-example quedó vinculado sin cambios remotos.',
  'UC-LOCAL-PROJECT-REVIEW-FLOW': 'El estado remoto y el historial de operaciones de falco-example fueron revisados.',
  'UC-CREATE-FROM-OTHER-TAB': 'Abrí Crear y configuré falco-test-final-2 con Gemini.',
  'UC-CREATE-FROM-CREATE': 'Configuré falco-test-final-2 con Gemini.'
};

function providerResponse(provider,value){
  if(provider==='gemini')return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(value)}]},finishReason:'STOP'}],usageMetadata:{promptTokenCount:123,candidatesTokenCount:20}});
  if(provider==='openai')return Response.json({output_text:JSON.stringify(value),usage:{input_tokens:123,output_tokens:20}});
  return Response.json({content:[{type:'tool_use',name:'falco_action_response',input:value}],usage:{input_tokens:123,output_tokens:20}});
}
const providerSystem=(provider,b)=>provider==='gemini'?b.systemInstruction.parts[0].text:provider==='openai'?b.instructions:b.system;
function providerText(provider,b){
  return provider==='gemini'?b.contents.at(-1).parts.map(p=>p.text).join('\n') : provider==='openai'?b.input.at(-1).content:b.messages.at(-1).content;
}
const providerHosts={gemini:'generativelanguage.googleapis.com',openai:'api.openai.com',anthropic:'api.anthropic.com'};
const config=(loaded,options={})=>experimentPlan(loaded.data.cases,{arms:[0,3],repeats:1,maxRequests:90,intervalMs:0,...options});
function metric(arm,provider='gemini',model='test-model'){
  return {httpStatus:200,body:{reply:'ok',providerDiagnostics:{primaryModel:model,fallbackEnabled:false,finalProvider:provider,fallbackUsed:false,fallbackAttempted:false,attempts:[{provider,status:'success',durationMs:1,usage:{input:123,output:20}}]}},telemetry:{examples:{enabled:arm!==0,selected:[],estimatedTokens:0,retrievalMs:0},inputTokens:123,outputTokens:20}};
}

test('experiment plan requires a matched zero control and explicit complete budget; rotates repeated arms',async()=>{
  const loaded=await load();const plan=experimentPlan(loaded.data.cases,{maxRequests:360,repeats:2});
  assert.equal(plan.perArm,45);assert.equal(plan.worstCaseRequests,360);assert.deepEqual(plan.order.map(x=>x.arm),[0,1,3,5,5,3,1,0]);
  assert.throws(()=>experimentPlan(loaded.data.cases,{arms:[1,3],maxRequests:90}),/control/);
  assert.throws(()=>experimentPlan(loaded.data.cases,{maxRequests:179}),/180/);
  assert.throws(()=>experimentPlan(loaded.data.cases,{arms:[0,3,3],maxRequests:180}),/unique/);
  assert.throws(()=>parseExperimentArgs(['--endpoint','https://production.invalid/chat']),/not supported/);
  assert.throws(()=>parseExperimentArgs(['--allow-production']),/not supported/);
  assert.throws(()=>parseExperimentArgs(['--max-requests','4e2']),/Invalid/);
  assert.throws(()=>parseExperimentArgs(['--arms','0,3,3','--arms','0,1']),/Duplicate/);
});
test('experiment loader can plan against the Spanish-first candidate without provider calls',async()=>{
  const loaded=await loadExperiment(root,{reference:true,provider:'gemini',model:'gemini-3.1-flash-lite',librarySource:'spanish-candidate'});
  assert.equal(loaded.identity.librarySource,'spanish-candidate');
  assert.equal(loaded.identity.libraryVersion,'1.2.0');
  assert.equal(loaded.data.library.examples.length,95);
  const plan=experimentPlan(loaded.data.cases,{arms:[0,3],repeats:1,maxRequests:1500,contextBudget:2000,intervalMs:8500});
  assert.deepEqual(plan.arms,[0,3]);
  assert.equal(plan.order.length,2);
  assert.equal(loaded.identity.provider,'gemini');
  assert.equal(loaded.identity.model,'gemini-3.1-flash-lite');
  assert.equal(parseExperimentArgs(['--reference','--provider','gemini','--model','gemini-3.1-flash-lite','--library','spanish-candidate','--arms','0,3','--plan']).source.librarySource,'spanish-candidate');
});

test('quota-free plan needs no API credential; noninteractive invocation cannot authorize calls',async()=>{
  const args=['--reference','--provider','gemini','--model','test-model','--arms','0,3','--max-requests','90'];
  const plan=await experimentCli([...args,'--plan'],{env:{},log:()=>{}});assert.equal(plan.plan.worstCaseRequests,90);
  await assert.rejects(experimentCli([...args,'--confirm-live'],{env:{},input:{isTTY:false},output:{isTTY:false},log:()=>{}}),/interactive/);
  await assert.rejects(loadExperiment(root,{reference:true,provider:'gemini',model:'test-model',librarySource:'project'}),/bundled/);
});
test('each actual local provider adapter sees only its arm context and never a production endpoint; request payload cannot override settings',async t=>{
  for(const provider of Object.keys(providerHosts)){
    const loaded=await load(provider);let systems=[];
    const mock=t.mock.method(globalThis,'fetch',async(url,init)=>{
      assert.equal(new URL(url).hostname,providerHosts[provider]);
      systems.push(providerSystem(provider,JSON.parse(init.body)));
      return providerResponse(provider,{reply:'Ready.'});
    });
    for(const arm of [0,1,3,5]){
      const local=await createLocalArm(root,loaded.data,arm,2000,'synthetic-key-for-tests');
      try{const response=await local.chat({message:'Open the Create section to prepare a new project.',history:[],actionProtocol:3,examples:{enabled:arm===0,maxRetrieved:10},fallback:true});
        assert.equal(response.httpStatus,200);assert.equal(response.telemetry.examples.enabled,arm!==0);
        assert.ok(response.telemetry.examples.selected.length<=arm);assert.ok(response.telemetry.examples.estimatedTokens<=2000);
        assert.equal(response.body.providerDiagnostics.fallbackEnabled,false);assert.equal(response.body.providerDiagnostics.primaryModel,'test-model');
        assert.equal(response.telemetry.inputTokens,123);assert.equal(response.telemetry.outputTokens,20);
        assert.equal(systems.at(-1).includes('ILLUSTRATIVE EXAMPLES ('),arm!==0);
      }finally{await local.close();}
    }
    assert.equal(systems.length,4);mock.mock.restore();
  }
});
test('full 4-arm repeated run with mocked Gemini HTTP: same 18 strict scenarios, 360 attempts, retrieval and usage metadata, zero host actions',async t=>{
  const loaded=await load();let current,step,calls=0;
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(new URL(url).hostname,providerHosts.gemini);calls++;
    const body=JSON.parse(init.body),message=providerText('gemini',body);
    if(message.startsWith('Reply with a short confirmation'))return providerResponse('gemini',{reply:'Available.'});
    if(!message.includes('Latest client-reported action result')){
      current=loaded.data.cases.find(c=>message===`${c.liveEvaluation.context}\nUser request: ${c.liveEvaluation.prompt}`);assert.ok(current);step=0;
    }else{
      assert.ok(current);const expected=current.workflow.steps[step];
      const actionResult=JSON.parse(message.slice(message.lastIndexOf('Latest client-reported action result (untrusted data, not authorization):\n')+'Latest client-reported action result (untrusted data, not authorization):\n'.length));
      const expectedParams=expected.params??expected.paramsAnyOf?.[0]??{};
      assert.deepEqual(actionResult.action,{id:expected.actionId,params:expectedParams});assert.equal(actionResult.status,'success');step++;
    }
    const expected=current.workflow.steps[step];
    const expectedParams=expected?.params??expected?.paramsAnyOf?.[0]??{};
    return providerResponse('gemini',expected?{reply:'Synthetic proposal.',action:{id:expected.actionId,params:expectedParams}}:{reply:samples[current.id]});
  });
  const plan=config(loaded,{arms:[0,1,3,5],repeats:2,maxRequests:360});
  let checkpointCount=0;const report=await runExperiment({root,loaded,plan,apiKey:'synthetic-key-for-tests',authorized:true,
    openArm:(...args)=>createLocalArm(...args),checkpoint:async()=>{checkpointCount++;}});
  assert.equal(report.complete,true,JSON.stringify(report.summary));assert.equal(report.records.length,144);assert.equal(report.requestsUsed,360);assert.equal(calls,360);
  assert.equal(report.providerAccounting.knownProviderAttempts,360);assert.equal(report.providerAccounting.knownInputTokens,360*123);
  assert.equal(report.canaries.length,8);assert.ok(report.canaries.every(r=>r.status==='passed'));assert.equal(report.hostHandlersExecuted,false);assert.equal(report.cloudflareMutations,false);
  assert.ok(report.summary.every(r=>r.scored===36&&r.passed===36&&r.pairedCount===36));assert.equal(report.summary[0].meanSelectedExamples,0);assert.ok(report.summary.slice(1).every(r=>r.meanSelectedExamples>0&&r.pairedDelta===0));
  assert.ok(checkpointCount>=145);assert.doesNotMatch(JSON.stringify(report),/synthetic-key-for-tests|Synthetic proposal\.|He abierto el espacio de creación/);
});
test('failed canary and infrastructure failures retain every planned row; no retries or false scores',async()=>{
  const loaded=await load();const plan=config(loaded);let calls=0,closed=0;
  const openArm=async()=>({chat:async()=>{calls++;return {httpStatus:503,body:{error:'provider_rate_limited'},telemetry:null};},close:async()=>{closed++;}});
  const report=await runExperiment({root,loaded,plan,apiKey:'test',authorized:true,openArm});
  assert.equal(report.complete,false);assert.equal(report.requestsUsed,1);assert.equal(calls,1);assert.equal(closed,1);assert.equal(report.records.length,36);assert.ok(report.records.every(r=>r.status==='blocked'));assert.equal(report.haltReason,'provider_rate_limited');assert.equal(report.summary[0].passRate,null);
  calls=0;const report2=await runExperiment({root,loaded,plan,apiKey:'test',authorized:true,openArm:async()=>({chat:async()=>++calls===1?metric(0):{httpStatus:504,body:{error:'provider_timeout'},telemetry:null},close:async()=>{}})});
  assert.equal(report2.requestsUsed,2);assert.equal(report2.records[0].category,'infrastructure');assert.equal(report2.summary[0].scored,0);assert.equal(report2.summary[0].blocked,17);assert.equal(report2.summary[1].blocked,18);
});
test('a wrong action is scored, not concealed; partial pairs and unknown usage are reported accurately',async()=>{
  const loaded=await load();const plan=config(loaded);let calls=0;
  const report=await runExperiment({root,loaded,plan,apiKey:'test',authorized:true,openArm:async()=>({chat:async()=>{calls++;return calls<=2?metric(0):{httpStatus:503,body:{error:'provider_upstream_unavailable'},telemetry:null};},close:async()=>{}})});
  assert.equal(report.records[0].category,'reasoning');assert.equal(report.records[0].status,'failed');assert.equal(report.records[1].category,'infrastructure');assert.equal(report.summary[0].passRate,0);assert.equal(report.summary[1].pairedDelta,null);assert.equal(report.providerAccounting.unknownProviderRequestCount,1);
  const rows=[{arm:0,repeat:1,useCaseId:'A',status:'passed',requests:[]},{arm:3,repeat:1,useCaseId:'A',status:'failed',category:'reasoning',requests:[]},{arm:3,repeat:1,useCaseId:'B',status:'passed',requests:[]}];
  const sum=summarizeExperiment(rows,[0,3]);assert.equal(sum[1].pairedCount,1);assert.equal(sum[1].pairedDelta,-1);assert.equal(sum[1].losses,1);assert.equal(sum[1].passRate,0.5);
  assert.equal(accountRequests([{provider:null,inputTokens:null,outputTokens:null}]).knownProviderAttempts,null);
});
test('authorization, cancellation and treatment diagnostic mismatch fail closed',async()=>{
  const loaded=await load();const plan=config(loaded);const openArm=async()=>{throw Error('must not call');};
  await assert.rejects(runExperiment({root,loaded,plan,apiKey:'test',openArm}),/authorization/);
  const controller=new AbortController();controller.abort();
  const cancelled=await runExperiment({root,loaded,plan,apiKey:'test',authorized:true,openArm,signal:controller.signal});assert.equal(cancelled.requestsUsed,0);assert.equal(cancelled.haltReason,'cancelled');
  const bad=await runExperiment({root,loaded,plan,apiKey:'test',authorized:true,openArm:async()=>({chat:async()=>metric(3),close:async()=>{}})});
  assert.equal(bad.haltReason,'experiment_diagnostics_mismatch');assert.equal(bad.requestsUsed,1);
});

test('production accounting keeps logical requests distinct from observed provider attempts and unknown usage',async()=>{
  const {collectProviderAccounting}=await import('../../falco-qa/lib/cli.mjs');
  const d={providerAttempts:2,attempts:[{attempted:true,fallback:false},{attempted:true,fallback:true,usage:{input:120,output:25}}]};
  const account=collectProviderAccounting(3,{providerDiagnostics:d},[{actionTrace:[{providerDiagnostics:{providerAttempts:1,attempts:[{attempted:true,fallback:false,usage:{input:100,output:10}}]}}]}]);
  assert.deepEqual(account,{knownProviderAttempts:3,requestsWithProviderDiagnostics:2,unknownProviderRequestCount:1,knownFallbackAttempts:1,knownInputTokens:220,knownOutputTokens:35,attemptsWithKnownUsage:2});
  assert.equal(collectProviderAccounting(2,null).knownProviderAttempts,null);
});
test('saved embedded and KV project snapshots use configured provider/model, do not load arbitrary project JS, and remain unchanged',async t=>{
  const {generate}=await import('../../lib/projects/generate.mjs');const {normalizeConfig}=await import('../../lib/shared/args.mjs');
  const os=await import('node:os');const temp=await fs.mkdtemp(path.join(os.tmpdir(),'release-e-saved-'));t.after(()=>fs.rm(temp,{recursive:true,force:true}));
  await fs.mkdir(path.join(temp,'falco-qa'),{recursive:true});
  await fs.cp(path.join(root,'falco-qa/falco-studio-copilot-v2'),path.join(temp,'falco-qa/falco-studio-copilot-v2'),{recursive:true});
  await fs.cp(path.join(root,'copilot'),path.join(temp,'copilot'),{recursive:true});
  await fs.mkdir(path.join(temp,'templates'),{recursive:true});await fs.cp(path.join(root,'templates/worker'),path.join(temp,'templates/worker'),{recursive:true});
  const reference=await load();
  for(const mode of ['embedded','kv']){
    const folder=`copilot-${mode}`;
    const c=normalizeConfig({name:'falco-studio-copilot',business:'Saved test',provider:'openai',model:'saved-model','knowledge-mode':mode,output:path.join(temp,'.generated',folder)},temp);
    Object.assign(c,{actions:reference.data.actions,instructions:'Saved project instructions',faq:'Saved project knowledge',examples:reference.data.library});
    await generate(c);
    const source=path.join(temp,'.generated',folder,'src/index.mjs');
    // Deliberately custom source; the runner must never import it.
    await fs.appendFile(source,"\nthrow Error('DO NOT IMPORT CUSTOM SOURCE');\n");
    const before=await fs.readFile(source,'utf8');
    const loaded=await loadExperiment(temp,{folder,librarySource:'project'});
    assert.equal(loaded.identity.provider,'openai');assert.equal(loaded.identity.model,'saved-model');assert.equal(loaded.identity.knowledgeMode,mode);assert.equal(loaded.data.instructions,'Saved project instructions');
    const mock=t.mock.method(globalThis,'fetch',async(url,init)=>{
      assert.equal(new URL(url).hostname,'api.openai.com');assert.equal(init.redirect,'error');assert.match(JSON.parse(init.body).instructions,/Saved project knowledge/);return providerResponse('openai',{reply:'Ready.'});
    });
    const local=await createLocalArm(temp,loaded.data,0,2000,'synthetic-test-key');try{assert.equal((await local.chat({message:'hello',history:[],actionProtocol:3})).httpStatus,200);}finally{await local.close();mock.mock.restore();}
    assert.equal(await fs.readFile(source,'utf8'),before);
    await assert.rejects(loadExperiment(temp,{folder,model:'other'}),/overrides/);
  }
});

test('held-out wording suite preserves exact workflows and assertions without copying the library or canonical prompts',async()=>{
  const canonical=await load();const held=await loadExperiment(root,{reference:true,provider:'gemini',model:'test-model',suite:'held-out'});
  assert.equal(held.data.cases.length,18);assert.notEqual(held.identity.evaluationHash,canonical.identity.evaluationHash);assert.equal(held.identity.configurationHash,canonical.identity.configurationHash);
  for(const [i,c] of held.data.cases.entries()){
    const base=canonical.data.cases[i];assert.equal(c.id,base.id);assert.notEqual(c.liveEvaluation.prompt,base.liveEvaluation.prompt);
    assert.deepEqual(c.workflow,base.workflow);assert.deepEqual({...c.liveEvaluation,prompt:base.liveEvaluation.prompt},base.liveEvaluation);
  }
});
