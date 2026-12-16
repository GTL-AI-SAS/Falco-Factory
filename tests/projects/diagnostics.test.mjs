import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import worker from '../../templates/worker/src/index.mjs';
import { ProviderError, postJson, assertUsableOutput, providerFailurePayload } from '../../templates/worker/src/providers/shared.mjs';
import { FalcoError, createFalcoClient } from '../../frontend-kit-template/core/falco-client.js';
import { planRuntimeUpgrade, applyRuntimeUpgrade } from '../../lib/runtime/runtime-upgrades.mjs';
import { generate } from '../../lib/projects/generate.mjs';
import { normalizeConfig } from '../../lib/shared/args.mjs';
import { readProject } from '../../lib/projects/projects.mjs';
import { createUiServer } from '../../lib/studio/ui-server.mjs';
import { createCommandDiagnostics } from '../../lib/shared/diagnostics.mjs';
import { recordOperation, operations, readOperationDiagnostics } from '../../lib/projects/operation-history.mjs';

const account='0a5220fa1002c5f33c00f358bf5085b2';
const baseEnv=()=>({BUSINESS_NAME:'Example Workspace', ALLOWED_ORIGIN:'http://localhost:3000', PROVIDER:'gemini', MODEL:'gemini-fixture',GEMINI_API_KEY:'VERY_SECRET_KEY_FIXTURE',
  CHAT_RATE_LIMITER:{limit:async()=>({success:true})}, CLIENT_ACTIONS_JSON:JSON.stringify([{
    id:'workspace.open_view',description:'Open a workspace view',parameters:{view:{type:'string',enum:['overview','projects','support']}}
  }])});
const post=()=>new Request('https://falco.example/chat',{method:'POST',headers:{Origin:'http://localhost:3000','Content-Type':'application/json'},body:JSON.stringify({message:'Open the overview',history:[]})});

for(const [upstream,code,http] of [
  [400,'provider_invalid_request',502],[401,'provider_auth_failed',503],[403,'provider_auth_failed',503],
  [404,'provider_model_not_found',502],[429,'provider_rate_limited',503],[500,'provider_upstream_unavailable',503],[503,'provider_upstream_unavailable',503]
]) {
  test(`upstream HTTP ${upstream} maps to safe ${code}, never includes provider error body`,async()=>{
    const token='PRIVATE_TOKEN_NEVER_OUTPUT';
    const secret='PRIVATE_UPSTREAM_RESPONSE_NEVER_OUTPUT';
    const realFetch=globalThis.fetch;
    let captured=[];const saved=console.warn;
    globalThis.fetch=async()=>new Response(`${secret} ${token}`,{status:upstream,headers:upstream===429?{'Retry-After':'60'}:{}});
    console.warn=(...args)=>captured.push(args.join(' '));
    try {
      const response=await worker.fetch(post(),baseEnv());
      const body=await response.json();
      assert.equal(response.status,http);
      assert.equal(body.error,code);
      assert.equal(body.providerStatus,upstream);
      assert.match(body.requestId,/^[0-9a-f-]{36}$/);
      assert.equal(response.headers.get('X-Falco-Request-Id'),body.requestId);
      assert.equal(response.headers.get('Access-Control-Allow-Origin'),'http://localhost:3000');
      assert.equal(response.headers.get('Cache-Control'),'no-store');
      assert.equal(captured.length,1);
      assert.ok(captured[0].includes('falco_provider_failure'));
      assert.ok(captured[0].includes(body.requestId));
      const all=JSON.stringify([captured,body]);
      for(const forbidden of [token,secret,'VERY_SECRET_KEY_FIXTURE','Ir a 03']) assert.ok(!all.includes(forbidden));
      if(upstream===429){assert.equal(response.headers.get('Retry-After'),'60');assert.equal(body.retryable,true)}
    } finally {globalThis.fetch=realFetch;console.warn=saved;}
  });
}

