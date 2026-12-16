import test from 'node:test';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createUiServer } from '../../lib/studio/ui-server.mjs';
import { normalizeConfig } from '../../lib/shared/args.mjs';
import { generate } from '../../lib/projects/generate.mjs';
import { readProject, previewChanges, listVersions, readVersion, importLocalProject, makeSnapshot } from '../../lib/projects/projects.mjs';
import { exportProject } from '../../lib/projects/management.mjs';
import { inflateRawSync } from 'node:zlib';

const base = { name:'falco-manage-test',business:'Managed Café',provider:'gemini',model:'gemini-2.5-flash',origin:'https://example.com',faq:'FAQ original',instructions:'Be helpful.' };
const accountId='1234567890abcdef1234567890abcdef';
const url='https://falco-manage-test.gtl-ai.workers.dev';
function unzipEntries(buffer){
  const files=new Map();let offset=0;
  while(offset+30<=buffer.length&&buffer.readUInt32LE(offset)===0x04034b50){
    const method=buffer.readUInt16LE(offset+8),compressed=buffer.readUInt32LE(offset+18),nameLength=buffer.readUInt16LE(offset+26),extraLength=buffer.readUInt16LE(offset+28);
    const name=buffer.subarray(offset+30,offset+30+nameLength).toString('utf8');
    const start=offset+30+nameLength+extraLength,end=start+compressed,bytes=buffer.subarray(start,end);
    files.set(name,(method===8?inflateRawSync(bytes):bytes).toString('utf8'));offset=end;
  }
  return files;
}
async function setup(t,{runner={}}={}) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-manage-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const c=normalizeConfig({name:base.name,business:base.business,provider:base.provider,model:base.model,origin:base.origin,'account-id':accountId},root);
  Object.assign(c,{faq:base.faq,instructions:base.instructions,historyEnabled:true});
  await generate(c);
  // v0.2 deploy persisted account ID in wrangler.json.
  const server=createUiServer({root,port:0,runner:{managedPreflight:async()=>{},deploy:async()=>({status:'deployed',url,secret:'preserved (not changed)'}),smoke:async()=>({health:{status:'ok'}}),...runner}});
  const origin=await server.listen();
  t.after(()=>server.close());
  const boot=await (await fetch(origin+'/api/bootstrap')).json();
  const request=async(route,data)=>{const response=await fetch(origin+route,{method:'POST',headers:{'Content-Type':'application/json',Origin:origin,'X-Falco-Local-Token':boot.token},body:JSON.stringify(data)});return {status:response.status,body:await response.json()};};
  const get=async(route)=>{const r=await fetch(origin+route);return {status:r.status,body:await r.json()};};
  const wait=async(id)=>{for(let i=0;i<100;i++){const r=await get('/api/jobs/'+id);if(['failed','partial','updated','restored'].includes(r.body.job.status))return r.body.job;await new Promise(done=>setTimeout(done,20));}throw Error('Timed out waiting for managed job')};
  return {root,c,server,origin,get,request,wait};
}

test('frontend welcome message saves locally without deploying and is used by subsequent project reads',async t=>{
  let deployCalls=0;const e=await setup(t,{runner:{deploy:async()=>{deployCalls++;return {status:'deployed',url};}}});
  const before=await readProject(e.root,base.name);
  const response=await e.request(`/api/projects/${base.name}/frontend-settings`,{revision:before.revision,confirmName:base.name,accountId,welcomeMessage:'Hola, ¿cómo puedo ayudarte?'});
  assert.equal(response.status,200);assert.equal(response.body.workerDeployed,false);assert.equal(response.body.remoteResourcesChanged,false);
  const after=await readProject(e.root,base.name);assert.equal(after.welcomeMessage,'Hola, ¿cómo puedo ayudarte?');assert.notEqual(after.revision,before.revision);assert.equal(deployCalls,0);
  const stale=await e.request(`/api/projects/${base.name}/frontend-settings`,{revision:before.revision,confirmName:base.name,accountId,welcomeMessage:'Stale'});
  assert.equal(stale.status,409);assert.equal((await readProject(e.root,base.name)).welcomeMessage,'Hola, ¿cómo puedo ayudarte?');
});

test('manage editor reads existing project and previews changes without writing',async t=>{
  const e=await setup(t);
  const listing=await e.get('/api/projects'); assert.equal(listing.body.projects.length,1);
  const details=await e.get('/api/projects/falco-manage-test');
  assert.equal(details.status,200);assert.equal(details.body.project.faq,base.faq);
  const revision=details.body.project.revision;
  const diff=await e.request('/api/projects/falco-manage-test/preview-update',{revision,faq:'FAQ original\nNew special',instructions:base.instructions});
  assert.equal(diff.status,200);assert.equal(diff.body.diff.faq.changed,true);
  assert.equal(diff.body.diff.instructions.changed,false);
  assert.equal((await readProject(e.root,base.name)).revision,revision);
});

