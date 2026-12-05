import test from 'node:test';
import assert from 'node:assert/strict';
import {describeLabAction,describeLabResult,LAB_SUGGESTIONS} from '../../ui/test-lab-actions.js';
import {TEST_ACTIONS,TEST_INSTRUCTIONS} from '../../lib/test-lab/test-lab-templates.mjs';
import {validateAction,validateActionResult} from '../../templates/worker/src/action-contract.mjs';
import {randomUUID} from 'node:crypto';

test('ticket creation confirmation states the exact API write and priority',()=>{
  const action={id:'api.tickets.create',params:{title:'API access issue',priority:'high',details:'The endpoint is returning errors.'}};
  const summary=describeLabAction(action);
  assert.equal(summary.title,'Create this test ticket?');assert.equal(summary.confirmLabel,'Create ticket');
  assert.match(summary.description,/API access issue.*high priority.*endpoint is returning errors/);
});

test('action outcomes distinguish success, cancellation, failure and uncertainty',()=>{
  const action={id:'api.tickets.create',params:{title:'API access issue',priority:'high'}};
  assert.equal(describeLabResult(action,{status:'success',data:{ticketId:'TKT-9001'}}),'Created test ticket “TKT-9001” with high priority.');
  assert.equal(describeLabResult(action,{status:'cancelled'}),'Action cancelled.');
  assert.equal(describeLabResult(action,{status:'error'}),'The action could not be completed.');
  assert.equal(describeLabResult(action,{status:'unknown'}),'The action’s outcome could not be confirmed.');
});

test('text box action accepts bounded text and cannot select another target or execute code',()=>{
  const spec=TEST_ACTIONS.find(a=>a.id==='ui.write_text');
  assert.equal(TEST_ACTIONS.length,8);assert.equal(spec.requiresConfirmation,false);
  const action={id:spec.id,params:{text:'Falco'}};
  assert.deepEqual(validateAction(action,TEST_ACTIONS),action);
  for(const params of [{text:''},{text:'x'.repeat(101)},{text:'Falco',selector:'#other'},{text:'Falco',javascript:'alert(1)'}]) assert.equal(validateAction({id:spec.id,params},TEST_ACTIONS),null);
  assert.ok(validateActionResult({requestId:randomUUID(),action,status:'success',data:{text:'Falco'}},TEST_ACTIONS));
  assert.equal(describeLabResult(action,{status:'success',data:{text:'Falco'}}),'Wrote “Falco” in the playground text box.');
  assert.match(TEST_INSTRUCTIONS,/ui\.write_text/);
});

test('API writes require complete, bounded inputs and explicit confirmation',()=>{
  const create=TEST_ACTIONS.find(a=>a.id==='api.tickets.create');
  assert.equal(create.requiresConfirmation,true);
  for(const params of [{},{title:'API issue'},{title:'x',priority:'high'},{title:'API issue',priority:'urgent'},{title:'API issue',priority:'high',details:'x'.repeat(301)}]) {
    assert.equal(validateAction({id:create.id,params},TEST_ACTIONS),null);
  }
  const action={id:create.id,params:{title:'API issue',priority:'high'}};
  assert.deepEqual(validateAction(action,TEST_ACTIONS),action);
  assert.equal(describeLabAction(action).confirmLabel,'Create ticket');
  assert.match(describeLabResult(action,{status:'success',data:{ticketId:'TKT-9001'}}),/TKT-9001/);
});

test('ticket update and record archive are bounded write proposals',()=>{
  const update={id:'api.tickets.update',params:{ticketId:'TKT-3001',status:'in_progress'}};
  const archive={id:'api.records.archive',params:{recordId:'REC-1001'}};
  assert.equal(validateAction(update,TEST_ACTIONS).id,'api.tickets.update');
  assert.equal(validateAction(archive,TEST_ACTIONS).id,'api.records.archive');
  assert.equal(TEST_ACTIONS.find(a=>a.id===update.id).requiresConfirmation,true);
  assert.equal(TEST_ACTIONS.find(a=>a.id===archive.id).requiresConfirmation,true);
  assert.match(describeLabAction(archive).description,/does not permanently delete/);
  assert.match(describeLabResult(update,{status:'success'}),/TKT-3001.*in_progress/);
  assert.match(describeLabResult(archive,{status:'success'}),/Archived record “REC-1001”/);
});

test('suggestions demonstrate multiple HTTP methods without domain-specific examples',()=>{
  assert.deepEqual(LAB_SUGGESTIONS.map(item=>item.kind),['GET · API','GET · API','POST · API','PATCH · API','DELETE · API']);
  assert.doesNotMatch(JSON.stringify(LAB_SUGGESTIONS),/restaurant|reservation|menu|booking/i);
});
