import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { normalizeActions, validateAction, validateActionResult } from '../../templates/worker/src/action-contract.mjs';
import { createActionController } from '../../frontend-kit-template/actions/action-controller.js';
import { createFalcoClient, ACTION_CONTINUATION_MESSAGE, ACTION_RESULT_PREFIX, buildWorkflowHistory } from '../../frontend-kit-template/core/falco-client.js';
import { workspaceApiActions, workspaceApiHandlers } from '../../frontend-kit-template/integration/api-actions.example.js';
import { askActionProvider } from '../../templates/worker/src/client-actions.mjs';
import worker from '../../templates/worker/src/index.mjs';
import { normalizeConfig } from '../../lib/shared/args.mjs';
import { generate } from '../../lib/projects/generate.mjs';
import { readProject, importLocalProject } from '../../lib/projects/projects.mjs';
import { prepareActionUpgrade, applyClientActions } from '../../lib/runtime/action-updates.mjs';
import { applyRuntimeUpgrade, planRuntimeUpgrade } from '../../lib/runtime/runtime-upgrades.mjs';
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
    return Response.json({reply:'Ticket TKT-9001 created.'});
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

test('protocol 3 continues a successful action workflow one validated action at a time', async () => {
  const firstRequestId = requestId;
  const secondRequestId = '22222222-2222-4222-a222-222222222222';
  const secondAction = { id: 'api.records.get', params: { recordId: 'REC-1001' } };
  const secondResult = { requestId: secondRequestId, action: secondAction, status: 'success', message: 'Record retrieved.', data: { recordId: 'REC-1001', recordType: 'contact', name: 'Alex Morgan', status: 'active' } };
  const bodies = [];
  let call = 0;
  const client = createFalcoClient({ endpoint: 'https://worker.example/chat', actions, actionProtocol: 3, fetchImpl: async (url, init) => {
    const body = JSON.parse(init.body); bodies.push(body); call++;
    if (call === 1) return Response.json(proposal());
    if (call === 2) return Response.json({ reply: 'The ticket was created. I will retrieve the related record.', action: secondAction,
      actionRequestId: secondRequestId, actionDefinition: actions.find(item => item.id === secondAction.id) });
    return Response.json({ reply: 'The ticket and related record are confirmed.' });
  }});
  const first = await client.send('Create a ticket and retrieve the related record.');
  assert.equal(first.actionRequestId, firstRequestId);
  const next = await client.completeAction(result());
  assert.equal(next.action.id, secondAction.id);
  assert.equal(next.actionRequestId, secondRequestId);
  assert.equal(client.pendingAction.requestId, secondRequestId);
  const final = await client.completeAction(secondResult);
  assert.equal(final.reply, 'The ticket and related record are confirmed.');
  assert.equal(final.action, undefined);
  assert.equal(client.pendingAction, null);
  assert.equal(bodies.length, 3);
  assert.ok(bodies.every(body => body.actionProtocol === 3));
  assert.deepEqual(bodies[1].actionResult, result());
  assert.deepEqual(bodies[2].actionResult, secondResult);
});


test('protocol 3 rejects a repeated identical action and enforces the client-side five-step ceiling', async () => {
  let calls = 0;
  const duplicateClient = createFalcoClient({ endpoint: 'https://worker.example/chat', actions, actionProtocol: 3, fetchImpl: async () => {
    calls++;
    return calls === 1 ? Response.json(proposal()) : Response.json({ reply: 'Repeating.', action, actionRequestId: '22222222-2222-4222-a222-222222222222', actionDefinition: actions.find(item => item.id === action.id) });
  } });
  await duplicateClient.send('Create a ticket.');
  await assert.rejects(duplicateClient.completeAction(result()), error => error.code === 'repeated_action');
  assert.equal(duplicateClient.pendingAction.requestId, requestId);
  duplicateClient.abandonActionResult(result());

  let stepCalls = 0;
  const limitedClient = createFalcoClient({ endpoint: 'https://worker.example/chat', actions, actionProtocol: 3, maxWorkflowSteps: 1, fetchImpl: async () => {
    stepCalls++;
    return stepCalls === 1 ? Response.json(proposal()) : Response.json({ reply: 'Another step.', action: { id: 'api.records.get', params: { recordId: 'REC-1001' } },
      actionRequestId: '33333333-3333-4333-a333-333333333333', actionDefinition: actions.find(item => item.id === 'api.records.get') });
  } });
  await limitedClient.send('Create a ticket and then retrieve a record.');
  await assert.rejects(limitedClient.completeAction(result()), error => error.code === 'workflow_limit');
  assert.equal(limitedClient.pendingAction.requestId, requestId);
  limitedClient.abandonActionResult(result());
});


