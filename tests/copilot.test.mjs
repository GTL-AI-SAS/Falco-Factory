import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createUiServer } from '../lib/ui-server.mjs';
import { createStudioCopilotHandlers } from '../ui/copilot-actions.js';
import { falcoActions } from '../copilot/actions.manifest.js';
import { falcoConfig, COPILOT_CHAT_ENDPOINT } from '../copilot/config.js';
import { normalizeActions, validateAction } from '../frontend-kit-template/actions/action-contract.js';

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

test('the v2.0 action manifest stays within the shared compact action limit', () => {
  assert.equal(ACTIONS.length,14);
  assert.ok(Buffer.byteLength(JSON.stringify(ACTIONS)) <= 4800);
});

test('remote Worker actions allow Studio to resolve omitted account and profile from verified UI context', () => {
  for (const id of ['studio.workers.discover','studio.worker.inspect','studio.worker.load']) {
    const action=ACTIONS.find(item=>item.id===id);
    assert.equal(action.parameters.authProfile.required,false);
    assert.equal(action.parameters.accountId.required,false);
  }
  assert.ok(validateAction({id:'studio.workers.discover',params:{}},ACTIONS));
  assert.ok(validateAction({id:'studio.worker.inspect',params:{workerName:'falco-existing'}},ACTIONS));
  assert.ok(validateAction({id:'studio.worker.load',params:{workerName:'falco-existing'}},ACTIONS));
});

test('Create configure action prefills only the requested fields and never starts a job', async () => {
  const calls=[];
  let configured=null;
  const handlers=createStudioCopilotHandlers({
    api:async (url,options={})=>{calls.push({url,options});throw new Error('Create prefill must not call the job API.');},
    navigate:view=>view==='create',
    configureCreateForm:async value=>{configured=value;return {
      business:'',model:'',businessRequired:true,modelRequired:true,providerKeyRequired:true,
      configuredFields:'worker name, provider'
    };}
  });
  const result=await handlers['studio.create.configure']({workerName:'falco-test-final-2',provider:'gemini'});
  assert.deepEqual(configured,{workerName:'falco-test-final-2',provider:'gemini'});
  assert.equal(result.ok,true);
  assert.equal(result.data.workerName,'falco-test-final-2');
  assert.equal(result.data.provider,'gemini');
  assert.equal(result.data.businessRequired,true);
  assert.equal(result.data.modelRequired,true);
  assert.equal(result.data.providerKeyRequired,true);
  assert.match(result.message,/No project files were generated and no Cloudflare resources were changed/);
  assert.equal(calls.length,0);
});

test('Create configure rejects invalid Worker names and unsupported providers before touching the UI', async () => {
  let configured=0;
  const handlers=createStudioCopilotHandlers({api:async()=>({}),configureCreateForm:async()=>{configured++;return {};}});
  await assert.rejects(handlers['studio.create.configure']({workerName:'test-final-2',provider:'gemini'}),/falco-/);
  await assert.rejects(handlers['studio.create.configure']({workerName:'falco-test-final-2',provider:'mock'}),/Anthropic, OpenAI, or Gemini/);
  assert.equal(configured,0);
});

const ACCOUNT_B = 'b'.repeat(32);
const connection = (authProfile, name) => ({ authProfile, name, available:true, defaultAccountId:'' });
const diagnostic = (authProfile, accounts, overrides = {}) => ({
  connected:true, factoryCompatible:true, authMethod:authProfile ? 'oauth' : 'api_token', secureStorage:Boolean(authProfile),
  accounts, selectedAccount:accounts.length === 1 ? accounts[0].id : '',
  permissions:{ workersRead:{ status:'passed' } }, recommendation:'Connection verified.', ...overrides
});
function connectionApi({ connections, accountsByProfile, calls = [], diagnosticOverrides = {}, workerResult = {} }) {
  return async (url, options = {}) => {
    calls.push({url,options});
    if (url === '/api/connections') return { connections };
    if (url === '/api/connections/status') return { wranglerReady:true, version:'4.166.0', installedVersion:'4.166.0' };
    if (url === '/api/connections/verify') {
      const profile = options.data?.authProfile || '';
      const accounts = accountsByProfile[profile] || [];
      const overrides = diagnosticOverrides[profile] || {};
      if (overrides.throw) throw new Error(overrides.throw);
      return diagnostic(profile, accounts, overrides);
    }
    if (url.startsWith('/api/cloudflare/workers?')) return { accountId:ACCOUNT, workers:[{name:'falco-one'},{name:'falco-two'}], inventoryComplete:true, ...workerResult };
    if (url.startsWith('/api/cloudflare/workers/inspect?')) return { health:{status:'healthy'}, deployment:{versions:[]}, settings:{bindings:[]} };
    if (url === '/api/cloudflare/workers/load') return { folder:'falco-imported', status:'loaded' };
    if (url === '/api/projects') return { projects:[] };
    throw new Error('Unexpected route '+url);
  };
}