test('update changes only knowledge, preserves secret and source code, archives prior version',async t=>{
  let deploymentArgs;let preflightCount=0;
  const e=await setup(t,{runner:{managedPreflight:async()=>{preflightCount++},deploy:async(c,args)=>{deploymentArgs={c,args};return {status:'deployed',url,secret:'preserved (not changed)'}}}});
  const codeBefore=await fs.readFile(path.join(e.c.output,'src/index.mjs'),'utf8');
  const wranglerBefore=await fs.readFile(path.join(e.c.output,'wrangler.json'),'utf8');
  const before=await readProject(e.root,base.name);
  const started=await e.request('/api/jobs',{mode:'update',folder:base.name,revision:before.revision,faq:'FAQ updated with new workflow notes',instructions:base.instructions});
  assert.equal(started.status,202);
  const job=await e.wait(started.body.job.id);
  assert.equal(job.status,'updated');assert.ok(job.backupId);assert.equal(preflightCount,1);
  assert.equal(deploymentArgs.args.preserveSecret,true);assert.equal(deploymentArgs.args.requireExisting,true);
  assert.equal(deploymentArgs.args.apiKey,undefined);
  assert.equal(await fs.readFile(path.join(e.c.output,'src/index.mjs'),'utf8'),codeBefore);
  assert.equal(await fs.readFile(path.join(e.c.output,'wrangler.json'),'utf8'),wranglerBefore);
  const changed=await readProject(e.root,base.name);assert.equal(changed.faq,'FAQ updated with new workflow notes');
  const versions=await listVersions(changed);assert.equal(versions.length,1);
  assert.equal((await readVersion(changed,job.backupId)).content.faq,base.faq);
  assert.ok(!JSON.stringify(job).includes('sensitive-test-api-key'));
});

test('restore previous version redeploys only prior knowledge and archives replaced version',async t=>{
  const e=await setup(t);
  const before=await readProject(e.root,base.name);
  let started=await e.request('/api/jobs',{mode:'update',folder:base.name,revision:before.revision,faq:'Now includes daily dishes',instructions:'New tone'});
  const updated=await e.wait(started.body.job.id);assert.equal(updated.status,'updated');
  const current=await readProject(e.root,base.name);
  started=await e.request('/api/jobs',{mode:'restore',folder:base.name,revision:current.revision,versionId:updated.backupId});
  const restored=await e.wait(started.body.job.id);assert.equal(restored.status,'restored');
  const p=await readProject(e.root,base.name);
  assert.equal(p.faq,base.faq);assert.equal(p.instructions,base.instructions);
  assert.equal((await listVersions(p)).length,2);
  assert.equal((await readVersion(p,restored.backupId)).content.faq,'Now includes daily dishes');
});

test('stale or unchanged edits rejected before a job is created',async t=>{
  const e=await setup(t);const p=await readProject(e.root,base.name);
  const noChange=await e.request('/api/jobs',{mode:'update',folder:p.folder,revision:p.revision,faq:p.faq,instructions:p.instructions});
  assert.equal(noChange.status,409);
  const stale=await e.request('/api/jobs',{mode:'update',folder:p.folder,revision:'0000000',faq:'new info',instructions:p.instructions});
  assert.equal(stale.status,409);
  assert.equal((await listVersions(p)).length,0);
});

test('preflight failure avoids any local write or backup',async t=>{
  const e=await setup(t,{runner:{managedPreflight:async()=>{throw Error('remote Worker not available')}}});
  const p=await readProject(e.root,base.name);
  const started=await e.request('/api/jobs',{mode:'update',folder:p.folder,revision:p.revision,faq:'Changed',instructions:p.instructions});
  const job=await e.wait(started.body.job.id);
  assert.equal(job.status,'failed');assert.match(job.error,/remote Worker/);
  assert.equal((await readProject(e.root,base.name)).revision,p.revision);
  assert.equal((await listVersions(p)).length,0);
});

