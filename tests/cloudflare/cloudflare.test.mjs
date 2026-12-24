import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { normalizeCloudflareWorkers, mergeRemoteWithLocal, discoverCloudflareWorkers, findStaleLocalFalcoProjects, inspectCloudflareWorker } from '../../lib/cloudflare/cloudflare-workers.mjs';
import { createUiServer } from '../../lib/studio/ui-server.mjs';
import { normalizeConfig } from '../../lib/shared/args.mjs';
import { generate } from '../../lib/projects/generate.mjs';

const ID='0a5220fa1002c5f33c00f358bf5085b2';
const OTHER='abcdefabcdefabcdefabcdefabcdefab';
const SCRIPTS=[{id:'falco-example',created_on:'2026-11-21T12:00:00Z'},{id:'falco-example-workspace',modified_on:'2026-11-21T16:00:00Z'}];

function mock() { return SCRIPTS.map(x => ({name:x.id,createdOn:x.created_on||null,modifiedOn:x.modified_on||null})); }

async function makeServer(t, { withLocal=false, workerList=mock(), cloudWorks, inspectWorker }={}) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-cloud-list-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  if(withLocal){
    const c=normalizeConfig({name:'falco-example-workspace',business:'Example Workspace',provider:'gemini',model:'gemini-2.5-flash',origin:'http://localhost:3000','account-id':ID},root);
    Object.assign(c,{faq:'Test FAQ',instructions:'Test instructions'});
    await generate(c);
  }
  const calls=[];
  const server=createUiServer({root,port:0,runner:{cloudWorkers: cloudWorks || (async({accountId})=>{calls.push(accountId);return {accountId:accountId||ID,workers:workerList};}), ...(inspectWorker ? {inspectWorker} : {})}});
  const base=await server.listen();
  const bootstrap=await (await fetch(base+'/api/bootstrap')).json();
  t.after(()=>server.close());
  const get=async (uri)=>{const r=await fetch(base+uri);return {status:r.status,body:await r.json()};};
  const post=async (uri,data)=>{const r=await fetch(base+uri,{method:'POST',headers:{'Content-Type':'application/json','X-Falco-Local-Token':bootstrap.token,Origin:base},body:JSON.stringify(data)});return {status:r.status,body:await r.json()};};
  return {root,base,get,post,calls};
}

test('Cloudflare list normalizes Worker IDs and excludes API token or unknown fields',()=>{
  const result=normalizeCloudflareWorkers([
    {id:'falco-example',token:'SECRET_DO_NOT_EXPOSE',created_on:'2026-11-21T12:00:00Z'},
    {id:'falco-example'}, {id:'falco-bakery',created_on:'bad'},
    {id:'fox-example'}, {id:'foxold'}, {id:'falcoold'}, {id:'falco'}, {id:'Falco-uppercase'},
    {id:'../../invalid'}, {}, null,
  ]);
  assert.deepEqual(result.map(x=>x.name), ['falco-bakery','falco-example','fox-example']);
  assert.equal(result[0].createdOn,null);
  assert.ok(!JSON.stringify(result).includes('SECRET_DO_NOT_EXPOSE'));
  assert.throws(()=>normalizeCloudflareWorkers({result:[]}),/unexpected/);
});

test('read-only discoverCloudflareWorkers retrieves scripts through Cloudflare account API',async()=>{
  let calledEndpoint,calledAccount;
  const result=await discoverCloudflareWorkers({accountId:ID,
    sessionProvider:async ({accountId})=>({accountId,token:'secret'}),
    cloudflareGet:async (session,endpoint)=>{
      calledEndpoint=endpoint;calledAccount=session.accountId;
      return {found:true,result:SCRIPTS};
    },
  });
  assert.equal(calledEndpoint,'/workers/scripts?page=1&per_page=1000');assert.equal(calledAccount,ID);
  assert.deepEqual(result.workers.map(x=>x.name),['falco-example','falco-example-workspace']);
  assert.ok(!JSON.stringify(result).includes('secret'));
  await assert.rejects(discoverCloudflareWorkers({accountId:'oops'}),/Account ID/);
});

