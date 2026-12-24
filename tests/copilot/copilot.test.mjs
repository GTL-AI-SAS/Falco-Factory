import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createUiServer } from '../../lib/studio/ui-server.mjs';
import { createStudioCopilotHandlers } from '../../ui/copilot-actions.js';
import { falcoActions } from '../../copilot/actions.manifest.js';
import { falcoConfig, COPILOT_CHAT_ENDPOINT } from '../../copilot/config.js';
import { normalizeActions } from '../../frontend-kit-template/actions/action-contract.js';
import { createFalcoClient } from '../../frontend-kit-template/core/falco-client.js';
import { runSequentialActionWorkflow } from '../../frontend-kit-template/core/falco-workflow.js';
import { createActionController } from '../../frontend-kit-template/actions/action-controller.js';

const ACTIONS = normalizeActions(falcoActions);
const ACCOUNT = 'a'.repeat(32);
const UUID = '8c0d4e6c-9c92-4ef2-9a13-6c58d9a45a01';

async function withServer(t, runner = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'falco-copilot-'));
  const app = createUiServer({ port:0, root, runner });
  const base = await app.listen();
  const bootstrap = await (await fetch(`${base}/api/bootstrap`)).json();
  t.after(async () => { await app.close(); await fs.rm(root,{recursive:true,force:true}); });
  return {
    root, app, base, token:bootstrap.token,
    post(route, data, token = bootstrap.token) {
      return fetch(`${base}${route}`, { method:'POST', headers:{
        'Content-Type':'application/json', Origin:base, ...(token ? {'X-Falco-Local-Token':token} : {})
      }, body:JSON.stringify(data) });
    }
  };
}

