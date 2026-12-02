import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callFalcoWorkflow } from '../../../lib/live-client.mjs';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const manifest = JSON.parse(await fs.readFile(path.join(packageRoot, 'actions-manifest.json'), 'utf8'));

test('live model evaluation: configure Create from Connections using sequential navigation and v2 business/model prefill', async () => {
  const workerName = 'falco-test-final-2';
  const business = 'GTL AI QA';
  const model = 'gemini-2.5-flash';
  const workflow = await callFalcoWorkflow({
    message: `Active Studio view: connections. The Gemini model catalog is already loaded and includes ${model}. The user asks: create ${workerName} using Gemini, business label ${business}, and model ${model}. Configure the local form only; do not generate or deploy.`,
    actions: manifest.actions,
    maxSteps: 5,
    confirm: async ({ spec }) => spec.requiresConfirmation === true,
    simulateResult: async ({ action }) => {
      if (action.id === 'studio.navigate') return { status:'success', data:{ view:'create' }, message:'The Create workspace is now open.' };
      if (action.id === 'studio.create.configure') return { status:'success', data:{
        workerName, provider:'gemini', business, model,
        businessRequired:false, modelRequired:false, providerKeyRequired:false,
        configuredFields:'workerName,provider,business,model'
      }, message:'The local Create form contains the requested Worker name, provider, business and model.' };
      throw new Error(`Unexpected action in the create workflow: ${action.id}`);
    }
  });

  assert.deepEqual(workflow.steps.map(step => step.action.id), ['studio.navigate', 'studio.create.configure']);
  assert.deepEqual(workflow.steps[0].action.params, { view:'create' });
  assert.deepEqual(workflow.steps[1].action.params, { workerName, provider:'gemini', business, model });
  assert.equal(workflow.steps[1].data.businessRequired, false);
  assert.equal(workflow.steps[1].data.modelRequired, false);
  assert.equal(workflow.steps[1].data.providerKeyRequired, false);
  assert.equal(workflow.chatRequestsUsed, 3);
  assert.match(workflow.reply, /create|configur|model/i);
});
