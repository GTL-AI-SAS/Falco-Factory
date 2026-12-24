import assert from 'node:assert/strict';
import {safeScenarioFailure} from './live-client.mjs';
import {matchExpectedParams,evaluateAnyOfBranch} from './live-assertions.mjs';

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


// The production and local experimental paths share these exact assertions.
export async function evaluateUseCase({useCase,manifest,useCasesDocument,fixturesDocument,runWorkflow}) {
  const actionById = new Map(manifest.actions.map(action => [action.id, action]));
  const parameterMatches=[];
  let anyOfMatch=null;
  let stage = 'configuration', workflow;
  try {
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
      const annotateParameterMatches=trace=>{for(const item of trace??[]){const stepNumber=Number.isInteger(item.step)?item.step:null;const match=stepNumber?parameterMatches[stepNumber-1]:null;if(match)item.parameterMatch=match;}};
      stage = 'workflow';
      workflow = await runWorkflow({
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
          const parameterMatch=matchExpectedParams(expected,action.params);
          parameterMatches[step-1]={step,actionId:expected.actionId,mode:parameterMatch.mode,matched:parameterMatch.matches,alternatives:parameterMatch.alternativesCount,
            ...(parameterMatch.matchedAlternative?{matchedAlternative:parameterMatch.matchedAlternative}:{}),...(parameterMatch.mismatch?{mismatch:parameterMatch.mismatch}:{})};
          assert.ok(parameterMatch.matches, `${useCase.id}: parameters do not match an allowed exact alternative for ${action.id}.`);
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
      annotateParameterMatches(workflow.actionTrace);
      stage = 'workflow_assertions';
      assert.equal(workflow.worker, useCasesDocument.worker);
      assert.deepEqual(workflow.steps.map(item => item.action.id), expectedSteps.map(step => step.actionId), `${useCase.id}: action sequence differs from the canonical workflow.`);
      for(const [index,step] of expectedSteps.entries())assert.ok(matchExpectedParams(step,workflow.steps[index]?.action?.params).matches,`${useCase.id}: proposed parameters differ from all allowed alternatives at step ${index+1}.`);
      assert.equal(workflow.stepCount, expectedSteps.length);
      assert.equal(workflow.chatRequestsUsed, expectedSteps.length + 1, `${useCase.id}: expected one initial request, one request per action result, and one final response.`);
      assert.equal(workflow.resultMode, 'simulated');
      assert.equal(workflow.hostHandlersExecuted, false);
      assert.equal(workflow.cloudflareMutations, false);
      const reports = (workflow.actionTrace ?? []).map(step => step.providerDiagnostics).filter(Boolean);
      const complete = reports.length === workflow.chatRequestsUsed;
      const observed = complete ? reports.reduce((sum, report) => sum + report.providerAttempts, 0) : null;
      assert.equal(workflow.providerCalls, observed, 'Provider calls must match complete observed diagnostics, or remain unknown.');
      assert.equal(workflow.modelCalls, observed, 'Model calls must match complete observed diagnostics, or remain unknown.');
      assert.equal(workflow.providerDiagnosticsComplete, complete);
      assert.equal(typeof workflow.reply, 'string');
      assert.ok(workflow.reply.trim().length > 0, `${useCase.id}: Falco did not provide a final user-facing response.`);

      const requiredConfirmations = expectedSteps
        .filter(step => actionById.get(step.actionId)?.requiresConfirmation)
        .map(step => step.actionId);
      assert.deepEqual(confirmationEvents.map(item => item.actionId), requiredConfirmations, `${useCase.id}: confirmation gates differ from the action manifest.`);
      assert.ok(confirmationEvents.every(item => item.required === true), `${useCase.id}: an unconfirmed or non-confirmation action entered the confirmation callback.`);

      stage = 'response_assertions';
      for (const pattern of evaluation.replyMustMatch ?? []) {
        assert.match(workflow.reply, new RegExp(pattern, 'i'), `${useCase.id}: final response did not match /${pattern}/i.`);
      }
      for (const pattern of evaluation.replyMustNotMatch ?? []) {
        assert.doesNotMatch(workflow.reply, new RegExp(pattern, 'i'), `${useCase.id}: final response matched forbidden pattern /${pattern}/i.`);
      }
      if(Array.isArray(evaluation.anyOf)&&evaluation.anyOf.length){
        const matchedIndex=evaluation.anyOf.findIndex(branch=>evaluateAnyOfBranch(workflow.reply,branch));
        assert.ok(matchedIndex>=0,`${useCase.id}: final response did not satisfy any allowed response alternative.`);
        anyOfMatch={alternative:matchedIndex+1,alternatives:evaluation.anyOf.length};
      }
    } catch (error) {
      const trace=error.actionTrace ?? workflow?.actionTrace ?? [];
      for(const item of trace){const stepNumber=Number.isInteger(item.step)?item.step:null;const match=stepNumber?parameterMatches[stepNumber-1]:null;if(match)item.parameterMatch=match;}
      return {record:{useCaseId:useCase.id,status:'failed',actionTrace:trace,...(anyOfMatch?{anyOfMatch}:{}),...safeScenarioFailure(error,stage)}, error};
    }
    return {record:{useCaseId:useCase.id,status:'passed',category:null,stage:'complete',actionTrace:workflow.actionTrace ?? [],...(anyOfMatch?{anyOfMatch}:{})}};
}