test('no upstream errors copied into ProviderError; network timeout and generic network failure classified',async()=>{
  await assert.rejects(postJson('https://provider.example',{},async()=>{throw new DOMException('secret', 'TimeoutError')}), e=>e.code==='provider_timeout' && e.status===504);
  await assert.rejects(postJson('https://provider.example',{},async()=>{throw Error('secret')}), e=>e.code==='provider_unavailable' && !e.message.includes('secret'));
  await assert.rejects(postJson('https://provider.example',{},async()=>new Response('not-json',{headers:{'content-type':'application/json'}})), e=>e.code==='provider_invalid_response');
  assert.throws(()=>assertUsableOutput('',{finishReason:'MAX_TOKENS'}),e=>e.code==='provider_output_truncated');
  assert.throws(()=>assertUsableOutput('',{finishReason:'SAFETY'}),e=>e.code==='provider_blocked');
  const d=providerFailurePayload(new ProviderError('provider_invalid_request',502,{upstreamStatus:400}), 'sample');
  assert.equal(d.providerStatus,400);
  assert.equal(d.retryable,false);
});

test('browser FalcoError exposes safe diagnostics but no raw upstream body',async()=>{
  const client=createFalcoClient({endpoint:'https://example.workers.dev/chat',fetchImpl:async()=>Response.json({error:'provider_model_not_found',
    requestId:'c31f7cc5-ff17-4474-b7fb-6f871763e9cd',providerStatus:404,retryable:false,message:'SECRET DO NOT SHOW'}, {status:502})});
  await assert.rejects(client.send('Hola'),e=> e instanceof FalcoError && e.code==='provider_model_not_found' && e.providerStatus===404 &&
    e.requestId==='c31f7cc5-ff17-4474-b7fb-6f871763e9cd' && !e.message.includes('SECRET'));
});

test('v1.2 runtime upgrade recognizes only known v1.1 managed sources and backs up all replacements',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-v12-upgrade-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const c=normalizeConfig({name:'falco-test-upgrade',business:'Example Workspace',provider:'gemini',origin:'http://localhost:3000','account-id':account},root);
  await generate(c);
  const official=path.resolve('tests','fixtures','v1.1');
  const runtimeFiles=['src/index.mjs','src/client-actions.mjs','src/providers/shared.mjs','src/providers/gemini.mjs','src/providers/openai.mjs'];
  for(const file of runtimeFiles) await fs.copyFile(path.join(official,file),path.join(c.output,file));
  let p=await readProject(root,'falco-test-upgrade');
  let plan=await planRuntimeUpgrade(p);
  assert.equal(plan.needed,true);
  const snapshotId='00000000-0000-4000-8000-000000000123';
  await fs.mkdir(path.join(c.output,'.falco-recovery'),{recursive:true});
  const result=await applyRuntimeUpgrade(p,plan,snapshotId);
  assert.equal(result.upgraded,true);
  for(const file of runtimeFiles){
    assert.equal(await fs.readFile(path.join(c.output,'.falco-recovery',snapshotId+'.runtime-source',file),'utf8'), await fs.readFile(path.join(official,file),'utf8'));
  }
  assert.equal((await planRuntimeUpgrade(p)).needed,false);
  const sourceFile=path.join(c.output,'src/providers/gemini.mjs');
  await fs.appendFile(sourceFile,'\n// custom local patch');
  await assert.rejects(planRuntimeUpgrade(p),/Customized or unknown/);
});

test('runtime status exposes a safe manual-review reason for customized managed source',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-runtime-manual-review-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const c=normalizeConfig({name:'falco-runtime-review',business:'Runtime Review',provider:'gemini',origin:'http://localhost:3000','account-id':account},root);
  await generate(c);
  await fs.appendFile(path.join(c.output,'src/providers/orchestrator.mjs'),'\n// owner customization');
  const app=createUiServer({root,port:0});
  const host=await app.listen();t.after(()=>app.close());
  const response=await fetch(host+'/api/projects/falco-runtime-review/runtime-status');
  assert.equal(response.status,200);
  const status=await response.json();
  assert.equal(status.state,'manual_review');
  assert.match(status.message,/Customized or unknown Worker file src\/providers\/orchestrator\.mjs/);
  assert.match(status.message,/customized or unknown source is never overwritten/i);
});