test('managed settings independently validate and deploy fallback credentials without writing secrets to source or exports',async t=>{
  const providerChecks=[];let deployed;
  const e=await setup(t,{runner:{testProvider:async args=>{providerChecks.push(args);return {ok:true};},
    deploy:async(config,args)=>{deployed={config,args};return {status:'deployed',url,secret:'preserved',fallbackSecret:'configured'};}}});
  const current=await readProject(e.root,base.name);
  const started=await e.request('/api/jobs',{mode:'settings',folder:current.folder,revision:current.revision,confirmName:current.name,
    provider:current.provider,model:current.model,observability:false,budget:null,
    fallbackEnabled:true,fallbackProvider:'openai',fallbackModel:'gpt-fallback',fallbackOnRateLimit:false,
    fallbackApiKey:'fallback-private-key',fallbackPrecheck:true});
  assert.equal(started.status,202);
  assert.equal(JSON.stringify(started.body).includes('fallback-private-key'),false);
  const job=await e.wait(started.body.job.id);assert.equal(job.status,'updated',job.error);
  assert.equal(providerChecks.length,1);assert.equal(providerChecks[0].provider,'openai');
  assert.equal(providerChecks[0].model,'gpt-fallback');assert.equal(providerChecks[0].apiKey,'fallback-private-key');
  assert.equal(deployed.args.fallbackApiKey,'fallback-private-key');assert.equal(deployed.args.preserveFallbackSecret,false);
  const wrangler=JSON.parse(await fs.readFile(path.join(current.output,'wrangler.json'),'utf8'));
  assert.equal(wrangler.vars.FALCO_FALLBACK_ENABLED,'true');assert.equal(wrangler.vars.FALCO_FALLBACK_PROVIDER,'openai');
  assert.equal(wrangler.vars.FALCO_FALLBACK_MODEL,'gpt-fallback');assert.equal(wrangler.vars.FALCO_FALLBACK_SECRET_CONFIGURED,'true');
  assert.equal(JSON.stringify(wrangler).includes('fallback-private-key'),false);
  const updated=await readProject(e.root,base.name);assert.equal(updated.fallbackEnabled,true);assert.equal(updated.fallbackSecretConfigured,true);
  const backup=await exportProject(updated);
  const exported=unzipEntries(backup);const exportedConfig=[...exported.entries()].find(([name])=>name.endsWith('wrangler.json'))?.[1]??'';
  assert.match(exportedConfig,/FALCO_FALLBACK_ENABLED/);
  assert.doesNotMatch(exportedConfig,/FALCO_FALLBACK_SECRET_CONFIGURED/);
  assert.doesNotMatch(exportedConfig,/fallback-private-key/);
});



test('ordered fallback chain survives disable and re-enable without discarding its independent secrets',async t=>{
  const e=await setup(t);
  const file=path.join(e.c.output,'wrangler.json');
  const chain=[
    {provider:'openai',model:'gpt-4.1-mini',secretBinding:'FALCO_FALLBACK_1_API_KEY'},
    {provider:'anthropic',model:'claude-3-5-haiku',secretBinding:'FALCO_FALLBACK_2_API_KEY'}
  ];
  const wrangler=JSON.parse(await fs.readFile(file,'utf8'));
  Object.assign(wrangler.vars,{FALCO_FALLBACK_ENABLED:'true',FALCO_FALLBACK_PROVIDER:'openai',
    FALCO_FALLBACK_MODEL:'gpt-4.1-mini',FALCO_FALLBACK_SECRET_CONFIGURED:'true',
    FALCO_FALLBACK_CHAIN_JSON:JSON.stringify(chain)});
  await fs.writeFile(file,JSON.stringify(wrangler));
  let current=await readProject(e.root,base.name);
  assert.deepEqual(current.fallbackChain,chain);
  const common={folder:current.folder,revision:current.revision,confirmName:current.name,
    provider:current.provider,model:current.model,observability:false,budget:null,
    fallbackProvider:'openai',fallbackModel:'gpt-4.1-mini',fallbackOnRateLimit:false};
  let started=await e.request('/api/jobs',{mode:'settings',...common,fallbackEnabled:false});
  assert.equal(started.status,202);
  let job=await e.wait(started.body.job.id);assert.equal(job.status,'updated',job.error);
  current=await readProject(e.root,base.name);
  assert.equal(current.fallbackEnabled,false);
  assert.deepEqual(current.fallbackChain,chain);
  let config=JSON.parse(await fs.readFile(file,'utf8'));
  assert.equal(config.vars.FALCO_FALLBACK_ENABLED,'false');
  assert.deepEqual(JSON.parse(config.vars.FALCO_FALLBACK_CHAIN_JSON),chain);

  started=await e.request('/api/jobs',{mode:'settings',folder:current.folder,revision:current.revision,confirmName:current.name,
    provider:current.provider,model:current.model,observability:false,budget:null,
    fallbackEnabled:true,fallbackProvider:'openai',fallbackModel:'gpt-4.1-mini',fallbackOnRateLimit:false});
  assert.equal(started.status,202);
  job=await e.wait(started.body.job.id);assert.equal(job.status,'updated',job.error);
  current=await readProject(e.root,base.name);
  assert.equal(current.fallbackEnabled,true);
  assert.deepEqual(current.fallbackChain,chain);
  config=JSON.parse(await fs.readFile(file,'utf8'));
  assert.equal(config.vars.FALCO_FALLBACK_ENABLED,'true');
  assert.deepEqual(JSON.parse(config.vars.FALCO_FALLBACK_CHAIN_JSON),chain);
});

