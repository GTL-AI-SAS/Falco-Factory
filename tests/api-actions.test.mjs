import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { normalizeActions, validateAction, validateActionResult } from '../templates/worker/src/action-contract.mjs';
import { createActionController } from '../frontend-kit-template/actions/action-controller.js';
import { createFalcoClient } from '../frontend-kit-template/core/falco-client.js';
import { workspaceApiActions, workspaceApiHandlers } from '../frontend-kit-template/integration/api-actions.example.js';
import { askActionProvider } from '../templates/worker/src/client-actions.mjs';
import worker from '../templates/worker/src/index.mjs';
import { normalizeConfig } from '../lib/args.mjs';
import { generate } from '../lib/generate.mjs';
import { readProject, importLocalProject } from '../lib/projects.mjs';
import { prepareActionUpgrade, applyClientActions } from '../lib/action-updates.mjs';
import { applyRuntimeUpgrade, planRuntimeUpgrade } from '../lib/runtime-upgrades.mjs';
import { randomUUID } from 'node:crypto';

const actions=normalizeActions(workspaceApiActions);
const action={id:'api.tickets.create',params:{title:'API access issue',priority:'high',details:'The endpoint is returning errors.'}};
const requestId='11111111-1111-4111-a111-111111111111';
const proposal=()=>({reply:'Review the ticket details before sending.',action,actionRequestId:requestId,actionDefinition:actions.find(item=>item.id===action.id)});
const result=(status='success')=>({requestId,action,status,message:'Ticket created.',data:{ticketId:'TKT-9001',title:action.params.title,priority:action.params.priority,status:'open'}});
const environment=provider=>({BUSINESS_NAME:'Example Workspace',PROVIDER:provider,MODEL:'test-model',OPENAI_API_KEY:'FAKE_PROVIDER_SECRET',GEMINI_API_KEY:'FAKE_PROVIDER_SECRET',
  CLIENT_ACTIONS_JSON:JSON.stringify(actions),ALLOWED_ORIGIN:'https://site.example',CHAT_RATE_LIMITER:{limit:async()=>({success:true})}});

