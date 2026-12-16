import test from 'node:test';
import assert from 'node:assert/strict';
import { runSequentialActionWorkflow } from '../../frontend-kit-template/core/falco-workflow.js';

const first = { id: 'demo.inspect', params: { id: 'A' } };
const second = { id: 'demo.update', params: { id: 'A', status: 'closed' } };

test('sequential workflow executes one action, reports its result, then accepts the next validated action', async () => {
  const executed = [], completed = [];
  const result = await runSequentialActionWorkflow({ action: first, requestId: 'request-1',
    execute: async (action, requestId) => { executed.push([action.id, requestId]); return { result: { action, requestId, status: 'success' } }; },
    complete: async actionResult => { completed.push(actionResult.action.id); return completed.length === 1
      ? { action: second, actionRequestId: 'request-2', reply: 'Continue.' }
      : { reply: 'Done.' }; }
  });
  assert.equal(result.status, 'complete');
  assert.equal(result.steps, 2);
  assert.equal(result.reply, 'Done.');
  assert.deepEqual(executed, [['demo.inspect', 'request-1'], ['demo.update', 'request-2']]);
  assert.deepEqual(completed, ['demo.inspect', 'demo.update']);
});

test('workflow stops immediately when an action result is error, cancelled or unknown', async () => {
  for (const status of ['error', 'cancelled', 'unknown']) {
    let calls = 0;
    const result = await runSequentialActionWorkflow({ action: first, requestId: 'request-1',
      execute: async (action, requestId) => ({ result: { action, requestId, status } }),
      complete: async () => { calls++; return { reply: 'Stopped.' }; }
    });
    assert.equal(result.status, 'stopped');
    assert.equal(result.steps, 1);
    assert.equal(calls, status === 'cancelled' ? 0 : 1);
  }
});

test('workflow never executes a sixth action and abandons its unexecuted proposal', async () => {
  let executions = 0, abandoned = 0;
  const result = await runSequentialActionWorkflow({ action: first, requestId: 'request-1', maxSteps: 5,
    execute: async (action, requestId) => { executions++; return { result: { action, requestId, status: 'success' } }; },
    complete: async () => ({ action: {id:first.id,params:{id:String(executions)}}, actionRequestId: `request-${executions + 1}` }),
    abandon: async () => { abandoned++; }
  });
  assert.equal(result.status, 'limit');
  assert.equal(executions, 5);
  assert.equal(abandoned, 1);
});

test('continuation failure preserves the completed action result and retry resumes without re-executing it', async () => {
  let executions = 0, completions = 0, abandoned = 0;
  const execute = async (action, requestId) => {
    executions++;
    return { result:{ action, requestId, status:'success', message:'Host action completed.' } };
  };
  const firstAttempt = await runSequentialActionWorkflow({ action:first, requestId:'request-1', execute,
    complete:async () => { completions++; throw Object.assign(new Error('provider timeout'),{code:'provider_timeout',retryable:true}); },
    abandon:async () => { abandoned++; }
  });
  assert.equal(firstAttempt.status,'completion_error');
  assert.equal(firstAttempt.retryable,true);
  assert.equal(firstAttempt.results.length,1);
  assert.equal(firstAttempt.results[0].status,'success');
  assert.equal(executions,1);
  assert.equal(abandoned,0);

  const resumed = await runSequentialActionWorkflow({ initialResult:firstAttempt.results[0],
    previousResults:firstAttempt.results, initialSteps:firstAttempt.steps-1, execute,
    complete:async () => { completions++; return {reply:'Done.'}; },
    abandon:async () => { abandoned++; }
  });
  assert.equal(resumed.status,'complete');
  assert.equal(resumed.reply,'Done.');
  assert.equal(executions,1,'retry must not call the Studio handler again');
  assert.equal(completions,2);
  assert.equal(abandoned,0);
});

test('resuming a failed continuation does not double-count the completed step before proposing the next action', async () => {
  let firstExecutions=0, secondExecutions=0;
  const second={id:'studio.worker.inspect',params:{workerName:'falco-example'}};
  const firstAttempt=await runSequentialActionWorkflow({action:first,requestId:'request-1',maxSteps:5,
    execute:async(action,requestId)=>{firstExecutions++;return {result:{action,requestId,status:'success'}};},
    complete:async()=>{throw Object.assign(new Error('temporary timeout'),{code:'provider_timeout',retryable:true});}});
  assert.equal(firstAttempt.status,'completion_error');
  const observedSteps=[];
  const resumed=await runSequentialActionWorkflow({initialResult:firstAttempt.results[0],previousResults:firstAttempt.results,
    initialSteps:firstAttempt.steps-1,maxSteps:5,
    execute:async(action,requestId,stepIndex)=>{secondExecutions++;observedSteps.push(stepIndex+1);return {result:{action,requestId,status:'success'}};},
    complete:async(result,steps)=>steps===0?{reply:'First result retained.',action:second,actionRequestId:'request-2'}:{reply:'Done.'},
    onStep:event=>{if(event.phase==='execute')observedSteps.push(event.step);}});
  assert.equal(resumed.status,'complete');
  assert.equal(resumed.steps,2);
  assert.deepEqual(observedSteps,[2,2]);
  assert.equal(firstExecutions,1,'the already completed host action must not execute again');
  assert.equal(secondExecutions,1);
});

test('workflow handles missing execution results and abandons only untrustworthy executions', async () => {
  let abandoned = 0;
  const missing = await runSequentialActionWorkflow({ action:first, requestId:'request-1',
    execute:async () => ({}), complete:async () => ({reply:'never'}), abandon:async () => {abandoned++;} });
  assert.equal(missing.status,'missing_result');
  assert.equal(abandoned,1);
});

test('workflow rejects a continuation proposal without a request ID', async () => {
  const result = await runSequentialActionWorkflow({ action: first, requestId: 'request-1', execute: async (action, requestId) => ({ result: { action, requestId, status: 'success' } }), complete: async () => ({ action: second, reply: 'Not safe.' }) });
  assert.equal(result.status, 'unvalidated_next_action');
});


test('workflow surfaces a client-enforced step limit and repeated-action rejection', async () => {
  for (const code of ['workflow_limit', 'repeated_action']) {
    let abandoned = 0;
    const result = await runSequentialActionWorkflow({ action: first, requestId: 'request-1',
      execute: async (action, requestId) => ({ result: { action, requestId, status: 'success' } }),
      complete: async () => { throw Object.assign(new Error('Stopped by client guard.'), { code }); },
      abandon: async () => { abandoned++; }
    });
    assert.equal(result.status, code === 'workflow_limit' ? 'limit' : 'repeated_action');
    assert.equal(abandoned, 1);
  }
});