test('protocol 3 preserves the original user goal and compact action results throughout a five-step workflow', async () => {
  assert.throws(() => createFalcoClient({ endpoint: 'https://worker.example/chat', actions, actionProtocol: 3, maxHistory: 6 }), error => error.code === 'configuration_error');
  const original = 'Inspect this ticket, then retrieve four related records and summarize the findings.';
  const bodies = [];
  const ids = ['11111111-1111-4111-a111-111111111111', '22222222-2222-4222-a222-222222222222', '33333333-3333-4333-a333-333333333333', '44444444-4444-4444-a444-444444444444', '55555555-5555-4555-a555-555555555555'];
  const proposals = [
    { action, id: ids[0] },
    ...['REC-1001', 'REC-1002', 'REC-1003', 'REC-1004'].map((recordId, index) => ({ action: { id: 'api.records.get', params: { recordId } }, id: ids[index + 1] }))
  ];
  let responseIndex = 0;
  const client = createFalcoClient({ endpoint: 'https://worker.example/chat', actions, actionProtocol: 3, maxWorkflowSteps: 5, maxHistory: 8,
    fetchImpl: async (url, init) => {
      const body = JSON.parse(init.body); bodies.push(body);
      if (responseIndex < proposals.length) {
        const proposal = proposals[responseIndex++];
        return Response.json({ reply: `Step ${responseIndex} proposed.`, action: proposal.action, actionRequestId: proposal.id, actionDefinition: actions.find(item => item.id === proposal.action.id) });
      }
      responseIndex++;
      return Response.json({ reply: 'All five steps completed and the findings are summarized.' });
    }
  });
  await client.send(original);
  for (let index = 0; index < proposals.length; index++) {
    const current = proposals[index];
    const outcome = current.action.id === action.id
      ? result()
      : { requestId: current.id, action: current.action, status: 'success', message: `Retrieved ${current.action.params.recordId}.`, data: { recordId: current.action.params.recordId, recordType: 'contact', name: `Contact ${index}`, status: 'active' } };
    const next = await client.completeAction(outcome);
    if (index === proposals.length - 1) assert.equal(next.reply, 'All five steps completed and the findings are summarized.');
  }
  assert.equal(bodies.length, 6);
  assert.ok(bodies.slice(1).every(body => body.message === ACTION_CONTINUATION_MESSAGE));
  for (const body of bodies.slice(1)) {
    assert.ok(body.history.some(item => item.role === 'user' && item.content === original), 'Original user goal must remain available to the model.');
    assert.ok(body.history.length <= 8);
  }
  assert.ok(bodies[5].history.some(item => item.content.includes('REC-1001')));
  assert.equal(bodies[5].actionResult.action.params.recordId,'REC-1004');
  assert.ok(bodies[5].history.some(item => item.role === 'assistant' && item.content.includes('REC-1004')));
  assert.equal(client.pendingAction, null);
});

test('protocol 3 never continues after an error, cancellation or unknown action result', async () => {
  for (const status of ['error', 'cancelled', 'unknown']) {
    let calls = 0;
    const client = createFalcoClient({ endpoint: 'https://worker.example/chat', actions, actionProtocol: 3, fetchImpl: async () => ++calls === 1 ? Response.json(proposal()) : Response.json({ reply: 'The workflow stopped safely.' }) });
    await client.send('Create a ticket.');
    const outcome = { ...result(status), status };
    const final = await client.completeAction(outcome);
    assert.equal(final.action, undefined, status);
    assert.equal(client.pendingAction, null, status);
  }
});

test('stale frontend policy is rejected before execution even if action names and fields still match',async()=>{
  const client=createFalcoClient({endpoint:'https://worker.example/chat',actions:[{...actions[1],requiresConfirmation:false}],fetchImpl:async()=>Response.json(proposal())});
  await assert.rejects(client.send('create ticket'),e=>e.code==='invalid_action');assert.equal(client.pendingAction,null);
});
test('protocol 2 remains single-action for OpenAI and Gemini after an action result',async()=>{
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

test('protocol 3 allows one next action after success but blocks continuation after non-success', async () => {
  for (const status of ['success', 'error']) {
    let sent;
    const next = await askActionProvider({ env: environment('openai'), instructions: 'Workspace policy', history: [{ role: 'user', content: 'Load the related record after creating the ticket.' }],
      message: 'Continue the original request.', actions, actionResult: { ...result(status), status }, actionProtocol: 3,
      fetcher: async (url, init) => {
        sent = JSON.parse(init.body);
        const text = JSON.stringify({ reply: 'Continuing.', action: { id: 'api.records.get', params: { recordId: 'REC-1001' } } });
        return Response.json({ output_text: text });
      } });
    if (status === 'success') { assert.match(JSON.stringify(sent), /PREVIOUS ACTION RESULT/); assert.equal(next.action?.id, 'api.records.get'); }
    else { assert.match(JSON.stringify(sent), /UNTRUSTED CLIENT-REPORTED/); assert.equal(next.action, undefined); }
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
    const continued=await(await post({actionProtocol:3,actionResult:result()})).json();assert.deepEqual(continued.action,action);assert.match(continued.actionRequestId,/^[a-f0-9-]{36}$/);
    const stopped=await(await post({actionProtocol:3,actionResult:{...result(),status:'unknown'}})).json();assert.equal(stopped.action,undefined);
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
