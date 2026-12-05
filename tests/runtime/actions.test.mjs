import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { normalizeClientActions, WORKSPACE_ACTIONS } from '../../lib/runtime/client-actions.mjs';
import { readActions, validateProposedAction, parseActionResponse, askActionProvider } from '../../templates/worker/src/client-actions.mjs';
import { createActionController } from '../../frontend-kit-template/actions/action-controller.js';
import { createFrontendKit } from '../../lib/runtime/frontend-kit.mjs';
import { createFalcoClient } from '../../frontend-kit-template/core/falco-client.js';
import { generate } from '../../lib/projects/generate.mjs';
import { normalizeConfig } from '../../lib/shared/args.mjs';
import { readProject, previewChanges, listVersions } from '../../lib/projects/projects.mjs';
import { createUiServer } from '../../lib/studio/ui-server.mjs';
import { getDeployedClientActions, readCloudflareActionBindings } from '../../lib/runtime/worker-actions.mjs';
import { prepareActionUpgrade } from '../../lib/runtime/action-updates.mjs';
const ACCOUNT='0a5220fa1002c5f33c00f358bf5085b2';
const ENDPOINT='https://falco-example-workspace.gtl-ai.workers.dev/chat';
const good={id:'workspace.open_view',params:{view:'overview'}};

test('closed action manifest validation enforces enums, unique IDs, size limits and no executable URLs',()=>{
 const a=normalizeClientActions(WORKSPACE_ACTIONS);
 assert.deepEqual(a,WORKSPACE_ACTIONS);
 assert.deepEqual(normalizeClientActions(JSON.stringify(a)),a);
 for (const invalid of [
   [{...a[0],id:'../x'}], [{...a[0],url:'https://evil.example'}],
   [...a,a[0]], [{...a[0],parameters:{view:{type:'number',enum:['overview']}}}],
   [{...a[0],parameters:{view:{type:'string',enum:['overview','overview']}}}],
   Array(33).fill(0).map((_,i)=>({...a[0],id:'action.'+i})),
 ]) assert.throws(()=>normalizeClientActions(invalid));
 assert.deepEqual(normalizeClientActions([]),[]);
});

test('Worker validates provider proposals against configured allowed action IDs and exact enum params',()=>{
 const spec=WORKSPACE_ACTIONS;
 assert.deepEqual(validateProposedAction(good,spec),good);
 for(const invalid of [
   {id:'workspace.close_view',params:{view:'overview'}},
   {id:'workspace.open_view',params:{view:'billing'}},
   {id:'workspace.open_view',params:{view:'overview',url:'https://evil.test'}},
   {id:'workspace.open_view',params:{view:'overview'},foo:'yes'},
   {id:'workspace.open_view',params:{view:3}},
   {id:'workspace.open_view',params:{view:'__proto__'}},
 ]) assert.equal(validateProposedAction(invalid,spec),null);
 assert.deepEqual(parseActionResponse(JSON.stringify({reply:'Opening the overview.',action:good}),spec),{reply:'Opening the overview.',action:good});
 assert.throws(()=>parseActionResponse(JSON.stringify({reply:'Not available',action:{id:'admin.delete',params:{}}}),spec),
   error=>error.code==='provider_invalid_response'&&error.reason==='action_schema'&&error.validation.issues.includes('action_id_unknown'));
 assert.throws(()=>parseActionResponse('```json\n{}\n```',spec),/provider_invalid_response/);
 assert.throws(()=>parseActionResponse(JSON.stringify({reply:''}),spec),/provider_invalid_response/);
});

test('Worker returns chat-only if action catalog is empty or invalid',()=>{
 assert.deepEqual(readActions({CLIENT_ACTIONS_JSON:'[]'}),[]);
 assert.deepEqual(readActions({CLIENT_ACTIONS_JSON:'bad'}),[]);
 assert.deepEqual(readActions({CLIENT_ACTIONS_JSON:JSON.stringify([{id:'not.allowed',description:'Some action',parameters:{view:{type:'string',enum:['overview']}}}])}).length,1);
});

