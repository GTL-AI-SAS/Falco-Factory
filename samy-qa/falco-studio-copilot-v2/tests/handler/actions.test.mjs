import test from 'node:test';
import assert from 'node:assert/strict';
import { createStudioCopilotHandlers } from '../../../../ui/copilot-actions.js';
import { falcoActions } from '../../../../copilot/actions.manifest.js';
import { normalizeActions } from '../../../../frontend-kit-template/actions/action-contract.js';

const actions = normalizeActions(falcoActions);
const ACCOUNT = 'a'.repeat(32);

test('v2 host handler registry exactly matches the 16-action frontend-kit contract', () => {
  const handlers = createStudioCopilotHandlers({ api:async()=>({}) });
  assert.deepEqual(Object.keys(handlers).sort(), actions.map(item=>item.id).sort());
  assert.equal(actions.length,16);
});


test('semantic UI navigation delegates only bounded text/scope/expand parameters to the local Studio navigator',async()=>{
  let received;
  const handlers=createStudioCopilotHandlers({api:async()=>({}),navigateTo:async params=>{
    received=params;
    return {ok:true,data:{label:'Production Qualification',view:'manage',navigationStatus:'fallback',expanded:false},message:'Located the visible parent section.'};
  }});
  const result=await handlers['studio.ui.navigate_to']({target:' LIVE TEST OPERATIONS ',scope:'Manage',expand:false});
  assert.deepEqual(received,{target:'LIVE TEST OPERATIONS',scope:'Manage',expand:false});
  assert.equal(result.ok,true);
  assert.equal(result.data.navigationStatus,'fallback');
  assert.equal((await handlers['studio.ui.navigate_to']({target:'x'.repeat(121)})).code,'navigation_target_invalid');
});

test('v2 Create handler forwards business/model and returns the declared scalar readiness fields', async () => {
  let received;
  const handlers = createStudioCopilotHandlers({
    api:async()=>({}),
    configureCreate:params=>{
      received=params;
      return { ok:true, data:{
        workerName:params.workerName, provider:params.provider, business:params.business,
        model:params.model, businessRequired:false, modelRequired:false,
        providerKeyRequired:false, configuredFields:['workerName','provider','business','model']
      }, message:'Create form prefilled; no project was generated.' };
    }
  });
  const result = await handlers['studio.create.configure']({
    workerName:'falco-v2-handler-test', provider:'gemini', business:'GTL AI QA', model:'gemini-2.5-flash'
  });
  assert.deepEqual(received,{workerName:'falco-v2-handler-test',provider:'gemini',business:'GTL AI QA',model:'gemini-2.5-flash'});
  assert.equal(result.ok,true);
  assert.equal(result.data.business,'GTL AI QA');
  assert.equal(result.data.model,'gemini-2.5-flash');
  assert.equal(result.data.businessRequired,false);
  assert.equal(result.data.modelRequired,false);
  assert.equal(result.data.providerKeyRequired,false);
  assert.equal(result.data.configuredFields,'workerName,provider,business,model');
  assert.doesNotMatch(JSON.stringify(result),/api.?key|credential|secret/i);
});

test('v2 discovery resolves omitted account and profile from the selected Studio context', async () => {
  const calls=[];
  const handlers=createStudioCopilotHandlers({
    api:async (url,options={})=>{calls.push({url,options});return {accountId:ACCOUNT,workers:[{name:'falco-example'}],inventoryComplete:true};},
    getSelectedCloudflareContext:()=>({accountId:ACCOUNT,authProfile:'falco-team'})
  });
  const result=await handlers['studio.workers.discover']({});
  assert.equal(result.ok,true);
  assert.equal(result.data.accountId,ACCOUNT);
  assert.match(calls[0].url,/accountId=/);
  assert.match(calls[0].url,/authProfile=falco-team/);
});

test('v2 discovery refuses to guess an account when Studio has no selected target', async () => {
  let calls=0;
  const handlers=createStudioCopilotHandlers({api:async()=>{calls++;return {accountId:ACCOUNT,workers:[]};}});
  const refused=await handlers['studio.workers.discover']({});
  assert.equal(refused.ok,false);
  assert.match(refused.message,/No default account will be substituted/);
  assert.equal(calls,0);
});

test('v2 local Worker load resolves omitted account/profile but never mutates the remote Worker', async () => {
  const calls=[];
  const handlers=createStudioCopilotHandlers({
    api:async (url,options={})=>{calls.push({url,options});return {folder:'falco-example',status:'loaded'};},
    getSelectedCloudflareContext:()=>({accountId:ACCOUNT,authProfile:'falco-team'}),
    refreshProjects:async()=>{}
  });
  const result=await handlers['studio.worker.load']({workerName:'falco-example'});
  assert.equal(result.ok,true);
  assert.equal(calls[0].options.data.accountId,ACCOUNT);
  assert.equal(calls[0].options.data.authProfile,'falco-team');
  assert.equal(result.data.remoteResourcesChanged,false);
});

test('v2 Worker load reports remote reconstruction without claiming a deployment',async()=>{
  const handlers=createStudioCopilotHandlers({
    api:async()=>({folder:'falco-recovered',status:'loaded',source:'remote-reconstructed',runtimeVersion:'1.12.0',
      localRuntimeVersion:'1.12.0',runtimeUpgradeRequired:false,sourceIntegrity:'manifest-matched',providerSecretConfigured:true}),
    getSelectedCloudflareContext:()=>({accountId:ACCOUNT,authProfile:'falco-team'}),
    refreshProjects:async()=>{},navigate:()=>true,loadManagedProject:async()=>{}
  });
  const result=await handlers['studio.worker.load']({workerName:'falco-recovered'});
  assert.equal(result.ok,true);
  assert.equal(result.data.folder,'falco-recovered');
  assert.equal(result.data.remoteResourcesChanged,false);
  assert.match(result.message,/reconstructed into a new local Factory project/i);
  assert.match(result.message,/no Worker or deployment was modified/i);
  assert.doesNotMatch(JSON.stringify(result),/secret value|Bearer\s+\S+/i);
});

test('v2 local Worker load fails closed rather than guessing when no account is selected', async () => {
  let calls=0;
  const handlers=createStudioCopilotHandlers({api:async()=>{calls++;return {};}});
  const refused=await handlers['studio.worker.load']({workerName:'falco-example'});
  assert.equal(refused.ok,false);
  assert.equal(refused.code,'invalid_load_target');
  assert.match(refused.message,/No Cloudflare account is selected/i);
  assert.equal(calls,0);
});
