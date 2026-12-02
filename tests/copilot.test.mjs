import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createUiServer } from '../lib/ui-server.mjs';
import { createStudioCopilotHandlers } from '../ui/copilot-actions.js';
import { falcoActions } from '../copilot/actions.manifest.js';
import { falcoConfig, COPILOT_CHAT_ENDPOINT } from '../copilot/config.js';
import { normalizeActions } from '../frontend-kit-template/actions/action-contract.js';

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
  ]) {
    const response = await fetch(env.base + route);
    assert.equal(response.status,200,route);
    assert.match(response.headers.get('content-type') || '',new RegExp(type));
    assert.match(await response.text(),new RegExp(marker.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')),route);
  }
  assert.equal(falcoConfig.endpoint,COPILOT_CHAT_ENDPOINT);
  assert.equal(ACTIONS.length,14);
  const workerManifest = JSON.parse(await fs.readFile(new URL('../copilot/ACTIONS_MANIFEST.json', import.meta.url), 'utf8'));
  assert.equal(workerManifest.worker,'falco-studio-copilot');
  assert.equal(workerManifest.endpoint,COPILOT_CHAT_ENDPOINT);
  assert.equal(workerManifest.actionProtocolVersion,3);
  assert.deepEqual(normalizeActions(workerManifest.actions),ACTIONS, 'Worker JSON and embedded JavaScript action manifests must remain synchronized.');
  const importReadyActions = JSON.parse(await fs.readFile(new URL('../copilot/ACTIONS.json', import.meta.url), 'utf8'));
  assert.deepEqual(normalizeActions(importReadyActions), ACTIONS, 'Import-ready Actions.json must be generated from the canonical JavaScript manifest.');
  const qaManifest = JSON.parse(await fs.readFile(new URL('../falco-qa/falco-studio-copilot-v2/actions-manifest.json', import.meta.url), 'utf8'));
  assert.equal(qaManifest.worker,'falco-studio-copilot');
  assert.equal(qaManifest.endpoint,COPILOT_CHAT_ENDPOINT);
  assert.deepEqual(normalizeActions(qaManifest.actions), ACTIONS, 'Per-Falco QA snapshot must match the canonical action contract.');
  assert.ok(Buffer.byteLength(JSON.stringify(ACTIONS)) <= 4800, 'Copilot Actions manifest must remain within the 4.8 KB budget.');
  assert.equal(falcoConfig.actionProtocol,3);
  assert.equal(falcoConfig.maxWorkflowSteps,5);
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
  assert.equal((await invalid.json()).error,'invalid_action_proposal');
  assert.equal(calls,1);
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
  await assert.rejects(handlers['studio.workers.discover']({}),/No default account will be substituted/);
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
  await assert.rejects(handlers['studio.worker.load']({workerName:'falco-example'}),/Cloudflare account ID/);
  assert.equal(calls.length,0);
});

test('Create deployment action uses the exact current target and clears the key only after Studio accepts the job', async () => {
  const calls=[];
  let cleared=0;
  const jobId=UUID;
  const handlers=createStudioCopilotHandlers({
    api:async (url,options={})=>{
      calls.push({url,options});
      if(url==='/api/jobs') return {job:{id:jobId}};
      if(url===`/api/jobs/${jobId}`) return {job:{status:'deployed',name:'falco-new-assistant',url:'https://falco-new-assistant.example.workers.dev',accountId:ACCOUNT,readiness:'ready'}};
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