test('worker discovery resolves the only configured profile with access to the requested account', async () => {
  const calls=[], connections=[connection('falco-team','fox-main')];
  const handlers=createStudioCopilotHandlers({
    api:connectionApi({connections,accountsByProfile:{'falco-team':[{id:ACCOUNT,name:'Main account'}]},calls})
  });
  const result=await handlers['studio.workers.discover']({accountId:ACCOUNT});
  assert.equal(result.ok,true);
  assert.equal(result.data.workerCount,2);
  assert.equal(result.data.inventoryComplete,true);
  const discovery=calls.find(call=>call.url.startsWith('/api/cloudflare/workers?'));
  assert.match(discovery.url,/accountId=/);
  assert.match(discovery.url,/authProfile=falco-team/);
  assert.equal(calls.filter(call=>call.url==='/api/connections/verify').length,1);
});

test('worker discovery checks every configured profile and selects the only one that can access the requested account', async () => {
  const calls=[], connections=[connection('falco-one','fox-main'),connection('falco-two','fox-backup')];
  const handlers=createStudioCopilotHandlers({
    api:connectionApi({connections,accountsByProfile:{'falco-one':[], 'falco-two':[{id:ACCOUNT,name:'Main account'}]},calls})
  });
  const result=await handlers['studio.workers.discover']({accountId:ACCOUNT});
  assert.equal(result.ok,true);
  const discovery=calls.find(call=>call.url.startsWith('/api/cloudflare/workers?'));
  assert.match(discovery.url,/authProfile=falco-two/);
  assert.equal(calls.filter(call=>call.url==='/api/connections/verify').length,2);
});

test('when multiple profiles access an account, the currently selected remote-panel profile is preferred', async () => {
  const calls=[], connections=[connection('falco-one','fox-main'),connection('falco-two','fox-backup')];
  const handlers=createStudioCopilotHandlers({
    api:connectionApi({connections,accountsByProfile:{'falco-one':[{id:ACCOUNT,name:'Main'}], 'falco-two':[{id:ACCOUNT,name:'Main'}]},calls}),
    getRemoteSelection:()=>({authProfile:'falco-two',accountId:''})
  });
  const result=await handlers['studio.workers.discover']({accountId:ACCOUNT});
  assert.equal(result.ok,true);
  const discovery=calls.find(call=>call.url.startsWith('/api/cloudflare/workers?'));
  assert.match(discovery.url,/authProfile=falco-two/);
});

test('ambiguous matching profiles require friendly-name disambiguation instead of guessing', async () => {
  const calls=[], connections=[connection('falco-one','fox-main'),connection('falco-two','fox-backup')];
  const handlers=createStudioCopilotHandlers({
    api:connectionApi({connections,accountsByProfile:{'falco-one':[{id:ACCOUNT,name:'Main'}], 'falco-two':[{id:ACCOUNT,name:'Main'}]},calls})
  });
  await assert.rejects(handlers['studio.workers.discover']({accountId:ACCOUNT}),/Several verified connections.*fox-main, fox-backup/);
  assert.equal(calls.some(call=>call.url.startsWith('/api/cloudflare/workers?')),false);
});

test('an explicitly requested friendly connection name is resolved, but an inaccessible profile never falls back', async () => {
  const calls=[], connections=[connection('falco-one','fox-main'),connection('falco-two','fox-backup')];
  const handlers=createStudioCopilotHandlers({
    api:connectionApi({connections,accountsByProfile:{'falco-one':[{id:ACCOUNT,name:'Main'}], 'falco-two':[]},calls})
  });
  const result=await handlers['studio.workers.discover']({authProfile:'fox-main',accountId:ACCOUNT});
  assert.equal(result.ok,true);
  assert.match(calls.find(call=>call.url.startsWith('/api/cloudflare/workers?')).url,/authProfile=falco-one/);
  calls.length=0;
  await assert.rejects(handlers['studio.workers.discover']({authProfile:'falco-two',accountId:ACCOUNT}),/does not have verified access.*No other connection/);
  assert.equal(calls.some(call=>call.url.startsWith('/api/cloudflare/workers?')),false);
  assert.equal(calls.filter(call=>call.url==='/api/connections/verify').length,1);
});