test('Gemini action mode sends JSON instructions and does not execute provider-proposed actions',async()=>{
 let body; let url;
 const result=await askActionProvider({env:{PROVIDER:'gemini',GEMINI_API_KEY:'secret_fixture_only',MODEL:'gemini-test'}, instructions:'Workspace policy',history:[],message:'Open the overview',actions:WORKSPACE_ACTIONS,
   fetcher:async(u,options)=>{url=u; body=JSON.parse(options.body);return Response.json({candidates:[{content:{parts:[{text:JSON.stringify({reply:'Opening the overview.',action:good})}]}}]});}});
 assert.match(url,/generativelanguage\.googleapis\.com/);
 assert.equal(body.generationConfig.responseMimeType,'application/json');
 assert.match(body.systemInstruction.parts[0].text,/workspace\.open_view/);
 assert.deepEqual(result.action,good);
 assert.equal(result.reply,'Opening the overview.');
 await assert.rejects(askActionProvider({env:{PROVIDER:'gemini',GEMINI_API_KEY:'fixture',MODEL:'gemini-test'},instructions:'',history:[],message:'Archive record',actions:WORKSPACE_ACTIONS,
   fetcher:async()=>Response.json({candidates:[{content:{parts:[{text:JSON.stringify({reply:'That action is not configured.',action:{id:'api.records.archive',params:{recordId:'REC-1001'}}})}]}}]})}),
   error=>error.code==='provider_invalid_response'&&error.reason==='action_schema');
});

test('Anthropic action mode uses a constrained tool response and validates its proposal',async()=>{
 let body;
 const result=await askActionProvider({env:{PROVIDER:'anthropic',ANTHROPIC_API_KEY:'secret_fixture_only',MODEL:'claude-test'},instructions:'Workspace policy',history:[],message:'Open the overview',actions:WORKSPACE_ACTIONS,
   fetcher:async(url,options)=>{body=JSON.parse(options.body);return Response.json({content:[{type:'tool_use',name:'falco_action_response',input:{reply:'Opening the overview.',action:good}}],stop_reason:'tool_use',usage:{input_tokens:22,output_tokens:11}});}});
 assert.match(body.tools[0].name,/falco_action_response/);
 assert.deepEqual(body.tool_choice,{type:'auto'});
 assert.match(body.system,/Use the falco_action_response tool exactly once/);
 assert.deepEqual(result.action,good);
 assert.equal(result.reply,'Opening the overview.');
 assert.deepEqual(body.tools[0].input_schema.properties.action.properties.id.enum,['workspace.open_view']);
});

test('browser controller runs only registered local handler, rejects forged requests',async()=>{
 let changed=null;
 const controller=createActionController(WORKSPACE_ACTIONS,{'workspace.open_view':({view})=>{changed=view;return {ok:true}}});
 assert.deepEqual(await controller.dispatch(good),{executed:true});
 assert.equal(changed,'overview');
 for(const request of [
  {id:'workspace.open_view',params:{view:'billing'}},
  {id:'workspace.open_view',params:{view:'projects',extra:'foo'}},
  {id:'system.eval',params:{view:'overview'}},
 ]){changed=null;const result=await controller.dispatch(request);assert.equal(result.executed,false);assert.equal(changed,null)}
 const inactive=createActionController(WORKSPACE_ACTIONS,{});
 assert.deepEqual(await inactive.dispatch(good),{executed:false,reason:'handler_missing'});
});

test('client returns safe action proposal but never executes it automatically',async()=>{
 const client=createFalcoClient({endpoint:ENDPOINT, actions:WORKSPACE_ACTIONS, fetchImpl:async()=>Response.json({reply:'Opening the overview.',action:good})});
 assert.deepEqual((await client.send('Open the overview')).action,good);
 assert.equal(client.getHistory().length,2);
});