test('Factory, browser and Worker share the exact action contract source',async()=>{
  assert.equal(await fs.readFile('templates/worker/src/action-contract.mjs','utf8'),await fs.readFile('frontend-kit-template/actions/action-contract.js','utf8'));
});
test('typed API actions support optional fields, bounded text and reject malformed parameters',()=>{
  const createSpec=actions.find(item=>item.id==='api.tickets.create');
  const spec=normalizeActions([{...createSpec,parameters:{...createSpec.parameters,
    count:{type:'integer',minimum:1,maximum:12},note:{type:'string',maxLength:100,required:false}}}]);
  assert.ok(validateAction({...action,params:{...action.params,count:2}},spec));
  for(const values of [{count:0},{count:1.5},{count:'2'},{count:2,note:'x'.repeat(101)},{count:2,title:''},
    {count:2,priority:'urgent'},{count:2,url:'https://evil.example'}]) {
    assert.equal(validateAction({...action,params:{...action.params,...values}},spec),null);
  }
  assert.equal(validateAction({id:action.id,params:{title:action.params.title}},actions),null);
});
test('API manifests reject URLs, credential result fields, missing bounds and executable fields',()=>{
  for(const entry of [{...actions[1],url:'https://evil.example'},{...actions[1],resultFields:['access_token']},
    {...actions[1],parameters:{title:{type:'string'}}},{...actions[1],parameters:{count:{type:'number',minimum:0,maximum:Infinity}}},
    {...actions[1],parameters:{constructor:{type:'boolean'}}}]) assert.throws(()=>normalizeActions([entry]));
  assert.equal(actions.find(item=>item.id==='api.records.get').requiresConfirmation,false);
  for(const id of ['api.tickets.create','api.tickets.update','api.records.archive']) assert.equal(actions.find(item=>item.id===id).requiresConfirmation,true);
});
test('registered API handler requires confirmation, uses idempotency and returns only declared public fields',async()=>{
  let calls=0,received;
  const handlers=workspaceApiHandlers({
    getRecord:async()=>({ok:true,record:{recordId:'REC-1001',recordType:'contact',name:'Alex Morgan',status:'active',owner:'Customer Success',access_token:'PRIVATE'}}),
    createTicket:async(params,context)=>{calls++;received={params,context};await new Promise(resolve=>setTimeout(resolve,10));return {ok:true,ticket:{ticketId:'TKT-9001',title:params.title,priority:params.priority,status:'open',token:'PRIVATE'}};},
    updateTicket:async()=>({ok:true,ticket:{ticketId:'TKT-3001',status:'resolved'}}),
    archiveRecord:async()=>({ok:true,record:{recordId:'REC-1001',status:'archived'}})
  });
  const controller=createActionController(actions,handlers);
  assert.equal((await controller.dispatch(action,{requestId})).reason,'confirmation_required');assert.equal(calls,0);
  const [a,b]=await Promise.all([controller.dispatch(action,{requestId,confirmed:true}),controller.dispatch(action,{requestId,confirmed:true})]);
  assert.equal(calls,1);assert.equal(received.context.idempotencyKey,requestId);assert.deepEqual(received.params,action.params);
  assert.deepEqual(a,b);assert.deepEqual(a.result,result());assert.doesNotMatch(JSON.stringify(a),/PRIVATE|token/);
  assert.equal((await controller.dispatch({...action,params:{...action.params,title:'Different'}},{requestId,confirmed:true})).reason,'request_id_reused');assert.equal(calls,1);
});
test('generic API handlers cover GET, POST, PATCH and archive methods with bounded public results',async()=>{
  const calls=[];
  const api={
    getRecord:async(id,context)=>{calls.push(['GET',id,context]);return {ok:true,record:{recordId:id,recordType:'project',name:'Workspace rollout',status:'active',private:'NO'}};},
    createTicket:async(params,context)=>{calls.push(['POST',params,context]);return {ok:true,ticket:{ticketId:'TKT-9001',title:params.title,priority:params.priority,status:'open'}};},
    updateTicket:async(id,params,context)=>{calls.push(['PATCH',id,params,context]);return {ok:true,ticket:{ticketId:id,status:params.status}};},
    archiveRecord:async(id,context)=>{calls.push(['DELETE',id,context]);return {ok:true,record:{recordId:id,status:'archived'}};}
  };
  const handlers=workspaceApiHandlers(api);
  assert.equal((await handlers['api.records.get']({recordId:'PRJ-204'},{signal:undefined})).data.recordId,'PRJ-204');
  assert.equal((await handlers['api.tickets.create'](action.params,{idempotencyKey:requestId})).data.ticketId,'TKT-9001');
  assert.equal((await handlers['api.tickets.update']({ticketId:'TKT-3001',status:'resolved'},{idempotencyKey:requestId})).data.status,'resolved');
  assert.equal((await handlers['api.records.archive']({recordId:'REC-1001'},{idempotencyKey:requestId})).data.status,'archived');
  assert.deepEqual(calls.map(call=>call[0]),['GET','POST','PATCH','DELETE']);
  assert.equal(calls[1][2].idempotencyKey,requestId);
});
test('handler failure, missing acknowledgment and timeouts return uncertain outcomes without leaking exceptions',async()=>{
  for(const handler of [async()=>{throw Error('PRIVATE_BACKEND_TOKEN');},async()=>new Response('raw private body'),async()=>new Promise(()=>{})]) {
    const controller=createActionController(actions,{'api.tickets.create':handler});
    const outcome=await controller.dispatch(action,{requestId,confirmed:true,timeoutMs:15});
    assert.equal(outcome.result.status,'unknown');assert.equal(outcome.executed,false);assert.doesNotMatch(JSON.stringify(outcome),/PRIVATE|raw private/);
  }
  const denied=await createActionController(actions,{'api.tickets.create':()=>({ok:false,code:'ticket_create_failed',message:'Ticket unavailable',data:{ticketId:null,secret:'PRIVATE'}})}).dispatch(action,{requestId,confirmed:true});
  assert.equal(denied.result.status,'error');assert.equal(denied.result.code,'ticket_create_failed');assert.doesNotMatch(JSON.stringify(denied),/PRIVATE|secret/);
});
test('aborted operations do not start a handler, and results cannot add undeclared public fields',async()=>{
  let calls=0;const control=new AbortController();control.abort();
  const outcome=await createActionController(actions,{'api.tickets.create':()=>{calls++;return {ok:true};}}).dispatch(action,{requestId,confirmed:true,signal:control.signal});
  assert.equal(calls,0);assert.equal(outcome.result.status,'cancelled');
  assert.ok(validateActionResult(result(),actions));
  assert.equal(validateActionResult({...result(),data:{token:'PRIVATE'}},actions),null);
  assert.equal(validateActionResult({...result(),status:'pending'},actions),null);
  assert.equal(validateActionResult({...result(),action:{id:'system.exec',params:{}}},actions),null);
});
test('client feedback is correlated, retryable without repeating the API, and recorded in conversational memory',async()=>{
  const bodies=[];let feedbackCalls=0;
  const client=createFalcoClient({endpoint:'https://worker.example/chat',actions,fetchImpl:async(url,init)=>{
    const body=JSON.parse(init.body);bodies.push(body);
    if(!body.actionResult)return Response.json(proposal());
    if(++feedbackCalls===1)throw Error('NETWORK_SECRET');
    return Response.json({reply:'Ticket TKT-9001 created.',action});
  }});
  const proposed=await client.send('Create a high priority ticket');assert.equal(proposed.actionRequestId,requestId);
  await assert.rejects(client.send('another question'),e=>e.code==='action_pending');
  await assert.rejects(client.completeAction({...result(),requestId:randomUUID()}),e=>e.code==='invalid_action_result');
  await assert.rejects(client.completeAction(result()),e=>e.code==='network_error');
  const feedback=await client.retryActionResult();assert.equal(feedback.action,undefined);assert.equal(client.pendingAction,null);
  assert.equal(bodies[1].actionProtocol,2);assert.deepEqual(bodies[1].actionResult,result());
  assert.ok(client.getHistory().some(entry=>entry.content.includes('TKT-9001')));
  assert.equal(bodies.length,3);
});
test('stale frontend policy is rejected before execution even if action names and fields still match',async()=>{
  const client=createFalcoClient({endpoint:'https://worker.example/chat',actions:[{...actions[1],requiresConfirmation:false}],fetchImpl:async()=>Response.json(proposal())});
  await assert.rejects(client.send('create ticket'),e=>e.code==='invalid_action');assert.equal(client.pendingAction,null);
});
test('OpenAI and Gemini receive history and result data; continuation cannot emit another action',async()=>{
  for(const provider of ['openai','gemini']) {
    let sent;
    const response=await askActionProvider({env:environment(provider),instructions:'Workspace policy',history:[{role:'user',content:'I am Alex Morgan'}],
      message:'Explain the result',actions,actionResult:result(),fetcher:async(url,init)=>{
        sent=JSON.parse(init.body);const text=JSON.stringify({reply:'Ticket TKT-9001 is open.',action});
        return Response.json(provider==='gemini'?{candidates:[{content:{parts:[{text}]}}]}:{output_text:text});
      }});
    assert.equal(response.action,undefined);assert.match(JSON.stringify(sent),/TKT-9001/);assert.match(JSON.stringify(sent),/Alex Morgan/);
    assert.match(JSON.stringify(sent),/UNTRUSTED CLIENT-REPORTED/);
  }
});
test('real Worker endpoint gates old clients, validates feedback before the provider, and adds server-owned proposal metadata',async()=>{
  const originalFetch=globalThis.fetch;let providerCalls=0;
  globalThis.fetch=async()=>{providerCalls++;return Response.json({output_text:JSON.stringify({reply:'Review the ticket.',action})});};
  const env=environment('openai');
  const post=body=>worker.fetch(new Request('https://worker.example/chat',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://site.example'},body:JSON.stringify({message:'Create ticket',history:[],...body})}),env);
  try {
    const old=await(await post({})).json();assert.equal(old.action,undefined);
    const modern=await(await post({actionProtocol:2})).json();assert.deepEqual(modern.action,action);assert.deepEqual(modern.actionDefinition,actions[1]);assert.match(modern.actionRequestId,/^[a-f0-9-]{36}$/);
    const prior=providerCalls;assert.equal((await post({actionProtocol:2,actionResult:{...result(),data:{secret:'PRIVATE'}}})).status,400);assert.equal(providerCalls,prior);
    const feedback=await(await post({actionProtocol:2,actionResult:result()})).json();assert.equal(feedback.action,undefined);
  } finally {globalThis.fetch=originalFetch;}
});
test('published 1.7 projects upgrade safely, keep profile/account, and import the new contract',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-action-upgrade-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const config=normalizeConfig({name:'falco-action-upgrade',business:'Example Workspace','auth-profile':'team-a','account-id':'a'.repeat(32)},root);await generate(config);
  const legacy=JSON.parse(await fs.readFile('tests/fixtures/v1.7-runtime.json','utf8'));
  for(const[file,source]of Object.entries(legacy))await fs.writeFile(path.join(config.output,file),source);
  await fs.unlink(path.join(config.output,'src/action-contract.mjs'));
  const p=await readProject(root,config.name),plan=await prepareActionUpgrade(p,actions);assert.equal(plan.runtimePlan.needed,true);
  const backupId=randomUUID();await fs.mkdir(path.join(p.output,'.falco-recovery'),{recursive:true});
  await applyRuntimeUpgrade(p,plan.runtimePlan,backupId);await applyClientActions(p,actions,plan,backupId);
  const current=await readProject(root,p.folder);assert.equal(current.authProfile,'team-a');assert.equal(current.accountId,'a'.repeat(32));assert.deepEqual(current.actions,actions);
  assert.equal((await planRuntimeUpgrade(current)).needed,false);
  const other=await fs.mkdtemp(path.join(os.tmpdir(),'falco-action-import-'));t.after(()=>fs.rm(other,{recursive:true,force:true}));
  const imported=await importLocalProject(other,p.output);assert.equal((await fs.readFile(path.join(imported.output,'src/action-contract.mjs'),'utf8')).includes('validateActionResult'),true);
});