test('an account that no configured profile can access is rejected without default or environment fallback', async () => {
  const calls=[], connections=[connection('falco-one','fox-main'),connection('falco-two','fox-backup')];
  const handlers=createStudioCopilotHandlers({
    api:connectionApi({connections,accountsByProfile:{'falco-one':[], 'falco-two':[]},calls})
  });
  await assert.rejects(handlers['studio.workers.discover']({accountId:ACCOUNT}),/None of the configured Cloudflare connections.*no default, environment account or alternate profile/);
  assert.equal(calls.some(call=>call.url.startsWith('/api/cloudflare/workers?')),false);
});

test('multiple verified accounts without a selected account require the user to choose', async () => {
  const connections=[connection('falco-one','fox-main')];
  const handlers=createStudioCopilotHandlers({
    api:connectionApi({connections,accountsByProfile:{'falco-one':[{id:ACCOUNT,name:'Main'},{id:ACCOUNT_B,name:'Backup'}]}})
  });
  await assert.rejects(handlers['studio.workers.discover']({workerName:'falco-one'}),/Several verified Cloudflare accounts.*Main.*Backup/);
});

test('named Wrangler profiles without verified secure OAuth storage are blocked', async () => {
  const calls=[], connections=[connection('falco-one','fox-main')];
  const handlers=createStudioCopilotHandlers({
    api:connectionApi({connections,accountsByProfile:{'falco-one':[{id:ACCOUNT,name:'Main'}]},calls,
      diagnosticOverrides:{'falco-one':{secureStorage:false,factoryCompatible:false}}})
  });
  await assert.rejects(handlers['studio.workers.discover']({accountId:ACCOUNT}),/secure OS storage/);
  assert.equal(calls.some(call=>call.url.startsWith('/api/cloudflare/workers?')),false);
});

test('connection discovery or verification failures do not infer a profile', async () => {
  const handlers=createStudioCopilotHandlers({api:async url=>{
    if(url==='/api/connections') throw new Error('network unavailable');
    throw new Error('Unexpected route '+url);
  }});
  await assert.rejects(handlers['studio.workers.discover']({accountId:ACCOUNT}),/could not read its configured Cloudflare connections/);
});

test('verification network failure for a listed profile blocks remote operations without trying another route', async () => {
  const calls=[], connections=[connection('falco-one','fox-main'),connection('falco-two','fox-backup')];
  const handlers=createStudioCopilotHandlers({
    api:connectionApi({connections,accountsByProfile:{'falco-one':[{id:ACCOUNT,name:'Main'}], 'falco-two':[{id:ACCOUNT,name:'Main'}]},calls,
      diagnosticOverrides:{'falco-one':{throw:'network unavailable'},'falco-two':{throw:'network unavailable'}}})
  });
  await assert.rejects(handlers['studio.workers.discover']({accountId:ACCOUNT}),/could not be verified: network unavailable/);
  assert.equal(calls.some(call=>call.url.startsWith('/api/cloudflare/workers?')),false);
});

test('worker inspection uses the resolved friendly connection and exact account', async () => {
  const calls=[], connections=[connection('falco-team','fox-main')];
  const handlers=createStudioCopilotHandlers({
    api:connectionApi({connections,accountsByProfile:{'falco-team':[{id:ACCOUNT,name:'Main'}]},calls})
  });
  const result=await handlers['studio.worker.inspect']({authProfile:'fox-main',accountId:ACCOUNT,workerName:'falco-existing'});
  assert.equal(result.ok,true);
  const inspect=calls.find(call=>call.url.startsWith('/api/cloudflare/workers/inspect?'));
  assert.match(inspect.url,/accountId=/);
  assert.match(inspect.url,/authProfile=falco-team/);
});

test('a named connection selected in the remote panel resolves its only verified account without asking for profile or account ID', async () => {
  const calls=[], connections=[connection('falco-team','fox-main')];
  const handlers=createStudioCopilotHandlers({
    api:connectionApi({connections,accountsByProfile:{'falco-team':[{id:ACCOUNT,name:'Main account'}]},calls}),
    getRemoteSelection:()=>({authProfile:'falco-team',accountId:''})
  });
  const result=await handlers['studio.workers.discover']({});
  assert.equal(result.ok,true);
  assert.match(calls.find(call=>call.url.startsWith('/api/cloudflare/workers?')).url,/accountId=/);
  assert.match(calls.find(call=>call.url.startsWith('/api/cloudflare/workers?')).url,/authProfile=falco-team/);
});