test('Studio serves the embedded Copilot widget, manifest, config and handler modules', async t => {
  const env = await withServer(t);
  const page = await (await fetch(env.base)).text();
  assert.match(page,/id="sidebarCopilot"/);
  assert.match(page,/id="falcoCopilotMount"/);
  assert.match(page,/copilot\/widget\/falco-widget\.css/);
  for (const [route, marker, type] of [
    ['/copilot/widget/falco-widget.js','mountFalcoWidget','javascript'],
    ['/copilot/widget/falco-widget.html','data-falco-widget','text/html'],
    ['/copilot/widget/falco-widget.css','falco__panel','text/css'],
    ['/copilot/core/falco-client.js','createFalcoClient','javascript'],
    ['/copilot/core/falco-workflow.js','runSequentialActionWorkflow','javascript'],
    ['/copilot/actions/action-controller.js','createActionController','javascript'],
    ['/copilot/actions/action-contract.js','validateActionResult','javascript'],
    ['/copilot/actions/actions.manifest.js','studio.project.run_current','javascript'],
    ['/copilot/config/falco.config.js','falco-studio-copilot.gtl-ai.workers.dev','javascript'],
    ['/copilot-actions.js','createStudioCopilotHandlers','javascript'],
    ['/copilot-navigation.js','createCopilotUiNavigator','javascript'],
  ]) {
    const response = await fetch(env.base + route);
    assert.equal(response.status,200,route);
    assert.match(response.headers.get('content-type') || '',new RegExp(type));
    assert.match(await response.text(),new RegExp(marker.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')),route);
  }
  assert.equal(falcoConfig.endpoint,COPILOT_CHAT_ENDPOINT);
  assert.equal(ACTIONS.length,16);
  const inspectAction=ACTIONS.find(item=>item.id==='studio.worker.inspect');
  assert.equal(inspectAction.description,'Inspeccionar Worker sin secretos.');
  assert.deepEqual(inspectAction.resultFields,['workerName','healthStatus','healthHttpStatus','healthBodyStatus','runtimeVersion','activeVersion','endpoint','bindingsSummary']);
  const loadAction=ACTIONS.find(item=>item.id==='studio.worker.load');
  assert.equal(loadAction.description,'Vincular localmente; no modifica Cloudflare.');
  const uiNavigationAction=ACTIONS.find(item=>item.id==='studio.ui.navigate_to');
  assert.equal(uiNavigationAction.requiresConfirmation,false);
  assert.deepEqual(Object.keys(uiNavigationAction.parameters),['target','scope','expand']);
  const workerManifest = JSON.parse(await fs.readFile(new URL('../../copilot/ACTIONS_MANIFEST.json', import.meta.url), 'utf8'));
  assert.equal(workerManifest.worker,'falco-studio-copilot');
  assert.equal(workerManifest.endpoint,COPILOT_CHAT_ENDPOINT);
  assert.equal(workerManifest.actionProtocolVersion,3);
  assert.deepEqual(normalizeActions(workerManifest.actions),ACTIONS, 'Worker JSON and embedded JavaScript action manifests must remain synchronized.');
  const importReadyActions = JSON.parse(await fs.readFile(new URL('../../copilot/ACTIONS.json', import.meta.url), 'utf8'));
  assert.deepEqual(normalizeActions(importReadyActions), ACTIONS, 'Import-ready Actions.json must be generated from the canonical JavaScript manifest.');
  const qaManifest = JSON.parse(await fs.readFile(new URL('../../samy-qa/falco-studio-copilot-v2/actions-manifest.json', import.meta.url), 'utf8'));
  assert.equal(qaManifest.worker,'falco-studio-copilot');
  assert.equal(qaManifest.endpoint,COPILOT_CHAT_ENDPOINT);
  assert.deepEqual(normalizeActions(qaManifest.actions), ACTIONS, 'Per-Falco QA snapshot must match the canonical action contract.');
  assert.ok(Buffer.byteLength(JSON.stringify(ACTIONS)) <= 4800, 'Copilot Actions manifest must remain within the 4.8 KB budget.');
  assert.equal(falcoConfig.actionProtocol,3);
  assert.equal(falcoConfig.maxWorkflowSteps,5);
});

test('Spanish-first Copilot presentation is localized while preserving protocol and proxy boundaries', async () => {
  assert.equal(falcoConfig.assistantName,'Falco Studio Copilot');
  assert.equal(falcoConfig.panelLabel,'Asistente de chat');
  assert.equal(falcoConfig.hintText,'Pregunta lo que necesites');
  assert.equal(falcoConfig.closeLabel,'Cerrar chat');
  assert.equal(falcoConfig.inputLabel,'Tu mensaje');
  assert.equal(falcoConfig.sendLabel,'Enviar');
  assert.match(falcoConfig.welcomeMessage,/Soy Falco Copilot, el asistente de Samy Studio/);
  assert.match(falcoConfig.placeholder,/Pregunta por tus proyectos/);
  assert.equal(falcoConfig.timeoutMs,60000);
  assert.equal(falcoConfig.actionTimeoutMs,120000);
  assert.equal(falcoConfig.actionProtocol,3);
  assert.equal(falcoConfig.maxWorkflowSteps,5);
  assert.deepEqual(ACTIONS.map(action => action.description),[
    'Cambiar vista Create/Manage/Connections.',
    'Localizar y desplazar Studio a una sección.',
    'Listar perfiles Wrangler.',
    'Verificar conexión y lectura de Workers.',
    'Listar proyectos locales.',
    'Leer metadatos de un proyecto local.',
    'Abrir un proyecto local en Gestionar.',
    'Buscar Workers falco-* en una cuenta.',
    'Inspeccionar Worker sin secretos.',
    'Vincular localmente; no modifica Cloudflare.',
    'Comparar estado remoto/local.',
    'Consultar historial local.',
    'Completar formulario Crear; no genera ni despliega.',
    'Generar, desplegar o actualizar proyecto.',
    'Eliminar copia local; conserva Worker remoto.',
    'Iniciar Preview aislada; puede usar cuota.'
  ]);
  const app = await fs.readFile(new URL('../../ui/app.js',import.meta.url),'utf8');
  const widget = await fs.readFile(new URL('../../frontend-kit-template/widget/falco-widget.js',import.meta.url),'utf8');
  const html = await fs.readFile(new URL('../../frontend-kit-template/widget/falco-widget.html',import.meta.url),'utf8');
  const knowledge = await fs.readFile(new URL('../../copilot/WORKER_KNOWLEDGE.md',import.meta.url),'utf8');
  const instructions = await fs.readFile(new URL('../../copilot/WORKER_INSTRUCTIONS.md',import.meta.url),'utf8');
  assert.match(knowledge,/Esta configuración corresponde al Worker `falco-studio-copilot`/);
  assert.doesNotMatch(knowledge,/Worker independiente `falco-studio-copilot-v2`/);
  assert.match(instructions,/Responde en español por defecto/);
  assert.match(app,/new URL\('\/api\/copilot\/chat', location\.href\)/);
  assert.match(app,/headers\.set\('X-Falco-Local-Token', token\)/);
  assert.match(app,/actionProtocol:3/);
  assert.match(app,/maxWorkflowSteps:5/);
  assert.match(widget,/config\.panelLabel/);
  assert.match(widget,/config\.continuingWorkflowMessage/);
  assert.match(html,/data-falco-hint/);
});

test('Copilot proxy is local-token protected and forwards only bounded chat to the fixed Worker endpoint', async t => {
  const calls = [];
  const spec = ACTIONS.find(action => action.id === 'studio.navigate');
  const action = { id:'studio.navigate', params:{view:'manage'} };
  const runner = { chatFetch: async (url, options) => {
    calls.push({url,options});
    return Response.json({reply:'Opening Manage.',action,actionRequestId:UUID,actionDefinition:spec});
  }};
  const env = await withServer(t,runner);
  const unauthorized = await env.post('/api/copilot/chat',{message:'Hello',history:[],actionProtocol:2},'');
  assert.equal(unauthorized.status,403);
  assert.equal(calls.length,0);

  const response = await env.post('/api/copilot/chat',{message:'Open Manage',history:[{role:'user',content:'Earlier'}],actionProtocol:2});
  assert.equal(response.status,200);
  const body = await response.json();
  assert.equal(body.reply,'Opening Manage.');
  assert.deepEqual(body.action,action);
  assert.equal(body.actionRequestId,UUID);
  assert.deepEqual(body.actionDefinition,spec);
  assert.equal(calls.length,1);
  assert.equal(calls[0].url,COPILOT_CHAT_ENDPOINT);
  assert.equal(calls[0].options.method,'POST');
  assert.equal(calls[0].options.headers.Origin,undefined);
  assert.equal(calls[0].options.headers['X-Falco-Local-Token'],undefined);
  const forwarded = JSON.parse(calls[0].options.body);
  assert.deepEqual(forwarded,{message:'Open Manage',history:[{role:'user',content:'Earlier'}],actionProtocol:2});
});


test('Copilot proxy negotiates protocol v3 from Worker health and downgrades safely for older Workers', async t => {
  for (const [workerProtocol, expectedProtocol] of [[3,3],[2,2]]) {
    let forwarded;
    const runner = {
      copilotProtocolFetcher: async url => { assert.equal(url, 'https://falco-studio-copilot.gtl-ai.workers.dev/health'); return Response.json({ actionProtocolVersion: workerProtocol }); },
      chatFetch: async (_url, options) => { forwarded = JSON.parse(options.body); return Response.json({ reply: 'Ready.' }); }
    };
    const env = await withServer(t, runner);
    const response = await env.post('/api/copilot/chat', { message:'Continue the workflow.', history:[], actionProtocol:3 });
    assert.equal(response.status,200);
    assert.equal(forwarded.actionProtocol,expectedProtocol);
  }
});

test('Copilot proxy validates action results and sanitizes upstream errors', async t => {
  let forwarded = null;
  const runner = { chatFetch: async (_url, options) => {
    forwarded = JSON.parse(options.body);
    return Response.json({error:'provider_auth_failed',message:'Authorization: Bearer extremely-private-value',requestId:UUID,retryable:false},{status:503});
  }};
  const env = await withServer(t,runner);
  const invalid = await env.post('/api/copilot/chat',{message:'Continue',history:[],actionProtocol:2,actionResult:{status:'success'}});
  assert.equal(invalid.status,400);
  assert.equal(forwarded,null);

  const validResult = {requestId:UUID,action:{id:'studio.navigate',params:{view:'manage'}},status:'success',data:{view:'manage'},message:'Navigation complete.'};
  const response = await env.post('/api/copilot/chat',{message:'Explain that result',history:[],actionProtocol:2,actionResult:validResult});
  assert.equal(response.status,503);
  const body = await response.json();
  assert.equal(body.error,'provider_auth_failed');
  assert.equal(body.retryable,false);
  assert.equal(body.requestId,UUID);
  assert.doesNotMatch(JSON.stringify(body),/extremely-private-value/);
  assert.match(body.message,/local Studio diagnostics/);
  assert.deepEqual(forwarded.actionResult,validResult);
});

test('Copilot proxy rejects unknown request fields and invalid action proposals', async t => {
  let calls=0;
  const runner={chatFetch:async()=>{calls++;return Response.json({reply:'No action.',action:{id:'studio.worker.delete_remote',params:{}},actionRequestId:UUID,actionDefinition:{id:'studio.worker.delete_remote'}});}};
  const env=await withServer(t,runner);
  const extra=await env.post('/api/copilot/chat',{message:'Hello',history:[],actionProtocol:2,endpoint:'https://evil.invalid'});
  assert.equal(extra.status,400);
  assert.equal(calls,0);
  const invalid=await env.post('/api/copilot/chat',{message:'Delete remote',history:[],actionProtocol:2});
  assert.equal(invalid.status,502);
  const firstStep=await invalid.json();
  assert.equal(firstStep.error,'invalid_action_proposal');
  assert.equal(firstStep.message,'The Copilot proposal was rejected before execution. No new Studio action was performed.');
  const priorSuccess={requestId:UUID,action:{id:'studio.navigate',params:{view:'manage'}},status:'success',data:{view:'manage'}};
  const continuation=await env.post('/api/copilot/chat',{message:'Continue',history:[],actionProtocol:2,actionResult:priorSuccess});
  assert.equal(continuation.status,502);
  const continuationBody=await continuation.json();
  assert.equal(continuationBody.error,'invalid_action_proposal');
  assert.equal(continuationBody.message,'The Copilot proposal was rejected before execution. The previous successful Studio action remains complete.');
  assert.equal(calls,2);
});



test('Copilot proxy forwards workflow correlation metadata and returns redacted per-attempt diagnostics',async t=>{
  let forwarded;
  const runner={chatFetch:async(_url,options)=>{
    forwarded=JSON.parse(options.body);
    return Response.json({reply:'Continuation completed.',providerDiagnostics:{
      requestId:UUID,workflowId:UUID,actionRequestId:UUID,step:2,primaryProvider:'gemini',primaryModel:'gemini-primary',
      finalProvider:'openai',fallbackEnabled:true,fallbackCount:2,fallbackAttempted:true,fallbackUsed:true,totalDurationMs:900,
      attempts:[
        {attemptId:UUID,provider:'gemini',model:'gemini-primary',fallback:false,tier:0,status:'failure',
          errorCode:'provider_timeout',retryable:true,durationMs:500,requestId:UUID,workflowId:UUID,actionRequestId:UUID,step:2},
        {attemptId:UUID,provider:'openai',model:'gpt-fallback',fallback:true,tier:1,status:'success',
          retryable:false,durationMs:400,usage:{input:12,output:4},apiKey:'do-not-return'}
      ],apiKey:'do-not-return'
    }});
  }};
  const env=await withServer(t,runner);
  const response=await env.post('/api/copilot/chat',{message:'Continue',history:[],actionProtocol:3,workflowId:UUID,workflowStep:2,
    actionResult:{requestId:UUID,action:{id:'studio.navigate',params:{view:'manage'}},status:'success',data:{view:'manage'}}});
  assert.equal(response.status,200);
  assert.equal(forwarded.workflowId,UUID);
  assert.equal(forwarded.workflowStep,2);
  const body=await response.json();
  assert.equal(body.providerDiagnostics.attempts.length,2);
  assert.equal(body.providerDiagnostics.attempts[0].errorCode,'provider_timeout');
  assert.equal(body.providerDiagnostics.attempts[1].provider,'openai');
  assert.doesNotMatch(JSON.stringify(body),/do-not-return|apiKey/);
});

test('Copilot proxy performs at most one safe model-only repair for an invalid proposal and never executes it',async t=>{
  const calls=[];
  const spec=ACTIONS.find(action=>action.id==='studio.navigate');
  const runner={chatFetch:async(_url,options)=>{
    const payload=JSON.parse(options.body);calls.push(payload);
    const repair=payload.message.includes('Local Studio validation rejected');
    const action=repair?{id:'studio.navigate',params:{view:'manage'}}:{id:'studio.navigate',params:{view:'invalid'}};
    return Response.json({reply:'I can open Manage.',action,actionRequestId:UUID,actionDefinition:spec});
  }};
  const env=await withServer(t,runner);
  const response=await env.post('/api/copilot/chat',{message:'Open Manage',history:[],actionProtocol:3,workflowId:UUID,workflowStep:1});
  assert.equal(response.status,200);
  const body=await response.json();
  assert.deepEqual(body.action,{id:'studio.navigate',params:{view:'manage'}});
  assert.equal(calls.length,2);
  assert.equal(calls[0].workflowId,UUID);
  assert.equal(calls[1].workflowId,UUID);
  assert.match(calls[1].message,/parameter_values_invalid/);
  assert.equal(body.diagnostics.repairAttempted,true);
  assert.equal(body.diagnostics.repairSucceeded,true);
});



test('Worker load preserves known HTTP rejections and leaves transport failures unknown',async()=>{
  const known=createStudioCopilotHandlers({api:async()=>{throw Object.assign(new Error('The remote source is unsupported; no resource was changed.'),{httpStatus:409,code:'source_unavailable'});},
    getSelectedCloudflareContext:()=>({accountId:ACCOUNT,authProfile:'legacy'})});
  const rejected=await known['studio.worker.load']({workerName:'falco-load-test'});
  assert.equal(rejected.ok,false);
  assert.equal(rejected.code,'source_unavailable');
  assert.match(rejected.message,/unsupported/);

  const uncertain=createStudioCopilotHandlers({api:async()=>{throw Object.assign(new Error('Network unavailable.'),{httpStatus:503});},
    getSelectedCloudflareContext:()=>({accountId:ACCOUNT,authProfile:'legacy'})});
  await assert.rejects(uncertain['studio.worker.load']({workerName:'falco-load-test'}),/Network unavailable/);
});

test('all exported Copilot actions have a deterministic local Studio handler', () => {
  const handlers=createStudioCopilotHandlers({api:async()=>({})});
  assert.deepEqual(Object.keys(handlers).sort(),ACTIONS.map(action=>action.id).sort());
});


test('v2 Create configuration action forwards optional business/model and reports remaining form requirements', async () => {
  let configured;
  const handlers = createStudioCopilotHandlers({
    api: async () => ({}),
    configureCreate: params => { configured = params; return { ok:true, data:{
      workerName:params.workerName, provider:params.provider, business:params.business,
      businessRequired:false, modelRequired:true, providerKeyRequired:true,
      configuredFields:['workerName','provider','business']
    }, message:'The Create form was populated. No files were generated and nothing was deployed.' }; }
  });
  const spec = ACTIONS.find(action => action.id === 'studio.create.configure');
  assert.equal(spec.requiresConfirmation,true);
  assert.ok(spec.parameters.business && spec.parameters.model, 'v2 contract exposes the optional business and model fields.');
  const params = { workerName:'falco-test-final-2', provider:'gemini', business:'GTL AI QA', model:'gemini-2.5-flash' };
  const result = await handlers['studio.create.configure'](params);
  assert.equal(result.ok,true);
  assert.deepEqual(configured,params);
  assert.equal(result.data.workerName,'falco-test-final-2');
  assert.equal(result.data.provider,'gemini');
  assert.equal(result.data.business,'GTL AI QA');
  assert.equal(result.data.businessRequired,false);
  assert.equal(result.data.modelRequired,true);
  assert.equal(result.data.providerKeyRequired,true);
  assert.equal(result.data.configuredFields,'workerName,provider,business');
  assert.match(result.message,/No files were generated/);
  assert.doesNotMatch(JSON.stringify(result),/local-provider-key|secret-value|credential-value/i);
});

test('Create configuration action refuses to populate a form when Studio is not on Create', async () => {
  const handlers = createStudioCopilotHandlers({ api:async()=>({}), configureCreate:()=>({ ok:false, code:'create_view_required', message:'Open Create first.' }) });
  const result = await handlers['studio.create.configure']({ workerName:'falco-test-final-2', provider:'gemini' });
  assert.equal(result.ok,false);
  assert.equal(result.code,'create_view_required');
});

test('worker discovery is account-scoped and uses the selected local Wrangler profile', async () => {
  const calls=[];
  const handlers=createStudioCopilotHandlers({
    api:async (url,options={})=>{calls.push({url,options});return {accountId:ACCOUNT,workers:[{name:'falco-one'},{name:'falco-two'}],inventoryComplete:true};},
    getSelectedAuthProfile:()=> 'falco-team'
  });
  const result=await handlers['studio.workers.discover']({accountId:ACCOUNT});
  assert.equal(result.ok,true);
  assert.equal(result.data.workerCount,2);
  assert.equal(result.data.inventoryComplete,true);
  assert.match(calls[0].url,/accountId=/);
  assert.match(calls[0].url,/authProfile=falco-team/);
});

test('v2 Worker discovery resolves an omitted accountId from the selected Studio target context', async () => {
  const calls=[];
  const handlers=createStudioCopilotHandlers({
    api:async (url,options={})=>{calls.push({url,options});return {accountId:ACCOUNT,workers:[{name:'falco-one'}],inventoryComplete:true};},
    getSelectedCloudflareContext:()=>({accountId:ACCOUNT,authProfile:'falco-selected'})
  });
  const result=await handlers['studio.workers.discover']({});
  assert.equal(result.ok,true);
  assert.equal(result.data.accountId,ACCOUNT);
  assert.match(calls[0].url,/accountId=/);
  assert.match(calls[0].url,/authProfile=falco-selected/);
});

test('v2 Worker discovery refuses to substitute a default account when no target is selected', async () => {
  let calls=0;
  const handlers=createStudioCopilotHandlers({api:async()=>{calls++;return {accountId:ACCOUNT,workers:[]};}});
  const refused=await handlers['studio.workers.discover']({});
  assert.equal(refused.ok,false);
  assert.match(refused.message,/No default account will be substituted/);
  assert.equal(calls,0);
});

test('v2 Worker load resolves an omitted accountId from the selected Studio target and remains local-only', async () => {
  const calls=[];
  const handlers=createStudioCopilotHandlers({
    api:async (url,options={})=>{calls.push({url,options}); if(url==='/api/cloudflare/workers/load') return {folder:'falco-example',status:'loaded'}; throw new Error('Unexpected route '+url);},
    getSelectedCloudflareContext:()=>({accountId:ACCOUNT,authProfile:'falco-selected'}),
    refreshProjects:async()=>{}
  });
  const result=await handlers['studio.worker.load']({workerName:'falco-example'});
  assert.equal(result.ok,true);
  assert.equal(result.data.remoteResourcesChanged,false);
  assert.equal(calls[0].options.data.accountId,ACCOUNT);
  assert.equal(calls[0].options.data.authProfile,'falco-selected');
});

test('v2 Worker load refuses to guess an account when no selected target is available', async () => {
  const calls=[];
  const handlers=createStudioCopilotHandlers({api:async (...args)=>{calls.push(args);return {};}});
  const refused=await handlers['studio.worker.load']({workerName:'falco-example'});
  assert.equal(refused.ok,false);
  assert.equal(refused.code,'invalid_load_target');
  assert.match(refused.message,/No Cloudflare account is selected/);
  assert.equal(calls.length,0);
});

test('a verified connection is handed to later actions, which never need a profile', async () => {
  let verified; const urls=[];
  const handlers=createStudioCopilotHandlers({
    api:async url=>{urls.push(url);
      if(url==='/api/cloudflare/verify'||url.includes('verify'))return {connected:true,selectedAccount:ACCOUNT,permissions:{workersRead:{status:'passed'}}};
      if(url.includes('/inspect'))return {health:{status:'unhealthy',httpStatus:503,bodyStatus:'degraded',runtimeVersion:'1.16.1'},settings:{bindings:[]},deployment:{versions:[]}};
      return {accountId:ACCOUNT,workers:[],inventoryComplete:true};},
    getSelectedCloudflareContext:account=>verified&&(!account||account===verified.accountId)?verified:{},
    onConnectionVerified:value=>{verified=value;}
  });
  assert.equal((await handlers['studio.connections.verify']({authProfile:'falco-fox-main',accountId:ACCOUNT})).ok,true);
  assert.deepEqual(verified,{accountId:ACCOUNT,authProfile:'falco-fox-main'});
  assert.equal((await handlers['studio.workers.discover']({accountId:ACCOUNT})).ok,true);
  assert.match(urls.at(-1),/authProfile=falco-fox-main/);
  const inspected=await handlers['studio.worker.inspect']({workerName:'falco-example'});
  assert.match(urls.at(-1),/authProfile=falco-fox-main/);
  assert.equal(inspected.data.healthHttpStatus,503);
  assert.equal(inspected.data.healthBodyStatus,'degraded');
  const declared=new Set(ACTIONS.find(item=>item.id==='studio.worker.inspect').resultFields);
  assert.deepEqual(Object.keys(inspected.data).filter(key=>!declared.has(key)),[],'every returned field must reach the model');
});

test('failed reads are explained as errors, while an interrupted request is not reported as a definite failure', async () => {
  const broken=createStudioCopilotHandlers({api:async()=>{throw new Error('Cloudflare inventory unavailable');}});
  const result=await broken['studio.projects.list']({});
  assert.equal(result.ok,false);assert.equal(result.code,'read_failed');assert.match(result.message,/inventory unavailable/);
  const aborted=createStudioCopilotHandlers({api:async()=>{throw new DOMException('Aborted','AbortError');}});
  await assert.rejects(aborted['studio.projects.list']({}),{name:'AbortError'});
});

test('opening a local project preserves unsaved edits and confirms the opened folder', async () => {
  let current={folder:'falco-other',name:'falco-other'},changed=true,loads=0,allow=true;
  const handlers=createStudioCopilotHandlers({api:async()=>({}),navigate:()=>allow,refreshProjects:async()=>{},
    getManagedProject:()=>current,getManageChanges:()=>({changed}),
    loadManagedProject:async folder=>{loads++;if(folder!=='falco-missing')current={folder,name:folder};}});
  const open=handlers['studio.project.open'];
  assert.equal((await open({folder:'falco-example'})).code,'unsaved_changes');
  assert.equal(loads,0);assert.equal(current.folder,'falco-other');
  assert.equal((await open({folder:'falco-other'})).ok,true,'an already open project is not reloaded');
  assert.equal(loads,0);
  changed=false;
  assert.deepEqual((await open({folder:'falco-example'})).data,{workerName:'falco-example',folder:'falco-example'});
  assert.equal((await open({folder:'falco-missing'})).code,'project_not_opened');
  allow=false;assert.equal((await open({folder:'falco-third'})).code,'navigation_blocked');
});

test('Worker load does not replace a project that has unsaved edits', async () => {
  let loads=0;
  const handlers=createStudioCopilotHandlers({api:async()=>({folder:'falco-example',status:'loaded',source:'remote-reconstructed'}),
    getSelectedCloudflareContext:()=>({accountId:ACCOUNT,authProfile:'falco-team'}),navigate:()=>true,refreshProjects:async()=>{},
    getManagedProject:()=>({folder:'falco-other',name:'falco-other'}),getManageChanges:()=>({changed:true}),
    loadManagedProject:async()=>{loads++;}});
  const result=await handlers['studio.worker.load']({workerName:'falco-example'});
  assert.equal(result.ok,true);assert.equal(loads,0);assert.match(result.message,/not opened in Manage because another project has unsaved changes/);
});

test('Create deployment action uses the exact current target and clears the key only after Studio accepts the job', async () => {
  const calls=[];
  let cleared=0;
  const jobId=UUID;
  const handlers=createStudioCopilotHandlers({
    api:async (url,options={})=>{
      calls.push({url,options});
      if(url==='/api/jobs') return {job:{id:jobId}};
      if(url===`/api/jobs/${jobId}?name=falco-new-assistant`) return {job:{status:'deployed',name:'falco-new-assistant',url:'https://falco-new-assistant.example.workers.dev',accountId:ACCOUNT,readiness:'ready'}};
      if(url==='/api/projects') return {projects:[]};
      throw new Error('Unexpected route '+url);
    },
    getCreateConfig:({requireAccount})=>({name:'falco-new-assistant',business:'Example',provider:'anthropic',model:'claude-sonnet-5-5',accountId:requireAccount?ACCOUNT:'',authProfile:'falco-team'}),
    getCreateApiKey:()=> 'local-provider-key',
    clearCreateApiKey:()=>{cleared++},
    refreshProjects:async()=>{}
  });
  const result=await handlers['studio.project.run_current']({workerName:'falco-new-assistant',mode:'deploy'});
  assert.equal(result.ok,true);
  assert.equal(result.data.accountId,ACCOUNT);
  assert.equal(cleared,1);
  const posted=calls.find(call=>call.url==='/api/jobs');
  assert.equal(posted.options.data.accountId,ACCOUNT);
  assert.equal(posted.options.data.apiKey,'local-provider-key');
  assert.equal(result.data.url,'https://falco-new-assistant.example.workers.dev');
  assert.doesNotMatch(JSON.stringify(result),/local-provider-key/,'provider credentials must not enter Copilot action results');
});

test('local project deletion confirms exact local identity and reports the Cloudflare Worker retained', async () => {
  const revision='b'.repeat(64), calls=[];
  const handlers=createStudioCopilotHandlers({
    api:async (url,options={})=>{
      calls.push({url,options});
      if(url==='/api/projects') return {projects:[{name:'falco-local-only',folder:'falco-local-only'}]};
      if(url==='/api/projects/falco-local-only') return {project:{name:'falco-local-only',folder:'falco-local-only',revision}};
      if(url==='/api/projects/falco-local-only/delete-local') return {cloudflareWorkerRetained:true,remoteResourcesChanged:false};
      throw new Error('Unexpected route '+url);
    },
    refreshProjects:async()=>{},
    getManagedProject:()=>null
  });
  const result=await handlers['studio.project.delete_local']({workerName:'falco-local-only',acknowledge:'DELETE LOCAL COPY'});
  assert.equal(result.ok,true);
  assert.equal(result.data.localDeleted,true);
  assert.equal(result.data.cloudflareWorkerRetained,true);
  const deletion=calls.find(call=>call.url.endsWith('/delete-local'));
  assert.equal(deletion.options.data.confirmName,'falco-local-only');
  assert.equal(deletion.options.data.revision,revision);
});

test('Test Lab refuses to start unless the dedicated local environment key is configured', async () => {
  const calls=[];
  const handlers=createStudioCopilotHandlers({api:async (url,options={})=>{calls.push(url);return {hasEnvironmentKey:false};}});
  const result=await handlers['studio.test_lab.start']({folder:'falco-example',acknowledge:'START ISOLATED TEST'});
  assert.equal(result.ok,false);
  assert.equal(result.code,'test_lab_key_missing');
  assert.deepEqual(calls,['/api/test-lab/status']);
});


test('local proxy continuation retry preserves the successful host result and executes only the next action', async t => {
  const verifyRequestId='a0000000-0000-4000-8000-000000000001';
  const inspectRequestId='a0000000-0000-4000-8000-000000000002';
  const workerRequestId='b0000000-0000-4000-8000-000000000001';
  const attemptId='c0000000-0000-4000-8000-000000000001';
  const workerPayloads=[];let continuationAttempts=0;
  const proposal=(id,params,requestId)=>({reply:'Proceeding.',action:{id,params},actionRequestId:requestId,actionDefinition:ACTIONS.find(item=>item.id===id)});
  const env=await withServer(t,{
    copilotProtocolFetcher:async()=>new Response(JSON.stringify({actionProtocolVersion:3}),{status:200}),
    chatFetch:async(_url,init)=>{
      const payload=JSON.parse(init.body);workerPayloads.push(payload);
      if(!payload.actionResult)return new Response(JSON.stringify(proposal('studio.connections.verify',{accountId:ACCOUNT},verifyRequestId)),{status:200});
      if(payload.actionResult.action.id==='studio.connections.verify'){
        continuationAttempts++;
        if(continuationAttempts===1)return new Response(JSON.stringify({error:'provider_timeout',message:'Provider timed out.',retryable:true,
          providerStatus:504,providerDiagnostics:{requestId:workerRequestId,workflowId:payload.workflowId,step:1,
            primaryProvider:'gemini',primaryModel:'gemini-3.5-flash-lite',finalProvider:'gemini',fallbackEnabled:true,
            fallbackAttempted:false,fallbackUsed:false,attempts:[{attemptId,requestId:workerRequestId,provider:'gemini',
              model:'gemini-3.5-flash-lite',tier:0,fallback:false,status:'failure',errorCode:'provider_timeout',
              retryable:true,durationMs:27000,upstreamStatus:504}]}}),{status:504});
        return new Response(JSON.stringify(proposal('studio.worker.inspect',{accountId:ACCOUNT,workerName:'falco-load-test'},inspectRequestId)),{status:200});
      }
      return new Response(JSON.stringify({reply:'Inspection completed.'}),{status:200});
    }
  });
  const client=createFalcoClient({endpoint:env.base+'/api/copilot/chat',timeoutMs:60000,actions:falcoActions,actionProtocol:3,
    fetchImpl:(url,init)=>{const headers=new Headers(init.headers);headers.set('Origin',env.base);headers.set('X-Falco-Local-Token',env.token);return fetch(url,{...init,headers});}});
  let verifyExecutions=0,inspectExecutions=0;
  const controller=createActionController(falcoActions,{
    'studio.connections.verify':async params=>{verifyExecutions++;return {ok:true,...params,connected:true,workersRead:'passed'};},
    'studio.worker.inspect':async params=>{inspectExecutions++;return {ok:true,workerName:params.workerName,healthStatus:'healthy',healthHttpStatus:200,runtimeVersion:'1.12.0'};}
  });
  const execute=(action,requestId)=>controller.dispatch(action,{requestId,confirmed:true});
  const complete=result=>client.completeAction(result);
  const first=await client.send('Verify this connection and inspect falco-load-test.');
  const failed=await runSequentialActionWorkflow({action:first.action,requestId:first.actionRequestId,execute,complete,
    abandon:result=>client.abandonActionResult(result)});
  assert.equal(failed.status,'completion_error');
  assert.equal(failed.results[0].status,'success');
  assert.equal(verifyExecutions,1);assert.equal(inspectExecutions,0);
  const resumed=await runSequentialActionWorkflow({initialResult:failed.results[0],previousResults:failed.results,
    initialSteps:failed.steps-1,execute,complete,abandon:result=>client.abandonActionResult(result)});
  assert.equal(resumed.status,'complete');
  assert.equal(resumed.reply,'Inspection completed.');
  assert.equal(resumed.steps,2);
  assert.equal(verifyExecutions,1,'retry must not repeat the completed verification');
  assert.equal(inspectExecutions,1,'the next requested inspection must run exactly once');
  assert.equal(workerPayloads.length,4);
  assert.equal(workerPayloads[1].actionResult.requestId,workerPayloads[2].actionResult.requestId);
  assert.deepEqual(workerPayloads[1].actionResult,workerPayloads[2].actionResult);
  assert.equal(workerPayloads[1].workflowId,workerPayloads[2].workflowId);
  assert.equal(workerPayloads[2].workflowStep,1,'retry continues the same step, it does not consume another workflow step');
});

test('local proxy reports a continuation timeout as retryable while preserving the prior action result', async t => {
  const env=await withServer(t,{
    copilotProtocolFetcher:async()=>new Response(JSON.stringify({actionProtocolVersion:3}),{status:200}),
    chatFetch:async()=>{const error=new Error('private transport detail');error.name='TimeoutError';throw error;}
  });
  const actionResult={requestId:UUID,action:{id:'studio.connections.verify',params:{accountId:ACCOUNT}},status:'success',
    data:{accountId:ACCOUNT,connected:true,workersRead:'passed'}};
  const response=await env.post('/api/copilot/chat',{message:'Continue the existing workflow.',history:[],actionProtocol:3,
    workflowId:'d0000000-0000-4000-8000-000000000001',workflowStep:1,actionResult});
  const body=await response.json();
  assert.equal(response.status,504);
  assert.equal(body.error,'copilot_timeout');assert.equal(body.retryable,true);
  assert.match(body.message,/completed successfully/i);assert.match(body.message,/will not be repeated/i);
  assert.equal(body.diagnostics.stage,'worker_request');
  assert.equal(body.diagnostics.continuation,true);
  assert.equal(body.diagnostics.actionRequestId,UUID);
  assert.doesNotMatch(JSON.stringify(body),/private transport detail/);
});

test('local proxy repairs an invalid continuation proposal once and returns the exact rejected contract details', async t => {
  const verifyRequestId='a1000000-0000-4000-8000-000000000001';
  const inspectRequestId='a1000000-0000-4000-8000-000000000002';
  const workerPayloads=[];let calls=0;
  const proposal=(id,params,requestId)=>({reply:'Continuing.',action:{id,params},actionRequestId:requestId,actionDefinition:ACTIONS.find(item=>item.id===id)});
  const env=await withServer(t,{
    copilotProtocolFetcher:async()=>new Response(JSON.stringify({actionProtocolVersion:3}),{status:200}),
    chatFetch:async(_url,init)=>{
      const payload=JSON.parse(init.body);workerPayloads.push(payload);calls++;
      if(calls===1)return new Response(JSON.stringify(proposal('studio.connections.verify',{accountId:ACCOUNT},verifyRequestId)),{status:200});
      if(calls===2)return new Response(JSON.stringify(proposal('studio.worker.inspect',{accountId:ACCOUNT},inspectRequestId)),{status:200});
      if(calls===3)return new Response(JSON.stringify(proposal('studio.worker.inspect',{accountId:ACCOUNT,workerName:'falco-load-test'},inspectRequestId)),{status:200});
      return new Response(JSON.stringify({reply:'Inspection completed after repair.'}),{status:200});
    }
  });
  const client=createFalcoClient({endpoint:env.base+'/api/copilot/chat',timeoutMs:60000,actions:falcoActions,actionProtocol:3,
    fetchImpl:(url,init)=>{const headers=new Headers(init.headers);headers.set('Origin',env.base);headers.set('X-Falco-Local-Token',env.token);return fetch(url,{...init,headers});}});
  let verifyExecutions=0,inspectExecutions=0,repairDiagnostics=null;
  const controller=createActionController(falcoActions,{
    'studio.connections.verify':async params=>{verifyExecutions++;return {ok:true,...params,connected:true,workersRead:'passed'};},
    'studio.worker.inspect':async params=>{inspectExecutions++;return {ok:true,workerName:params.workerName,healthStatus:'healthy',healthHttpStatus:200};}
  });
  const complete=async result=>{const response=await client.completeAction(result);if(response.diagnostics)repairDiagnostics=response.diagnostics;return response;};
  const first=await client.send('Verify this connection and inspect falco-load-test.');
  const workflow=await runSequentialActionWorkflow({action:first.action,requestId:first.actionRequestId,
    execute:(action,requestId)=>controller.dispatch(action,{requestId,confirmed:true}),complete,
    abandon:result=>client.abandonActionResult(result)});
  assert.equal(workflow.status,'complete');
  assert.equal(workflow.reply,'Inspection completed after repair.');
  assert.equal(calls,4,'one malformed proposal receives one correction attempt');
  assert.equal(verifyExecutions,1);assert.equal(inspectExecutions,1,'the malformed proposal must never execute');
  assert.equal(workerPayloads[1].actionResult.requestId,workerPayloads[2].actionResult.requestId);
  assert.deepEqual(workerPayloads[1].actionResult,workerPayloads[2].actionResult);
  assert.match(workerPayloads[2].message,/required_parameters_missing/);
  assert.equal(repairDiagnostics.repairAttempted,true);
  assert.equal(repairDiagnostics.repairSucceeded,true);
  assert.equal(repairDiagnostics.proposedActionId,'studio.worker.inspect');
  assert.equal(repairDiagnostics.repairedActionId,'studio.worker.inspect');
  assert.deepEqual(repairDiagnostics.validation,['required_parameters_missing']);
});
