import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { callFalcoWorkflow } from '../../lib/live-client.mjs';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const manifest = JSON.parse(await fs.readFile(path.join(packageRoot, 'actions-manifest.json'), 'utf8'));

test('live model evaluation: create a Falco from Connections using sequential navigate then configure actions', async () => {
  const workerName = 'falco-test-final-2';
  const workflow = await callFalcoWorkflow({
    message: `Active Studio view: connections. The user asks: create ${workerName} using Gemini. Configure the local form only; do not generate or deploy.`,
    actions: manifest.actions,
    maxSteps: 5,
    confirm: async ({ spec }) => spec.requiresConfirmation === true,
    simulateResult: async ({ action }) => {
      if (action.id === 'studio.navigate') return { status:'success', data:{ view:'create' }, message:'The Create workspace is now open.' };
      if (action.id === 'studio.create.configure') return { status:'success', data:{ workerName, provider:'gemini', modelNeedsSelection:true, apiKeyCleared:false }, message:'The local Create form contains the requested Worker name and Gemini provider.' };
      throw new Error(`Unexpected action in the create workflow: ${action.id}`);
    }
  });

  assert.deepEqual(workflow.steps.map(step => step.action.id), ['studio.navigate', 'studio.create.configure']);
  assert.deepEqual(workflow.steps[0].action.params, { view:'create' });
  assert.deepEqual(workflow.steps[1].action.params, { workerName, provider:'gemini' });
  assert.equal(workflow.steps[1].data.modelNeedsSelection, true);
  assert.equal(workflow.steps[1].data.apiKeyCleared, false);
  assert.equal(workflow.chatRequestsUsed, 3);
  assert.match(workflow.reply, /create|configur|model/i);
});