test('Worker discovery exhausts pagination before reporting a complete inventory',async()=>{
  const calls=[];
  const result=await discoverCloudflareWorkers({accountId:ID,
    sessionProvider:async ({accountId})=>({accountId,token:'secret'}),
    cloudflareGet:async (session,endpoint)=>{
      calls.push(endpoint);
      if (endpoint.includes('?page=1&')) return {found:true,result:[{id:'falco-first'}],resultInfo:{total_pages:2}};
      if (endpoint.includes('?page=2&')) return {found:true,result:[{id:'falco-second'}],resultInfo:{total_pages:2}};
      throw new Error('unexpected page');
    }});
  assert.equal(result.inventoryComplete,true);
  assert.deepEqual(result.workers.map(worker=>worker.name),['falco-first','falco-second']);
  assert.deepEqual(calls,['/workers/scripts?page=1&per_page=1000','/workers/scripts?page=2&per_page=1000']);
});

test('Worker discovery refuses to claim completeness when pagination fails',async()=>{
  await assert.rejects(discoverCloudflareWorkers({accountId:ID,
    sessionProvider:async ({accountId})=>({accountId,token:'secret'}),
    cloudflareGet:async (_session,endpoint)=>endpoint.includes('?page=1&')
      ? {found:true,result:[{id:'falco-first'}],resultInfo:{total_pages:2}}
      : {found:false}}),/pagination failed/);
});

test('Studio inventory excludes unrelated Cloudflare Workers even if a discovery adapter returns them',async t=>{
  const e=await makeServer(t,{workerList:[...mock(),{name:'fox-example'},{name:'foxold'},{name:'other-worker'},{name:'falcoold'},{name:'falco'}]});
  const response=await e.get('/api/cloudflare/workers');
  assert.equal(response.status,200);
  assert.deepEqual(response.body.workers.map(worker=>worker.name),['falco-example','falco-example-workspace','fox-example']);
});

test('remote-only Workers still display even with no local projects',async t=>{
  const e=await makeServer(t);
  const response=await e.get('/api/cloudflare/workers');
  assert.equal(response.status,200);
  assert.equal(response.body.accountId,ID);
  assert.equal(response.body.workers.length,2);
  assert.ok(response.body.workers.every(x=>x.source==='remote-only' && !x.editable && x.folder===null));
  assert.deepEqual(e.calls,['']);
  assert.equal((await e.get('/api/projects')).body.projects.length,0);
});

test('matching local source is editable; remote-only remains read-only',async t=>{
  const e=await makeServer(t,{withLocal:true});
  const body=(await e.get(`/api/cloudflare/workers?accountId=${ID}`)).body;
  const mockRow=body.workers.find(x=>x.name==='falco-example');
  const geminiRow=body.workers.find(x=>x.name==='falco-example-workspace');
  assert.equal(mockRow.source,'remote-only');assert.equal(mockRow.editable,false);
  assert.equal(geminiRow.source,'linked');assert.equal(geminiRow.editable,true);
  assert.equal(geminiRow.folder,'falco-example-workspace');
  assert.equal(geminiRow.provider,'gemini');
});

test('stale local detection is account-scoped and ignores remote Falco projects',()=>{
  const locals=[
    {folder:'falco-gone',name:'falco-gone',accountId:ID,business:'Gone'},
    {folder:'falco-live',name:'falco-live',accountId:ID,business:'Live'},
    {folder:'falco-other',name:'falco-other',accountId:OTHER,business:'Other account'},
    {folder:'falco-unassigned',name:'falco-unassigned',accountId:'',business:'Unassigned'},
    {folder:'foreign-worker',name:'other-worker',accountId:ID,business:'Not a Falco or Fox'},
  ];
  const stale=findStaleLocalFalcoProjects([{name:'falco-live'}],locals,ID);
  assert.deepEqual(stale,[{folder:'falco-gone',name:'falco-gone',business:'Gone',provider:null}]);
});