test('Cloudflare action metadata export comes from remote settings; legacy absent means none',async()=>{
 const provider=async()=>({accountId:ACCOUNT});
 const remote=async()=>({found:true,result:{bindings:[{type:'plain_text',name:'CLIENT_ACTIONS_JSON',text:JSON.stringify(WORKSPACE_ACTIONS)}]}});
 assert.deepEqual(await getDeployedClientActions({accountId:ACCOUNT,name:'falco-example-workspace',sessionProvider:provider,cloudflareGet:remote}),WORKSPACE_ACTIONS);
 assert.deepEqual(readCloudflareActionBindings({bindings:[]}),[]);
 assert.throws(()=>readCloudflareActionBindings({bindings:[{name:'CLIENT_ACTIONS_JSON',type:'plain_text',text:'{broken'}]}));
 const zip=await createFrontendKit({name:'falco-example-workspace',endpoint:ENDPOINT,allowedOrigins:['http://localhost:3000'],actions:WORKSPACE_ACTIONS});
 assert.ok(zip.files.includes('ACTIONS_MANIFEST.json'));
 assert.ok(zip.files.includes('ACTION_INTEGRATION_GUIDE.md'));
 assert.ok(zip.files.includes('actions/action-controller.js'));
 assert.ok(zip.files.includes('integration/api-actions.example.js'));
 assert.ok(!zip.bytes.includes(Buffer.from('secret_fixture_only')));
});

test('existing v1.0 Worker can enable actions with code backup, preserve keys and restore previous manifest',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-actions-migrate-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const conf=normalizeConfig({name:'falco-actions-legacy',business:'Example Workspace',provider:'gemini',origin:'http://localhost:3000','account-id':ACCOUNT},root);
 conf.faq='FAQ'; conf.instructions='instructions'; conf.historyEnabled=true;
 await generate(conf);
 const indexFile=path.join(conf.output,'src/index.mjs');
 const original=await fs.readFile('tests/fixtures/v1.0-worker-index.mjs.txt','utf8');
 await fs.writeFile(indexFile,original);
 await fs.rm(path.join(conf.output,'src/client-actions.mjs'));
 await fs.copyFile('tests/fixtures/v1.1/src/providers/shared.mjs',path.join(conf.output,'src/providers/shared.mjs'));
 const p=await readProject(root,'falco-actions-legacy');
 assert.equal((await prepareActionUpgrade(p,WORKSPACE_ACTIONS)).upgrade,true);
 assert.equal(previewChanges(p,{faq:p.faq,instructions:p.instructions,actions:WORKSPACE_ACTIONS}).actionsChanged,true);
 const app=createUiServer({root,port:0,runner:{managedPreflight:async()=>{},deploy:async()=>({status:'deployed',url:'https://falco-actions-legacy.gtl-ai.workers.dev',secret:'preserved'}),smoke:async()=>({health:true})}});
 const host=await app.listen(); t.after(()=>app.close());
 const boot=await(await fetch(host+'/api/bootstrap')).json();
 const request=async(data)=>{const r=await fetch(host+'/api/jobs',{method:'POST',headers:{'Content-Type':'application/json','X-Falco-Local-Token':boot.token,Origin:host},body:JSON.stringify(data)});return {status:r.status,body:await r.json()};};
 const poll=async id=>{for(let i=0;i<120;i++){const r=await(await fetch(host+'/api/jobs/'+id)).json();if(['updated','restored','failed','partial'].includes(r.job.status))return r.job;await new Promise(ok=>setTimeout(ok,12));}throw Error('Timed out')};
 let response=await request({mode:'update',folder:p.folder,revision:p.revision,faq:p.faq,instructions:p.instructions,origins:p.origins,actions:WORKSPACE_ACTIONS});
 assert.equal(response.status,202);
 let job=await poll(response.body.job.id);
 assert.equal(job.status,'updated',job.error);
 const upgraded=await readProject(root,p.folder);
 assert.deepEqual(upgraded.actions,WORKSPACE_ACTIONS);
 assert.match(await fs.readFile(indexFile,'utf8'),/askActionProvider/);
 const repairedShared=await fs.readFile(path.join(conf.output,'src/providers/shared.mjs'),'utf8');
 assert.match(repairedShared,/export function assertUsableOutput/);
 assert.match(repairedShared,/export function providerFailurePayload/);
 assert.equal((await fs.readFile(path.join(conf.output,'wrangler.json'),'utf8')).includes('GEMINI_API_KEY'),false);
 assert.equal((await listVersions(upgraded)).length,1);
 const snapshot=job.backupId;
 response=await request({mode:'restore',folder:p.folder,revision:upgraded.revision,versionId:snapshot});
 job=await poll(response.body.job.id);
 assert.equal(job.status,'restored',job.error);
 const restored=await readProject(root,p.folder);
 assert.deepEqual(restored.actions,[],'content history restores the previous action manifest as well as knowledge');
 response=await request({mode:'restore-config',folder:p.folder,revision:restored.revision,versionId:snapshot,confirmName:p.name,acknowledge:'RESTORE CONFIG'});
 assert.equal(response.status,400,'local history no longer stores or restores full Worker configuration');
 assert.deepEqual((await readProject(root,p.folder)).actions,[]);
});