test('ordered fallback settings precheck changed tiers independently and deploy their temporary credentials',async t=>{
  const providerChecks=[];let deployed;let deployedCredentialReference;
  const e=await setup(t,{runner:{testProvider:async args=>{providerChecks.push({...args});return {ok:true};},
    deploy:async(config,args)=>{deployedCredentialReference=args.fallbackChainKeys;deployed={config,options:{fallbackApiKey:args.fallbackApiKey,
      fallbackChainKeys:{...(args.fallbackChainKeys??{})},preserveFallbackBindings:[...(args.preserveFallbackBindings??[])],
      preserveFallbackSecret:args.preserveFallbackSecret}};return {status:'deployed',url,secret:'preserved',fallbackSecret:'configured'};}}});
  const file=path.join(e.c.output,'wrangler.json');
  const oldChain=[
    {provider:'openai',model:'gpt-4.1-mini',secretBinding:'FALCO_FALLBACK_1_API_KEY'},
    {provider:'gemini',model:'gemini-2.5-flash',secretBinding:'FALCO_FALLBACK_2_API_KEY'}
  ];
  const wrangler=JSON.parse(await fs.readFile(file,'utf8'));
  Object.assign(wrangler.vars,{FALCO_FALLBACK_ENABLED:'true',FALCO_FALLBACK_PROVIDER:'openai',
    FALCO_FALLBACK_MODEL:'gpt-4.1-mini',FALCO_FALLBACK_SECRET_CONFIGURED:'true',
    FALCO_FALLBACK_CHAIN_JSON:JSON.stringify(oldChain)});
  await fs.writeFile(file,JSON.stringify(wrangler));
  const current=await readProject(e.root,base.name);
  const nextChain=[oldChain[0],
    {provider:'anthropic',model:'claude-3-5-haiku',secretBinding:'FALCO_FALLBACK_2_API_KEY',onRateLimit:true},
    {provider:'gemini',model:'gemini-2.5-flash-lite',secretBinding:'FALCO_FALLBACK_3_API_KEY'}];
  const tierTwoKey='tier-two-private-key';const tierThreeKey='tier-three-private-key';
  const started=await e.request('/api/jobs',{mode:'settings',folder:current.folder,revision:current.revision,confirmName:current.name,
    provider:current.provider,model:current.model,observability:false,budget:null,
    fallbackEnabled:true,fallbackProvider:'openai',fallbackModel:'gpt-4.1-mini',fallbackChain:nextChain,
    fallbackChainKeys:{FALCO_FALLBACK_2_API_KEY:tierTwoKey,FALCO_FALLBACK_3_API_KEY:tierThreeKey},fallbackPrecheck:true});
  assert.equal(started.status,202,JSON.stringify(started.body));
  assert.equal(JSON.stringify(started.body).includes(tierTwoKey),false);
  assert.equal(JSON.stringify(started.body).includes(tierThreeKey),false);
  const job=await e.wait(started.body.job.id);assert.equal(job.status,'updated',job.error);
  const operationDir=path.join(e.root,'.falco-operations',base.name);
  for(let attempt=0;attempt<100;attempt++){
    const files=await fs.readdir(operationDir).catch(()=>[]);
    if(files.includes(job.id+'.json'))break;
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.ok((await fs.readdir(operationDir)).includes(job.id+'.json'),'wait until the managed job finalizer has completed');
  assert.deepEqual(providerChecks.map(item=>({provider:item.provider,model:item.model})),[
    {provider:'anthropic',model:'claude-3-5-haiku'},
    {provider:'gemini',model:'gemini-2.5-flash-lite'}
  ]);
  assert.equal(providerChecks[0].apiKey,tierTwoKey);assert.equal(providerChecks[1].apiKey,tierThreeKey);
  assert.deepEqual(deployed.config.fallbackChain,nextChain);
  assert.equal(deployed.options.fallbackApiKey,undefined);
  assert.deepEqual(deployed.options.fallbackChainKeys,{
    FALCO_FALLBACK_2_API_KEY:tierTwoKey,FALCO_FALLBACK_3_API_KEY:tierThreeKey
  });
  assert.deepEqual(deployedCredentialReference,{FALCO_FALLBACK_2_API_KEY:'',FALCO_FALLBACK_3_API_KEY:''},
    'the normalized request-scoped credential object is cleared after deployment returns');
  assert.deepEqual(deployed.options.preserveFallbackBindings,['FALCO_FALLBACK_1_API_KEY']);
  const saved=JSON.parse(await fs.readFile(file,'utf8'));
  assert.deepEqual(JSON.parse(saved.vars.FALCO_FALLBACK_CHAIN_JSON),nextChain);
  assert.equal(saved.vars.FALCO_FALLBACK_SECRET_CONFIGURED,'true');
  assert.doesNotMatch(JSON.stringify(saved),/tier-two-private-key|tier-three-private-key/);
  assert.doesNotMatch(JSON.stringify(job),/tier-two-private-key|tier-three-private-key/);
  const exported=unzipEntries(await exportProject(await readProject(e.root,base.name)));
  assert.doesNotMatch([...exported.values()].join('\n'),/tier-two-private-key|tier-three-private-key/);
});

test('switching an ordered chain back to legacy fallback requires a separate legacy credential',async t=>{
  const providerChecks=[];let deployed;
  const e=await setup(t,{runner:{testProvider:async args=>{providerChecks.push({...args});return {ok:true};},
    deploy:async(config,args)=>{deployed={config,args:{fallbackApiKey:args.fallbackApiKey,fallbackChainKeys:{...(args.fallbackChainKeys??{})}}};
      return {status:'deployed',url,secret:'preserved',fallbackSecret:'configured'};}}});
  const file=path.join(e.c.output,'wrangler.json');
  const oldChain=[{provider:'openai',model:'gpt-4.1-mini',secretBinding:'FALCO_FALLBACK_1_API_KEY'}];
  const wrangler=JSON.parse(await fs.readFile(file,'utf8'));
  Object.assign(wrangler.vars,{FALCO_FALLBACK_ENABLED:'true',FALCO_FALLBACK_PROVIDER:'openai',
    FALCO_FALLBACK_MODEL:'gpt-4.1-mini',FALCO_FALLBACK_SECRET_CONFIGURED:'true',FALCO_FALLBACK_CHAIN_JSON:JSON.stringify(oldChain)});
  await fs.writeFile(file,JSON.stringify(wrangler));
  const current=await readProject(e.root,base.name);
  const request={mode:'settings',folder:current.folder,revision:current.revision,confirmName:current.name,
    provider:current.provider,model:current.model,observability:false,budget:null,fallbackEnabled:true,
    fallbackProvider:'openai',fallbackModel:'gpt-4.1-mini',fallbackChain:[]};
  const refused=await e.request('/api/jobs',request);
  assert.equal(refused.status,400);assert.match(refused.body.error,/legacy fallback API key/i);
  const accepted=await e.request('/api/jobs',{...request,fallbackApiKey:'legacy-fallback-private-key',fallbackPrecheck:true});
  assert.equal(accepted.status,202,JSON.stringify(accepted.body));
  const job=await e.wait(accepted.body.job.id);assert.equal(job.status,'updated',job.error);
  assert.deepEqual(providerChecks.map(item=>({provider:item.provider,model:item.model,apiKey:item.apiKey})),[
    {provider:'openai',model:'gpt-4.1-mini',apiKey:'legacy-fallback-private-key'}
  ]);
  assert.equal(deployed.args.fallbackApiKey,'legacy-fallback-private-key');
  assert.deepEqual(deployed.config.fallbackChain,[]);
  const saved=JSON.parse(await fs.readFile(file,'utf8'));
  assert.equal(saved.vars.FALCO_FALLBACK_CHAIN_JSON,undefined);
  assert.equal(saved.vars.FALCO_FALLBACK_SECRET_CONFIGURED,'true');
  assert.doesNotMatch(JSON.stringify(saved),/legacy-fallback-private-key/);
});

test('changed ordered fallback tiers cannot be enabled without their own credentials',async t=>{
  const e=await setup(t);
  const file=path.join(e.c.output,'wrangler.json');
  const oldChain=[{provider:'openai',model:'gpt-4.1-mini',secretBinding:'FALCO_FALLBACK_1_API_KEY'}];
  const wrangler=JSON.parse(await fs.readFile(file,'utf8'));
  Object.assign(wrangler.vars,{FALCO_FALLBACK_ENABLED:'true',FALCO_FALLBACK_PROVIDER:'openai',
    FALCO_FALLBACK_MODEL:'gpt-4.1-mini',FALCO_FALLBACK_SECRET_CONFIGURED:'true',
    FALCO_FALLBACK_CHAIN_JSON:JSON.stringify(oldChain)});
  await fs.writeFile(file,JSON.stringify(wrangler));
  const current=await readProject(e.root,base.name);
  const changed=[{provider:'anthropic',model:'claude-3-5-haiku',secretBinding:'FALCO_FALLBACK_1_API_KEY'}];
  const result=await e.request('/api/jobs',{mode:'settings',folder:current.folder,revision:current.revision,confirmName:current.name,
    provider:current.provider,model:current.model,observability:false,budget:null,fallbackEnabled:true,
    fallbackProvider:'anthropic',fallbackModel:'claude-3-5-haiku',fallbackChain:changed});
  assert.equal(result.status,400);assert.match(result.body.error,/tier 1/);
  assert.equal((await readProject(e.root,base.name)).fallbackChain[0].provider,'openai');
});

test('enabling fallback without a new or saved fallback secret is rejected before creating a job',async t=>{
  const e=await setup(t);const p=await readProject(e.root,base.name);
  const result=await e.request('/api/jobs',{mode:'settings',folder:p.folder,revision:p.revision,confirmName:p.name,
    provider:p.provider,model:p.model,fallbackEnabled:true,fallbackProvider:'openai',fallbackModel:'gpt-fallback',fallbackOnRateLimit:false});
  assert.equal(result.status,400);assert.match(result.body.error,/fallback secret/i);
});

test('fallback secret rotation requires an independent preflight and updates only the dedicated secret',async t=>{
  let checked,rotated;
  const e=await setup(t,{runner:{testProvider:async args=>{checked=args;return {ok:true};},
    replaceFallbackSecret:async(project,options)=>{rotated={project,options};return {status:'deployed',url,secret:'preserved',fallbackSecret:'configured'};}}});
  const p=await readProject(e.root,base.name);
  const file=path.join(p.output,'wrangler.json');const config=JSON.parse(await fs.readFile(file,'utf8'));
  config.vars.FALCO_FALLBACK_ENABLED='true';config.vars.FALCO_FALLBACK_PROVIDER='openai';config.vars.FALCO_FALLBACK_MODEL='gpt-fallback';
  config.vars.FALCO_FALLBACK_SECRET_CONFIGURED='true';await fs.writeFile(file,JSON.stringify(config));
  const current=await readProject(e.root,base.name);
  const started=await e.request('/api/jobs',{mode:'replace-fallback-secret',folder:current.folder,revision:current.revision,confirmName:current.name,
    fallbackApiKey:'new-fallback-private-key',fallbackPrecheck:true});
  assert.equal(started.status,202);assert.equal(JSON.stringify(started.body).includes('new-fallback-private-key'),false);
  const job=await e.wait(started.body.job.id);assert.equal(job.status,'updated',job.error);
  assert.equal(checked.provider,'openai');assert.equal(checked.model,'gpt-fallback');assert.equal(checked.apiKey,'new-fallback-private-key');
  assert.equal(rotated.options.apiKey,'new-fallback-private-key');
  const after=JSON.parse(await fs.readFile(file,'utf8'));
  assert.equal(after.vars.FALCO_FALLBACK_SECRET_CONFIGURED,'true');
  assert.equal(JSON.stringify(after).includes('new-fallback-private-key'),false);
});

test('disabling fallback preserves its existing secret binding metadata for safe re-enablement',async t=>{
  let deployOptions;
  const e=await setup(t,{runner:{deploy:async(_config,options)=>{deployOptions=options;return {status:'deployed',url,secret:'preserved'};}}});
  const p=await readProject(e.root,base.name);const file=path.join(p.output,'wrangler.json');
  const wrangler=JSON.parse(await fs.readFile(file,'utf8'));
  Object.assign(wrangler.vars,{FALCO_FALLBACK_ENABLED:'true',FALCO_FALLBACK_PROVIDER:'openai',FALCO_FALLBACK_MODEL:'gpt-fallback',FALCO_FALLBACK_SECRET_CONFIGURED:'true'});
  await fs.writeFile(file,JSON.stringify(wrangler));
  const current=await readProject(e.root,base.name);
  const started=await e.request('/api/jobs',{mode:'settings',folder:current.folder,revision:current.revision,confirmName:current.name,
    provider:current.provider,model:current.model,fallbackEnabled:false,fallbackProvider:'openai',fallbackModel:'gpt-fallback',fallbackOnRateLimit:false});
  assert.equal(started.status,202);const job=await e.wait(started.body.job.id);assert.equal(job.status,'updated',job.error);
  assert.equal(deployOptions.preserveFallbackSecret,true);
  const updated=await readProject(e.root,base.name);assert.equal(updated.fallbackEnabled,false);assert.equal(updated.fallbackSecretConfigured,true);
  assert.equal(updated.fallbackProvider,'openai');assert.equal(updated.fallbackModel,'gpt-fallback');
});

test('re-enabling a disabled fallback with the same saved target preserves its existing secret',async t=>{
  let deployOptions;
  const e=await setup(t,{runner:{deploy:async(_config,options)=>{deployOptions=options;return {status:'deployed',url,secret:'preserved'};}}});
  const p=await readProject(e.root,base.name);const file=path.join(p.output,'wrangler.json');
  const wrangler=JSON.parse(await fs.readFile(file,'utf8'));
  Object.assign(wrangler.vars,{FALCO_FALLBACK_ENABLED:'false',FALCO_FALLBACK_PROVIDER:'openai',FALCO_FALLBACK_MODEL:'gpt-fallback',FALCO_FALLBACK_SECRET_CONFIGURED:'true'});
  await fs.writeFile(file,JSON.stringify(wrangler));
  const current=await readProject(e.root,base.name);
  const started=await e.request('/api/jobs',{mode:'settings',folder:current.folder,revision:current.revision,confirmName:current.name,
    provider:current.provider,model:current.model,fallbackEnabled:true,fallbackProvider:'openai',fallbackModel:'gpt-fallback',fallbackOnRateLimit:false});
  assert.equal(started.status,202);const job=await e.wait(started.body.job.id);assert.equal(job.status,'updated',job.error);
  assert.equal(deployOptions.preserveFallbackSecret,true);assert.equal(deployOptions.fallbackApiKey,undefined);
  const updated=await readProject(e.root,base.name);assert.equal(updated.fallbackEnabled,true);assert.equal(updated.fallbackSecretConfigured,true);
});

test('changing an enabled fallback model requires a new independently checked credential',async t=>{
  const e=await setup(t);const p=await readProject(e.root,base.name);const file=path.join(p.output,'wrangler.json');
  const wrangler=JSON.parse(await fs.readFile(file,'utf8'));
  Object.assign(wrangler.vars,{FALCO_FALLBACK_ENABLED:'true',FALCO_FALLBACK_PROVIDER:'openai',FALCO_FALLBACK_MODEL:'gpt-fallback',FALCO_FALLBACK_SECRET_CONFIGURED:'true'});
  await fs.writeFile(file,JSON.stringify(wrangler));const current=await readProject(e.root,base.name);
  const result=await e.request('/api/jobs',{mode:'settings',folder:current.folder,revision:current.revision,confirmName:current.name,
    provider:current.provider,model:current.model,fallbackEnabled:true,fallbackProvider:'openai',fallbackModel:'gpt-fallback-new',fallbackOnRateLimit:false});
  assert.equal(result.status,400);assert.match(result.body.error,/fallback API key/i);
});

test('deployment failure after local changes creates PARTIAL with recoverable snapshot',async t=>{
  const e=await setup(t,{runner:{deploy:async()=>{throw Error('Wrangler failed');}}});
  const p=await readProject(e.root,base.name);
  const started=await e.request('/api/jobs',{mode:'update',folder:p.folder,revision:p.revision,faq:'Changed',instructions:p.instructions});
  const job=await e.wait(started.body.job.id);
  assert.equal(job.status,'partial');assert.equal(job.partial,true);assert.ok(job.backupId);
  assert.equal((await listVersions(p)).length,1);
});

test('import from old v0.2 folder copies managed files without touching the original or cloud',async t=>{
  const e=await setup(t);
  const dest=await fs.mkdtemp(path.join(os.tmpdir(),'falco-import-other-'));
  t.after(()=>fs.rm(dest,{recursive:true,force:true}));
  const source=e.c.output;
  await makeSnapshot(await readProject(e.root,base.name),'before_upgrade');
  const imported=await importLocalProject(dest,source);
  assert.equal((await listVersions(imported)).length,0, 'local content history is not imported to another Studio installation');
  assert.equal(imported.historyEnabled,false);
  assert.equal(imported.name,base.name);
  assert.equal(imported.faq,base.faq);
  assert.equal((await readProject(e.root,base.name)).faq,base.faq);
  await assert.rejects(importLocalProject(dest,source),/already exists/);
  await fs.writeFile(path.join(dest,'.generated','falco-manage-test','src/business-context.mjs'),'tampered');
  assert.equal((await readProject(e.root,base.name)).faq,base.faq);
});


test('local history is opt-in, content-only, capped at three versions and expires after seven days', async t => {
  const e = await setup(t);
  const project = await readProject(e.root, base.name);
  const snapshots = [];
  for (let i = 0; i < 4; i++) { snapshots.push(await makeSnapshot(project, 'test')); await new Promise(resolve => setTimeout(resolve, 3)); }
  const historyDir = path.join(project.output, '.falco-content-history');
  const versions = await listVersions(project);
  assert.equal(versions.length, 3);
  assert.ok(!versions.some(item => item.id === snapshots[0].id));
  const current = await readVersion(project, versions[0].id);
  assert.deepEqual(Object.keys(current).sort(), ['content','createdAt','id','schema']);
  assert.deepEqual(Object.keys(current.content).sort(), ['actions','faq','instructions']);
  const expiredId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  await fs.writeFile(path.join(historyDir, expiredId + '.json'), JSON.stringify({ schema:2, id:expiredId,
    createdAt:new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString(), content:{faq:'old',instructions:'old',actions:[]} }));
  assert.equal((await listVersions(project)).length, 3);
  await assert.rejects(readVersion(project, expiredId), /Snapshot not found|expired/);
});

test('disabling local history deletes only local history data and stops future snapshot and operation logging', async t => {
  const e = await setup(t);
  const project = await readProject(e.root, base.name);
  await makeSnapshot(project, 'before-disable');
  const disabled = await e.request('/api/projects/' + project.folder + '/history', { revision:project.revision, enabled:false });
  assert.equal(disabled.status, 200);
  assert.equal(disabled.body.project.historyEnabled, false);
  assert.equal((await listVersions(disabled.body.project)).length, 0);
  await assert.rejects(fs.stat(path.join(project.output, '.falco-content-history')));
  await assert.rejects(fs.stat(path.join(e.root, '.falco-operations', project.name)));
  const started = await e.request('/api/jobs', { mode:'update', folder:project.folder, revision:disabled.body.project.revision,
    faq:'Changed with history disabled', instructions:project.instructions });
  const job = await e.wait(started.body.job.id);
  assert.equal(job.status, 'updated');
  assert.equal(job.backupId, null);
  assert.equal((await listVersions(await readProject(e.root, project.folder))).length, 0);
  await assert.rejects(fs.stat(path.join(e.root, '.falco-operations', project.name)));
});

test('managed projects reject invalid files, tampering and version traversal',async t=>{
  const e=await setup(t);
  const p=await readProject(e.root,base.name);
  await assert.rejects(readVersion(p,'../../etc/passwd'),/Invalid snapshot ID/);
  assert.doesNotThrow(()=>previewChanges(p,{faq:'x'.repeat(255996),instructions:'okay'}));
  assert.throws(()=>previewChanges(p,{faq:'x'.repeat(255997),instructions:'okay'}),/Shared Embedded/);
  await fs.rm(path.join(p.output,'src/index.mjs'));
  await fs.symlink(path.join(p.output,'wrangler.json'),path.join(p.output,'src/index.mjs'));
  await assert.rejects(readProject(e.root,base.name),/regular/);
});


test('legacy Gemini Worker can add origins without modifying knowledge, credentials or URL; restore works', async t => {
  const e = await setup(t);
  const current = await readProject(e.root, base.name);
  const code = await fs.readFile(path.join(current.output, 'src/index.mjs'), 'utf8');
  // Existing project was generated with current v0.7 runtime: replace with the exact older CORS snippet
  // to validate the upgrade of real v0.2/0.6 projects.
  const old = `    const allowed = env.ALLOWED_ORIGIN;
    const cors = origin && origin === allowed ? corsHeaders(origin) : { Vary: 'Origin' };
    if (origin && origin !== allowed) return error('origin_not_allowed', 403, cors);`;
  const modern = String.raw`    // Prefer the JSON allowlist; retain legacy ALLOWED_ORIGIN for older deployments.
    // Invalid JSON fails closed instead of silently broadening browser access.
    let allowed = [];
    if (env.ALLOWED_ORIGINS !== undefined) {
      try {
        const parsed = JSON.parse(env.ALLOWED_ORIGINS);
        if (Array.isArray(parsed)) allowed = parsed.filter(o => typeof o === 'string');
      } catch { /* invalid CORS configuration: fail closed */ }
    } else if (env.ALLOWED_ORIGIN) allowed = [env.ALLOWED_ORIGIN];
    const isAllowed = Boolean(origin && origin !== 'null' && /^https?:\/\//.test(origin) && allowed.includes(origin));
    const cors = isAllowed ? corsHeaders(origin) : { Vary: 'Origin' };
    if (origin && !isAllowed) return error('origin_not_allowed', 403, cors);`;
  assert.ok(code.includes(modern));
  await fs.writeFile(path.join(current.output, 'src/index.mjs'), code.replace(modern, old));
  const jsonFile = path.join(current.output, 'wrangler.json');
  const wrangler = JSON.parse(await fs.readFile(jsonFile, 'utf8'));
  delete wrangler.vars.ALLOWED_ORIGINS;
  await fs.writeFile(jsonFile, JSON.stringify(wrangler, null, 2));
  const legacy = await readProject(e.root, base.name);
  const origins = ['https://example.com', 'https://gtl-ai-sas.github.io','http://localhost:3000'];
  const pre = await e.request('/api/projects/falco-manage-test/preview-update', {revision:legacy.revision,faq:legacy.faq,instructions:legacy.instructions,origins});
  assert.equal(pre.body.diff.originsChanged,true);
  assert.equal(pre.body.diff.faq.changed,false);
  const started = await e.request('/api/jobs',{mode:'update',folder:legacy.folder,revision:legacy.revision,faq:legacy.faq,instructions:legacy.instructions,origins});
  const job = await e.wait(started.body.job.id);
  assert.equal(job.status,'updated');
  const changed = await readProject(e.root, base.name);
  assert.deepEqual(changed.origins,origins);
  assert.equal(changed.faq,legacy.faq);
  const updatedCode = await fs.readFile(path.join(changed.output,'src/index.mjs'),'utf8');
  assert.match(updatedCode,/ALLOWED_ORIGINS/);
  execFileSync(process.execPath,['--check',path.join(changed.output,'src/index.mjs')]);
  assert.ok((await fs.readFile(jsonFile,'utf8')).includes('ALLOWED_ORIGINS'));
  assert.equal(job.backupId,null,'origin-only changes are not stored in content history');
  const recoveryFiles = await fs.readdir(path.join(changed.output,'.falco-recovery'));
  const sourceBackup = recoveryFiles.find(name => name.endsWith('.src-index.mjs'));
  assert.ok(sourceBackup);
  assert.ok((await fs.readFile(path.join(changed.output,'.falco-recovery',sourceBackup),'utf8')).includes('const allowed = env.ALLOWED_ORIGIN'));
  assert.equal((await listVersions(changed)).length,0,'origin-only changes do not create content snapshots');
  const blocked = await e.request('/api/jobs',{mode:'restore-config',folder:changed.folder,revision:changed.revision,versionId:'11111111-1111-4111-8111-111111111111'});
  assert.equal(blocked.status,400,'full configuration rollback is no longer offered by local content history');
});