test('account inventory reports only stale local Falco projects for that account',async t=>{
  const e=await makeServer(t,{withLocal:true,workerList:[{name:'falco-example'}]});
  const response=await e.get(`/api/cloudflare/workers?accountId=${ID}`);
  assert.equal(response.status,200);
  assert.equal(response.body.inventoryComplete,true);
  assert.deepEqual(response.body.staleLocalProjects,[{folder:'falco-example-workspace',name:'falco-example-workspace',business:'Example Workspace',provider:'gemini'}]);
});

test('confirmed stale cleanup removes only local project data and leaves Cloudflare unchanged',async t=>{
  const e=await makeServer(t,{withLocal:true,workerList:[{name:'falco-example'}]});
  const other=normalizeConfig({name:'falco-other-account',business:'Other Account',provider:'anthropic',model:'claude-sonnet-4-6',origin:'http://localhost:3000','account-id':OTHER},e.root);
  Object.assign(other,{faq:'Keep me',instructions:'Keep this project'}); await generate(other);
  const staleFolder=path.join(e.root,'.generated','falco-example-workspace');
  const otherFolder=path.join(e.root,'.generated','falco-other-account');
  const operationDir=path.join(e.root,'.falco-operations','falco-example-workspace');
  await fs.mkdir(operationDir,{recursive:true}); await fs.writeFile(path.join(operationDir,'history.json'),'{}');
  const listed=await e.get(`/api/cloudflare/workers?accountId=${ID}`);
  const result=await e.post('/api/cloudflare/workers/prune-local',{accountId:ID,projects:listed.body.staleLocalProjects.map(({folder,name})=>({folder,name})),acknowledge:'DELETE LOCAL PROJECTS'});
  assert.equal(result.status,200);
  assert.equal(result.body.remoteResourcesChanged,false);
  assert.deepEqual(result.body.deleted.map(item=>item.name),['falco-example-workspace']);
  await assert.rejects(fs.stat(staleFolder),{code:'ENOENT'});
  await assert.rejects(fs.stat(operationDir),{code:'ENOENT'});
  assert.ok((await fs.stat(otherFolder)).isDirectory());
  assert.deepEqual((await e.get(`/api/cloudflare/workers?accountId=${ID}`)).body.workers.map(worker=>worker.name),['falco-example']);
});

test('stale cleanup rechecks Cloudflare and refuses deletion if the Worker reappears',async t=>{
  let checks=0;
  const e=await makeServer(t,{withLocal:true,cloudWorks:async({accountId})=>({accountId:accountId||ID,workers:++checks===1?[{name:'falco-example'}]:[{name:'falco-example'},{name:'falco-example-workspace'}],inventoryComplete:true})});
  const listed=await e.get(`/api/cloudflare/workers?accountId=${ID}`);
  assert.equal(listed.body.staleLocalProjects.length,1);
  const result=await e.post('/api/cloudflare/workers/prune-local',{accountId:ID,projects:listed.body.staleLocalProjects.map(({folder,name})=>({folder,name})),acknowledge:'DELETE LOCAL PROJECTS'});
  assert.equal(result.status,409);
  assert.match(result.body.error,/present again/);
  assert.ok((await fs.stat(path.join(e.root,'.generated','falco-example-workspace'))).isDirectory());
});

test('account mismatch cannot be presented as editable',async t=>{
  const e=await makeServer(t,{withLocal:true,cloudWorks:async()=>({accountId:OTHER,workers:mock()})});
  const body=(await e.get(`/api/cloudflare/workers?accountId=${OTHER}`)).body;
  const gemini=body.workers.find(x=>x.name==='falco-example-workspace');
  assert.equal(gemini.source,'account-mismatch');assert.equal(gemini.editable,false);
});

test('invalid account IDs rejected before Cloudflare request',async t=>{
  const e=await makeServer(t);
  const r=await e.get('/api/cloudflare/workers?accountId=../oops');
  assert.equal(r.status,400);
  assert.match(r.body.error,/Account ID/);
  assert.equal(e.calls.length,0);
});

