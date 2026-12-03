import test from 'node:test';
import assert from 'node:assert/strict';
import { runSequentialActionWorkflow } from '../frontend-kit-template/core/falco-workflow.js';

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
    assert.equal(calls, 1);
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

test('workflow handles missing execution results and completion errors without retrying', async () => {
  let abandoned = 0;
  const missing = await runSequentialActionWorkflow({ action: first, requestId: 'request-1', execute: async () => ({}), complete: async () => ({ reply: 'never' }), abandon: async () => { abandoned++; } });
  assert.equal(missing.status, 'missing_result');
  const failure = await runSequentialActionWorkflow({ action: first, requestId: 'request-1', execute: async (action, requestId) => ({ result: { action, requestId, status: 'unknown' } }), complete: async () => { throw new Error('network'); }, abandon: async result => { assert.equal(result.status, 'unknown'); abandoned++; } });
  assert.equal(failure.status, 'completion_error');
  assert.equal(abandoned, 2);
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
