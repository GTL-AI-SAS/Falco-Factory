import { MAX_WORKFLOW_STEPS } from './manifest.mjs';
import {matchExpectedParams} from './live-assertions.mjs';

async function loadActionContract() {
  const candidates = [
    new URL('../../actions/action-contract.js', import.meta.url),
    new URL('../../frontend-kit-template/actions/action-contract.js', import.meta.url)
  ];
  for (const candidate of candidates) {
    try { return await import(candidate.href); } catch (error) { if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error; }
  }
  throw new Error('Unable to locate Falco action-contract.js.');
}

function matchesExpected(actual, expected) {
  if (expected === null || typeof expected !== 'object') return Object.is(actual, expected);
  if (Array.isArray(expected)) return Array.isArray(actual) && expected.length === actual.length && expected.every((item, index) => matchesExpected(actual[index], item));
  if (!actual || typeof actual !== 'object' || Array.isArray(actual)) return false;
  return Object.entries(expected).every(([key, value]) => matchesExpected(actual[key], value));
}

export async function simulateWorkflow({ useCase, actions, fixture, maxSteps = MAX_WORKFLOW_STEPS }) {
  if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > MAX_WORKFLOW_STEPS) throw new Error(`maxSteps must be between 1 and ${MAX_WORKFLOW_STEPS}.`);
  if (!useCase || !Array.isArray(useCase.workflow?.steps) || !fixture) throw new Error('A use case and deterministic fixture are required.');
  const contract = await loadActionContract();
  const normalized = contract.normalizeActions(actions);
  const workflowSteps = useCase.workflow.steps.filter(step => step.actionId);
  const expected = fixture.expectedActionSequence;
  if (!Array.isArray(expected) || !Array.isArray(fixture.proposals) || !Array.isArray(fixture.results)) throw new Error(`${useCase.id}: malformed simulation fixture.`);
  if (expected.length > maxSteps) throw new Error(`${useCase.id}: fixture exceeds the maximum workflow step count.`);
  if (fixture.proposals.length !== expected.length || fixture.results.length !== expected.length) throw new Error(`${useCase.id}: fixture arrays must have matching lengths.`);
  if (fixture.expectedResults !== undefined && (!Array.isArray(fixture.expectedResults) || fixture.expectedResults.length !== expected.length)) throw new Error(`${useCase.id}: expectedResults must contain one assertion object per workflow step.`);
  if (workflowSteps.length !== expected.length) throw new Error(`${useCase.id}: fixture length does not match workflow steps.`);

  const executed = [];
  let finalStatus = 'success';
  for (let index = 0; index < expected.length; index++) {
    const step = workflowSteps[index];
    const proposal = fixture.proposals[index];
    if (step.actionId !== expected[index] || proposal?.id !== expected[index]) throw new Error(`${useCase.id}: unexpected action sequence at step ${index + 1}.`);
    if (!matchExpectedParams(step, proposal?.params ?? {}).matches) throw new Error(`${useCase.id}/${step.id}: simulation proposal does not match an allowed exact parameter alternative.`);
    const action = contract.validateAction({ id: proposal.id, params: proposal.params ?? {} }, normalized);
    if (!action) throw new Error(`${useCase.id}/${step.id}: simulated action proposal is invalid.`);
    const definition = normalized.find(item => item.id === action.id);
    const confirmed = fixture.confirmations?.[step.id] === true;
    if (definition.requiresConfirmation && !confirmed) {
      finalStatus = 'cancelled';
      executed.push({ stepId: step.id, actionId: action.id, status: 'cancelled', handlerInvoked: false });
      if (index !== expected.length - 1) throw new Error(`${useCase.id}: workflow continued after a required confirmation was declined.`);
      break;
    }
    const result = fixture.results[index];
    if (!result || !['success', 'error', 'cancelled', 'unknown'].includes(result.status)) throw new Error(`${useCase.id}/${step.id}: invalid simulated result status.`);
    const actionResult = { requestId:result.requestId ?? `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`, action, status:result.status, ...(result.data ? { data:result.data } : {}), ...(result.message ? { message:result.message } : {}), ...(result.code ? { code:result.code } : {}) };
    if (!contract.validateActionResult(actionResult, normalized)) throw new Error(`${useCase.id}/${step.id}: simulated action result does not match the public result contract.`);
    finalStatus = result.status;
    const expectedResult = fixture.expectedResults?.[index];
    if (expectedResult && !matchesExpected({ status:actionResult.status, data:actionResult.data ?? {} }, expectedResult)) {
      throw new Error(`${useCase.id}/${step.id}: simulated result did not satisfy its expected status/data assertions.`);
    }
    executed.push({ stepId: step.id, actionId: action.id, status: result.status, handlerInvoked: true, resultFields: Object.keys(actionResult.data ?? {}) });
    if (result.status !== 'success' && index !== expected.length - 1) throw new Error(`${useCase.id}: workflow continued after ${result.status}.`);
    if (result.status !== 'success') break;
  }
  const expectedStatus = fixture.expectedFinalStatus ?? 'success';
  if (finalStatus !== expectedStatus) throw new Error(`${useCase.id}: expected final status ${expectedStatus}, received ${finalStatus}.`);
  if (executed.length !== expected.length) throw new Error(`${useCase.id}: not all expected workflow steps were evaluated.`);
  return { useCaseId: useCase.id, status: finalStatus, steps: executed, stepCount: executed.length, modelCalls: 0, providerCalls: 0 };
}