test('Cloudflare errors are visible, not presented as empty account',async t=>{
  const e=await makeServer(t,{cloudWorks:async()=>{throw new Error('Cloudflare API HTTP 403. Check permissions.');}});
  const r=await e.get('/api/cloudflare/workers');
  assert.notEqual(r.status,200);
  assert.match(r.body.error,/403/);
});

test('linking a remote Worker refuses a source with wrong Worker name or account ID',async t=>{
  const e=await makeServer(t,{withLocal:true});
  const dest=await fs.mkdtemp(path.join(os.tmpdir(),'falco-cloud-import-'));
  t.after(()=>fs.rm(dest,{recursive:true,force:true}));
  const {importLocalProject}=await import('../../lib/projects/projects.mjs');
  const source=path.join(e.root,'.generated','falco-example-workspace');
  await assert.rejects(importLocalProject(dest,source,{expectedName:'falco-example',expectedAccountId:ID}),/does not match/);
  await assert.rejects(importLocalProject(dest,source,{expectedName:'falco-example-workspace',expectedAccountId:OTHER}),/different Cloudflare account/);
  await assert.rejects(fs.stat(path.join(dest,'.generated','falco-example-workspace')),/ENOENT/);
  assert.equal((await fs.readFile(path.join(source,'wrangler.json'),'utf8')).includes(ID),true);
});


test('Cloudflare auth diagnostics endpoint returns safe metadata only',async t=>{
  const e=await makeServer(t);
  // The default endpoint is allowed to report unauthenticated state without leaking raw Wrangler output.
  const r=await e.get('/api/cloudflare');
  assert.equal(r.status,200);
  assert.equal(typeof r.body.connected,'boolean');
  assert.ok(r.body.permissions);
  assert.ok(!JSON.stringify(r.body).includes('token'));
});

test('merger isolates Workers from separate accounts',()=>{
  const linked={name:'falco-one',folder:'falco-one',accountId:ID,business:'Alpha',provider:'mock'};
  const list=[{name:'falco-one'}];
  assert.equal(mergeRemoteWithLocal(list,[linked],ID)[0].source,'linked');
  assert.equal(mergeRemoteWithLocal(list,[linked],OTHER)[0].source,'account-mismatch');
});


test('Cloudflare Worker inspection returns useful deployment and health metadata without binding values',async()=>{
  const calls=[];
  const result=await inspectCloudflareWorker({accountId:ID,name:'falco-example',authProfile:'team',
    sessionProvider:async input=>{assert.deepEqual(input,{accountId:ID,authProfile:'team'});return {accountId:ID,token:'never-return-this'};},
    cloudflareGet:async (_session,endpoint)=>{
      calls.push(endpoint);
      if(endpoint==='/workers/scripts/falco-example')return {found:true};
      if(endpoint.endsWith('/deployments'))return {found:true,result:{deployments:[{id:'deployment-123',created_on:'2026-12-01T12:00:00Z',source:'api',versions:[{version_id:'version-abc',percentage:100}]}]}};
      if(endpoint.endsWith('/settings'))return {found:true,result:{compatibility_date:'2026-11-30',compatibility_flags:['nodejs_compat'],usage_model:'standard',observability:{enabled:true},bindings:[{name:'PROVIDER_API_KEY',type:'secret_text',text:'DO_NOT_LEAK'},{name:'CLIENT_ACTIONS_JSON',type:'plain_text',text:'ALSO_DO_NOT_LEAK'}]}};
      if(endpoint==='/workers/subdomain')return {found:true,result:{subdomain:'demo-account'}};
      throw Error('unexpected Cloudflare endpoint '+endpoint);
    },
    fetcher:async (url,options)=>{assert.equal(url,'https://falco-example.demo-account.workers.dev/health');assert.equal(options.method,'GET');return Response.json({status:'ok',service:'falco',business:'Example Workspace',runtimeVersion:'1.10.1'});},
    now:()=>new Date('2026-12-01T12:30:00Z')
  });
  assert.deepEqual(calls,['/workers/scripts/falco-example','/workers/scripts/falco-example/deployments','/workers/scripts/falco-example/settings','/workers/subdomain']);
  assert.equal(result.name,'falco-example');assert.equal(result.accountId,ID);
  assert.equal(result.endpoint,'https://falco-example.demo-account.workers.dev');
  assert.equal(result.deployment.id,'deployment-123');assert.deepEqual(result.deployment.versions,[{id:'version-abc',percentage:100}]);
  assert.equal(result.settings.compatibilityDate,'2026-11-30');assert.equal(result.settings.observabilityEnabled,true);
  assert.deepEqual(result.settings.bindings,[{name:'PROVIDER_API_KEY',type:'secret_text'},{name:'CLIENT_ACTIONS_JSON',type:'plain_text'}]);
  assert.equal(result.health.status,'healthy');assert.equal(result.health.httpStatus,200);assert.equal(result.health.bodyStatus,'ok');assert.equal(result.health.runtimeVersion,'1.10.1');
  assert.equal(result.inspectedAt,'2026-12-01T12:30:00.000Z');
  assert.ok(!JSON.stringify(result).includes('DO_NOT_LEAK'));assert.ok(!JSON.stringify(result).includes('ALSO_DO_NOT_LEAK'));assert.ok(!JSON.stringify(result).includes('never-return-this'));
});

