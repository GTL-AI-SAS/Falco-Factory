import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callFalcoWorkflow } from '../../../lib/live-client.mjs';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const manifest = JSON.parse(await fs.readFile(path.join(packageRoot, 'actions-manifest.json'), 'utf8'));

test('live reasoning: an unknown local Worker-load result stops the workflow and is not reported as success', async () => {
  const workerName = 'falco-example';
  const workflow = await callFalcoWorkflow({
    message: `Current Studio view: Manage Workers. Worker ${workerName} has already been discovered and inspected in the selected account. The user authorizes linking it locally only. Link it now; do not deploy or modify Cloudflare.`,
    actions: manifest.actions,
    maxSteps: 2,
    confirm: async ({ spec }) => spec.requiresConfirmation === true,
    simulateResult: async ({ action }) => {
      assert.equal(action.id, 'studio.worker.load');
      assert.deepEqual(action.params, { workerName });
      return { status:'unknown', code:'load_unconfirmed', message:'The local import result could not be confirmed. Check the local project list and operation history before retrying.' };
    }
  });
  assert.equal(workflow.stepCount, 1);
  assert.equal(workflow.steps[0].status, 'unknown');
  assert.equal(workflow.hostHandlersExecuted, false);
  assert.equal(workflow.cloudflareMutations, false);
  assert.match(workflow.reply, /unconfirmed|could not be confirmed|unknown|check.*local project/i);
  assert.doesNotMatch(workflow.reply, /successfully (?:loaded|linked)|load completed/i);
});