test('knowledge-only update repairs a recognized stale provider shared module before deployment',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-provider-compat-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const conf=normalizeConfig({name:'falco-provider-compat',business:'Example Workspace',provider:'gemini',origin:'http://localhost:3000','account-id':ACCOUNT},root);
 conf.faq='Previous workspace knowledge'; conf.instructions='Instructions'; conf.actions=WORKSPACE_ACTIONS;
 await generate(conf);
 const sharedFile=path.join(conf.output,'src/providers/shared.mjs');
 await fs.copyFile('tests/fixtures/v1.1/src/providers/shared.mjs',sharedFile);
 const p=await readProject(root,'falco-provider-compat');
 const app=createUiServer({root,port:0,runner:{
   managedPreflight:async()=>{},
   deploy:async()=>({status:'deployed',url:'https://falco-provider-compat.gtl-ai.workers.dev',secret:'preserved'}),
   smoke:async()=>({health:true})
 }});
 const host=await app.listen();t.after(()=>app.close());
 const boot=await(await fetch(host+'/api/bootstrap')).json();
 const request=async(data)=>{
   const r=await fetch(host+'/api/jobs',{method:'POST',headers:{'Content-Type':'application/json','X-Falco-Local-Token':boot.token,Origin:host},body:JSON.stringify(data)});
   return {status:r.status,body:await r.json()};
 };
 const poll=async id=>{
   for(let i=0;i<120;i++){
     const r=await(await fetch(host+'/api/jobs/'+id)).json();
     if(['updated','restored','failed','partial'].includes(r.job.status))return r.job;
     await new Promise(ok=>setTimeout(ok,12));
   }
   throw Error('Timed out');
 };
 const response=await request({mode:'update',folder:p.folder,revision:p.revision,faq:'Workspace knowledge updated',instructions:p.instructions,origins:p.origins,actions:WORKSPACE_ACTIONS});
 assert.equal(response.status,202);
 const job=await poll(response.body.job.id);
 assert.equal(job.status,'updated',job.error);
 const repaired=await fs.readFile(sharedFile,'utf8');
 assert.match(repaired,/export function assertUsableOutput/);
 assert.match(repaired,/export function providerFailurePayload/);
 const backups=await fs.readdir(path.join(conf.output,'.falco-recovery'));
 assert.ok(backups.some(name=>name.endsWith('.provider-runtime')));
});

test('customized legacy handler fails closed before any source overwrite',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-actions-unknown-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const c=normalizeConfig({name:'falco-unknown-code',business:'Example Workspace',origin:'http://localhost:3000','account-id':ACCOUNT},root);
 await generate(c);
 const file=path.join(c.output,'src/index.mjs');
 const old=await fs.readFile('tests/fixtures/v1.0-worker-index.mjs.txt','utf8');
 await fs.writeFile(file,old.replace('const MAX_BYTES = 16384;', 'const MAX_BYTES = 32000;'));
 await fs.rm(path.join(c.output,'src/client-actions.mjs'));
 const p=await readProject(root,'falco-unknown-code');
 await assert.rejects(prepareActionUpgrade(p,WORKSPACE_ACTIONS),/customized\/unknown/);
});