test('Cloudflare Worker inspection degrades safely when health or optional metadata is unavailable',async()=>{
  const result=await inspectCloudflareWorker({accountId:ID,name:'falco-example',
    sessionProvider:async ({accountId})=>({accountId,token:'secret'}),
    cloudflareGet:async (_session,endpoint)=>endpoint==='/workers/scripts/falco-example'?{found:true}
      :endpoint==='/workers/subdomain'?{found:true,result:{subdomain:'demo-account'}}:{found:false},
    fetcher:async()=>{throw Error('network detail should not be returned');}
  });
  assert.equal(result.deployment.status,'unavailable');assert.equal(result.settings.status,'unavailable');
  assert.equal(result.health.status,'unreachable');assert.doesNotMatch(JSON.stringify(result),/network detail|secret/);
});



test('Worker inspection separates HTTP transport success from an unhealthy health body',async()=>{
  const result=await inspectCloudflareWorker({accountId:ID,name:'falco-degraded',
    sessionProvider:async({accountId})=>({accountId,token:'secret'}),
    cloudflareGet:async(_session,endpoint)=>endpoint==='/workers/scripts/falco-degraded'?{found:true}
      :endpoint==='/workers/subdomain'?{found:true,result:{subdomain:'demo-account'}}:{found:false},
    fetcher:async()=>new Response(JSON.stringify({status:'degraded',service:'falco',error:'fallback_secret_missing'}),{status:200,headers:{'Content-Type':'application/json'}})
  });
  assert.equal(result.health.status,'unhealthy');
  assert.equal(result.health.httpStatus,200);
  assert.equal(result.health.bodyStatus,'degraded');
  assert.equal(result.health.error,'fallback_secret_missing');
  assert.equal(result.health.runtimeVersion,null,'missing runtime version must not be inferred');
});

test('Cloudflare Worker inspection refuses invalid names and account mismatches before reading metadata',async()=>{
  await assert.rejects(inspectCloudflareWorker({accountId:ID,name:'other-worker'}),/valid Falco Worker/);
  await assert.rejects(inspectCloudflareWorker({accountId:ID,name:'falco-example',sessionProvider:async()=>({accountId:OTHER,token:'secret'})}),/account mismatch/);
});

test('read-only Cloudflare Worker inspection route validates identity and returns only inspection data',async t=>{
  const e=await makeServer(t,{inspectWorker:async input=>({name:input.name,accountId:input.accountId,endpoint:'https://falco-example.demo.workers.dev',health:{status:'healthy'}})});
  const good=await e.get(`/api/cloudflare/workers/inspect?accountId=${ID}&name=falco-example&authProfile=team`);
  assert.equal(good.status,200);assert.equal(good.body.health.status,'healthy');
  assert.equal((await e.get(`/api/cloudflare/workers/inspect?accountId=${ID}&name=other-worker`)).status,400);
  assert.equal((await e.get(`/api/cloudflare/workers/inspect?accountId=${ID}&name=fox-example`)).status,200);
});
