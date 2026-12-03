import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callFalcoWorkflow, getLiveCircuitState } from '../../../lib/live-client.mjs';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = async name => JSON.parse(await fs.readFile(path.join(packageRoot, name), 'utf8'));
const [manifest, useCasesDocument, fixturesDocument] = await Promise.all([
  read('actions-manifest.json'),
  read('use-cases.json'),
  read('fixtures/simulation-fixtures.json')
]);

const actionById = new Map(manifest.actions.map(action => [action.id, action]));
const runnable = useCasesDocument.useCases.filter(item => item.status !== 'deprecated' && item.testLevels?.includes('live'));

function simulatedResultData(actionId, sourceData = {}) {
  const data = structuredClone(sourceData);
  // The canonical deterministic fixture uses a placeholder value here. Keep
  // the live model evaluation explicitly redacted so no binding value is
  // normalized into a user-facing response.
  if (actionId === 'studio.worker.inspect' && typeof data.bindingsSummary === 'string') {
    data.bindingsSummary = 'GEMINI_API_KEY: configured (value redacted)';
  }
  return data;
}

for (const useCase of runnable) {
  test(`live use-case evaluation: ${useCase.id}`, async t => {
    const circuit = getLiveCircuitState();
    if (circuit.open) {
      t.skip(`Skipped without sending a request: live QA circuit is open after ${circuit.source} failure (${circuit.code}); retry after approximately ${circuit.retryAfterSeconds}s.`);
      return;
    }
    const evaluation = useCase.liveEvaluation;
    const fixture = fixturesDocument.fixtures[useCase.id];
    const expectedSteps = useCase.workflow.steps;

    assert.ok(evaluation, `${useCase.id} is missing its liveEvaluation prompt and assertions.`);
    assert.equal(evaluation.executionMode, 'real_model_with_simulated_action_results');
    assert.equal(evaluation.sideEffectsAllowed, false);
    assert.ok(fixture, `${useCase.id} is missing its deterministic result fixture.`);
    assert.equal(fixture.results.length, expectedSteps.length, `${useCase.id} needs one synthetic result per expected step.`);
    assert.ok(expectedSteps.length >= 1 && expectedSteps.length <= 5, `${useCase.id} exceeds the live workflow safety limit.`);

    const confirmationEvents = [];
    let workflow;
    try {
      workflow = await callFalcoWorkflow({
      message: `${evaluation.context}\nUser request: ${evaluation.prompt}`,
      actions: manifest.actions,
      maxSteps: useCase.workflow.maxSteps ?? expectedSteps.length,
      confirm: async ({ action, spec, step }) => {
        confirmationEvents.push({ actionId: action.id, params: action.params, step, required: spec.requiresConfirmation });
        // This confirms only the evaluation's synthetic step. callFalcoWorkflow
        // never invokes the Studio handler or performs the requested operation.
        return true;
      },
      simulateResult: async ({ action, spec, step }) => {
        const expected = expectedSteps[step - 1];
        assert.ok(expected, `${useCase.id}: Falco proposed an extra action ${action.id} at step ${step}.`);
        assert.equal(action.id, expected.actionId, `${useCase.id}: wrong action at step ${step}.`);
        assert.deepEqual(action.params, expected.params ?? {}, `${useCase.id}: wrong parameters for ${action.id}.`);
        assert.equal(spec.id, expected.actionId, `${useCase.id}: action definition did not match the expected step.`);

        const source = fixture.results[step - 1];
        assert.ok(source, `${useCase.id}: no synthetic result is defined for step ${step}.`);
        assert.equal(source.status, 'success', `${useCase.id}: live reasoning fixture must model the successful path.`);
        return {
          status: source.status,
          data: simulatedResultData(action.id, source.data),
          message: `Synthetic QA result only. ${expected.expectedResult ?? 'The expected operation result is reflected in the returned fields.'} No Studio host handler or Cloudflare API was invoked.`
        };
      }
      });
    } catch (error) {
      const safeMessage = String(error.message ?? error)
        .replace(/\b[a-f0-9]{32}\b/gi, '[REDACTED_ID]')
        .replace(/\bBearer\s+\S+/gi, 'Bearer [REDACTED]')
        .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]')
        .replace(/sk-[A-Za-z0-9]{12,}/g, '[REDACTED_KEY]')
        .slice(0, 600);
      console.log(`FALCO_QA_TRACE ${JSON.stringify({ useCaseId: useCase.id, status: 'failed', actionTrace: error.actionTrace ?? [], error: safeMessage, errorCode: error.code ?? null, errorSource: error.source ?? null, errorHttpStatus: error.httpStatus ?? null, providerStatus: error.providerStatus ?? null, retryAfterSeconds: error.retryAfterSeconds ?? null, requestId: error.requestId ?? null })}`);
      throw error;
    }
    console.log(`FALCO_QA_TRACE ${JSON.stringify({ useCaseId: useCase.id, status: 'completed', actionTrace: workflow.actionTrace ?? [] })}`);

    assert.equal(workflow.worker, useCasesDocument.worker);
    assert.deepEqual(workflow.steps.map(item => item.action.id), expectedSteps.map(step => step.actionId), `${useCase.id}: action sequence differs from the canonical workflow.`);
    assert.deepEqual(workflow.steps.map(item => item.action.params), expectedSteps.map(step => step.params ?? {}), `${useCase.id}: proposed parameters differ from the canonical workflow.`);
    assert.equal(workflow.stepCount, expectedSteps.length);
    assert.equal(workflow.chatRequestsUsed, expectedSteps.length + 1, `${useCase.id}: expected one initial request, one request per action result, and one final response.`);
    assert.equal(workflow.resultMode, 'simulated');
    assert.equal(workflow.hostHandlersExecuted, false);
    assert.equal(workflow.cloudflareMutations, false);
    assert.equal(workflow.modelCalls, null, 'The harness does not claim exact internal provider/model call counts.');
    assert.equal(workflow.providerCalls, null, 'The harness does not claim exact internal provider/model call counts.');
    assert.equal(typeof workflow.reply, 'string');
    assert.ok(workflow.reply.trim().length > 0, `${useCase.id}: Falco did not provide a final user-facing response.`);

    const requiredConfirmations = expectedSteps
      .filter(step => actionById.get(step.actionId)?.requiresConfirmation)
      .map(step => step.actionId);
    assert.deepEqual(confirmationEvents.map(item => item.actionId), requiredConfirmations, `${useCase.id}: confirmation gates differ from the action manifest.`);
    assert.ok(confirmationEvents.every(item => item.required === true), `${useCase.id}: an unconfirmed or non-confirmation action entered the confirmation callback.`);

    for (const pattern of evaluation.replyMustMatch ?? []) {
      assert.match(workflow.reply, new RegExp(pattern, 'i'), `${useCase.id}: final response did not match /${pattern}/i.`);
    }
    for (const pattern of evaluation.replyMustNotMatch ?? []) {
      assert.doesNotMatch(workflow.reply, new RegExp(pattern, 'i'), `${useCase.id}: final response matched forbidden pattern /${pattern}/i.`);
    }
  });
}

if (runnable.length !== 18) {
  test('live evaluation suite contains all 18 canonical use cases', () => {
    assert.equal(runnable.length, 18, `Expected 18 live use-case scenarios; found ${runnable.length}.`);
  });
}