test('Studio can upgrade existing runtime without changing Gemini secret, account or URL',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-v12-studio-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const c=normalizeConfig({name:'falco-test-studio',business:'Example Workspace',provider:'gemini',origin:'http://localhost:3000','account-id':account},root); c.faq='FAQ';c.instructions='Instructions';
  await generate(c);
  const official=path.resolve('tests','fixtures','v1.1');
  for(const file of ['src/index.mjs','src/client-actions.mjs','src/providers/shared.mjs','src/providers/gemini.mjs','src/providers/openai.mjs']) await fs.copyFile(path.join(official,file),path.join(c.output,file));
  const app=createUiServer({root,port:0,runner:{managedPreflight:async()=>{},deploy:async(config,opts)=>{
    assert.equal(opts.preserveSecret,true);assert.equal(opts.requireExisting,true);
    assert.equal(config.name,'falco-test-studio');return {status:'deployed',url:'https://falco-test-studio.gtl-ai.workers.dev',secret:'preserved'};
  }, smoke:async()=>({health:{status:'ok'}})}});
  const host=await app.listen();t.after(()=>app.close());
  const token=(await(await fetch(host+'/api/bootstrap')).json()).token;
  const status=await(await fetch(host+'/api/projects/falco-test-studio/runtime-status')).json();assert.equal(status.state,'upgrade_available');
  const project=await readProject(root,'falco-test-studio');
  const response=await fetch(host+'/api/jobs',{method:'POST',headers:{'Content-Type':'application/json','X-Falco-Local-Token':token,Origin:host},body:JSON.stringify({mode:'upgrade-runtime',folder:project.folder,revision:project.revision})});
  assert.equal(response.status,202);
  const {job:initial}=await response.json();let job;
  for(let i=0;i<120;i++){job=(await(await fetch(host+'/api/jobs/'+initial.id)).json()).job;if(['updated','partial','failed'].includes(job.status))break;await new Promise(r=>setTimeout(r,15));}
  assert.equal(job.status,'updated',job.error);
  assert.equal((await(await fetch(host+'/api/projects/falco-test-studio/runtime-status')).json()).state,'current');
  const after=await readProject(root,'falco-test-studio');assert.equal(after.faq,'FAQ');assert.equal(after.instructions,'Instructions');
  assert.equal(after.accountId,account);assert.equal(after.provider,'gemini');
  assert.ok(!(await fs.readFile(path.join(c.output,'wrangler.json'),'utf8')).includes('VERY_SECRET_KEY_FIXTURE'));
});


test('Studio exposes failed job raw diagnostics through an explicit token-protected endpoint',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-raw-diagnostics-api-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const c=normalizeConfig({name:'falco-diagnostics-api',business:'Diagnostics Workspace',provider:'gemini',origin:'http://localhost:3000','account-id':account},root);
  await generate(c);
  const secret='sk-proj-PRIVATE-DIAGNOSTIC-SECRET-123456789';
  const app=createUiServer({root,port:0,runner:{managedPreflight:async()=>{},deploy:async()=>{
    const error=new Error('Wrangler dry-run bundle validation failed.');
    error.diagnostics=createCommandDiagnostics({tool:'Wrangler',stage:'bundle-preflight',command:'wrangler deploy --dry-run',cwd:c.output,
      result:{code:1,stdout:'bundle failed\nOPENAI_API_KEY='+secret,stderr:'Error: Cannot find module ./src/missing.mjs\nBearer abcdefghijklmnopqrstuvwxyz123456'}});
    throw error;
  }}});
  const host=await app.listen();t.after(()=>app.close());
  const token=(await(await fetch(host+'/api/bootstrap')).json()).token;
  const project=await readProject(root,'falco-diagnostics-api');
  const started=await fetch(host+'/api/jobs',{method:'POST',headers:{'Content-Type':'application/json','X-Falco-Local-Token':token,Origin:host},body:JSON.stringify({mode:'upgrade-runtime',folder:project.folder,revision:project.revision})});
  assert.equal(started.status,202);
  const initial=(await started.json()).job;
  let job;
  for(let i=0;i<100;i++){
    job=(await(await fetch(host+'/api/jobs/'+initial.id)).json()).job;
    if(['failed','partial','updated'].includes(job.status))break;
    await new Promise(resolve=>setTimeout(resolve,15));
  }
  assert.equal(job.status,'partial');
  assert.equal(job.hasDiagnostics,true);
  assert.equal(Object.hasOwn(job,'diagnostics'),false,'ordinary job polling must not include raw diagnostic output');
  const response=await fetch(host+'/api/jobs/'+initial.id+'/diagnostics?name='+encodeURIComponent(project.name),{headers:{'X-Falco-Local-Token':token,Origin:host}});
  assert.equal(response.status,200);
  const diagnostics=(await response.json()).diagnostics;
  assert.equal(diagnostics.exitCode,1);
  assert.match(diagnostics.stderr,/Cannot find module/);
  assert.ok(!JSON.stringify(diagnostics).includes(secret));
  assert.ok(!JSON.stringify(diagnostics).includes('abcdefghijklmnopqrstuvwxyz123456'));
  const denied=await fetch(host+'/api/jobs/'+initial.id+'/diagnostics?name='+encodeURIComponent(project.name));
  assert.equal(denied.status,403);
});