test('legacy default connection is resolved from the selected remote account without asking for profile or account ID', async () => {
  const calls=[], connections=[connection('','Legacy default')];
  const handlers=createStudioCopilotHandlers({
    api:connectionApi({connections,accountsByProfile:{'':[{id:ACCOUNT,name:'Main account'}]},calls}),
    getRemoteSelection:()=>({authProfile:'',accountId:ACCOUNT})
  });
  const result=await handlers['studio.worker.load']({workerName:'falco-existing'});
  assert.equal(result.ok,true);
  const load=calls.find(call=>call.url==='/api/cloudflare/workers/load');
  assert.deepEqual(load.options.data,{accountId:ACCOUNT,name:'falco-existing',authProfile:''});
});

test('duplicate empty/default profiles are treated as ambiguous instead of choosing the first', async () => {
  const connections=[connection('','Default one'),connection('','Default two')];
  const handlers=createStudioCopilotHandlers({
    api:connectionApi({connections,accountsByProfile:{'':[{id:ACCOUNT,name:'Main account'}]}}),
    getRemoteSelection:()=>({authProfile:'',accountId:ACCOUNT})
  });
  await assert.rejects(handlers['studio.workers.discover']({}),/More than one default Cloudflare connection/);
});

test('the Legacy default display label is accepted as an alias for the empty Wrangler profile', async () => {
  const calls=[], connections=[connection('','Legacy default')];
  const handlers=createStudioCopilotHandlers({
    api:connectionApi({connections,accountsByProfile:{'':[{id:ACCOUNT,name:'Main account'}]},calls})
  });
  const result=await handlers['studio.workers.discover']({authProfile:'Legacy default'});
  assert.equal(result.ok,true);
  assert.ok(calls.some(call=>call.url.startsWith('/api/cloudflare/workers?')));
});

test('connections.list returns friendly connection names and verified account IDs but no credential values', async () => {
  const calls=[], connections=[connection('falco-team','fox-main')];
  const handlers=createStudioCopilotHandlers({
    api:connectionApi({connections,accountsByProfile:{'falco-team':[{id:ACCOUNT,name:'Main account'}]},calls})
  });
  const result=await handlers['studio.connections.list']({});
  assert.equal(result.ok,true);
  assert.match(result.data.profiles,/fox-main/);
  assert.match(result.data.profiles,/falco-team/);
  assert.match(result.data.profiles,new RegExp(ACCOUNT));
  assert.doesNotMatch(JSON.stringify(result),/oauth-token|api-secret|Bearer /i);
});

test('connections.verify without a supplied profile verifies the configured connection instead of asking for its Wrangler name', async () => {
  const calls=[], connections=[connection('falco-team','fox-main')];
  const handlers=createStudioCopilotHandlers({
    api:connectionApi({connections,accountsByProfile:{'falco-team':[{id:ACCOUNT,name:'Main account'}]},calls})
  });
  const result=await handlers['studio.connections.verify']({});
  assert.equal(result.ok,true);
  assert.equal(result.data.authProfile,'falco-team');
  assert.equal(result.data.connected,true);
  assert.equal(result.data.accountId,ACCOUNT);
});

test('worker load resolves the selected connection and only imports local source without remote mutation', async () => {
  const calls=[], connections=[connection('falco-team','fox-main')];
  const handlers=createStudioCopilotHandlers({
    api:connectionApi({connections,accountsByProfile:{'falco-team':[{id:ACCOUNT,name:'Main'}]},calls}),
    refreshProjects:async()=>{}, navigate:()=>false
  });
  const result=await handlers['studio.worker.load']({authProfile:'fox-main',accountId:ACCOUNT,workerName:'falco-existing'});
  assert.equal(result.ok,true);
  assert.equal(result.data.remoteResourcesChanged,false);
  const load=calls.find(call=>call.url==='/api/cloudflare/workers/load');
  assert.deepEqual(load.options.data,{accountId:ACCOUNT,name:'falco-existing',authProfile:'falco-team'});
  assert.equal(calls.some(call=>call.url==='/api/jobs'),false);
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
  assert.equal(posted.options.data.authProfile,'falco-team');
  assert.equal(posted.options.data.apiKey,'local-provider-key');
  assert.equal(result.data.url,'https://falco-new-assistant.example.workers.dev');
  assert.doesNotMatch(JSON.stringify(result),/local-provider-key/,'provider credentials must not enter Copilot action results');
});

test('Create deploy is blocked when its exact account target is not selected', async () => {
  const calls=[];
  const handlers=createStudioCopilotHandlers({
    api:async (url,options={})=>{calls.push({url,options});throw new Error('Unexpected API call '+url);},
    getCreateConfig:()=>{ throw new Error('Choose the exact Cloudflare deployment account in the Create panel before deploying.'); }
  });
  await assert.rejects(handlers['studio.project.run_current']({workerName:'falco-new-assistant',mode:'deploy'}),/exact Cloudflare deployment account/);
  assert.equal(calls.length,0);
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