test('operation history persists redacted diagnostics separately and exposes only an availability flag',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-raw-diagnostics-history-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const secret='sk-ant-PRIVATE-SECRET-123456789';
  const job={id:'00000000-0000-4000-8000-000000000321',name:'falco-diagnostics-history',mode:'deploy',operation:'upgrade-runtime',status:'failed',
    createdAt:new Date().toISOString(),historyEnabled:true,events:[],diagnostics:createCommandDiagnostics({tool:'Wrangler',stage:'bundle-preflight',command:'wrangler deploy --dry-run',
      cwd:'C:/Falco',result:{code:1,stdout:'ANTHROPIC_API_KEY='+secret,stderr:'Error: module not found'}})};
  await recordOperation(root,job);
  const history=await operations(root,job.name);
  assert.equal(history.length,1);
  assert.equal(history[0].hasDiagnostics,true);
  assert.equal(Object.hasOwn(history[0],'diagnostics'),false);
  const diagnostics=await readOperationDiagnostics(root,job.name,job.id);
  assert.equal(diagnostics.exitCode,1);
  assert.match(diagnostics.stderr,/module not found/);
  assert.ok(!JSON.stringify(diagnostics).includes(secret));
});


test('Create and Manage Release Logs expose the in-app raw diagnostics viewer',async()=>{
  const html=await fs.readFile(new URL('../../ui/index.html',import.meta.url),'utf8');
  const app=await fs.readFile(new URL('../../ui/app.js',import.meta.url),'utf8');
  for(const id of ['createDiagnosticsTools','createRawDiagnostics','manageDiagnosticsTools','manageRawDiagnostics','diagnosticsDialog','diagnosticsContent','copyDiagnostics','downloadDiagnostics','validateLocalBundle']) {
    assert.ok(html.includes(`id="${id}"`),`missing ${id}`);
  }
  assert.match(app,/\/api\/jobs\/\$\{jobId\}\/diagnostics/);
  assert.match(app,/navigator\.clipboard\.writeText/);
  assert.match(app,/downloadDiagnostics/);
});


test('Validate local bundle runs Wrangler dry-run without Cloudflare preflight or deployment',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-validate-bundle-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const c=normalizeConfig({name:'falco-validate-bundle',business:'Bundle Workspace',provider:'gemini',origin:'http://localhost:3000','account-id':account},root);
  await generate(c);
  let validations=0,remotePreflights=0,deployments=0;
  const app=createUiServer({root,port:0,runner:{
    verifyBundle:async project=>{validations++;assert.equal(project.name,c.name);return 256*1024;},
    managedPreflight:async()=>{remotePreflights++;throw Error('remote preflight must not run');},
    deploy:async()=>{deployments++;throw Error('deployment must not run');}
  }});
  const host=await app.listen();t.after(()=>app.close());
  const token=(await(await fetch(host+'/api/bootstrap')).json()).token;
  const project=await readProject(root,c.name);
  const response=await fetch(host+'/api/jobs',{method:'POST',headers:{'Content-Type':'application/json','X-Falco-Local-Token':token,Origin:host},body:JSON.stringify({mode:'validate-bundle',folder:project.folder,revision:project.revision})});
  assert.equal(response.status,202);
  const initial=(await response.json()).job;
  let job;
  for(let i=0;i<100;i++){
    job=(await(await fetch(host+'/api/jobs/'+initial.id)).json()).job;
    if(['checked','failed'].includes(job.status))break;
    await new Promise(resolve=>setTimeout(resolve,15));
  }
  assert.equal(job.status,'checked');
  assert.equal(job.operation,'validate-bundle');
  assert.equal(job.bundleSizeBytes,256*1024);
  assert.equal(validations,1);
  assert.equal(remotePreflights,0);
  assert.equal(deployments,0);
});
