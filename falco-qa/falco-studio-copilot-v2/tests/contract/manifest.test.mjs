import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
async function loadActionContract() {
  const candidates = [
    new URL('../../../../actions/action-contract.js', import.meta.url),
    new URL('../../../../frontend-kit-template/actions/action-contract.js', import.meta.url)
  ];
  for (const candidate of candidates) {
    try { return await import(candidate.href); }
    catch (error) { if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error; }
  }
  throw new Error('Unable to locate the exported action-contract.js beside the QA package.');
}
const { validateAction, normalizeActions } = await loadActionContract();
import { validateQaPackage } from '../../../lib/validate.mjs';
import {matchExpectedParams} from '../../../lib/live-assertions.mjs';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = async name => JSON.parse(await fs.readFile(path.join(packageRoot, name), 'utf8'));
const [spec, manifest, useCasesDocument, coverageDocument, fixturesDocument] = await Promise.all([
  read('falco-spec.json'), read('actions-manifest.json'), read('use-cases.json'), read('action-coverage.json'), read('fixtures/simulation-fixtures.json')
]);
const normalizedActions = normalizeActions(manifest.actions);
const approvedUseCases = useCasesDocument.useCases.filter(item => item.status === 'approved');


test('Falco QA specification, manifest fingerprint, use cases and action coverage are valid', async () => {
  const report = await validateQaPackage({ spec, manifest, useCasesDocument, coverageDocument, fixturesDocument });
  assert.equal(report.valid, true, report.errors.join('\n'));
});

test('every registered action is covered or explicitly excluded', () => {
  const coverage = new Map(coverageDocument.actionCoverage.map(item => [item.actionId, item]));
  for (const action of manifest.actions) {
    const entry = coverage.get(action.id);
    assert.ok(entry, `Missing coverage for ${action.id}`);
    assert.ok(['covered', 'draft', 'excluded'].includes(entry.status), `${action.id} is neither covered, drafted nor documented as excluded`);
    if (entry.status === 'excluded') assert.ok(entry.reason?.trim(), `${action.id} needs an exclusion reason`);
  }
});

test('use-case workflow references only registered action IDs', () => {
  const ids = new Set(manifest.actions.map(action => action.id));
  for (const useCase of useCasesDocument.useCases) {
    for (const step of useCase.workflow.steps) assert.ok(ids.has(step.actionId), `${useCase.id} references ${step.actionId}`);
  }
});

for (const useCase of approvedUseCases) {
  test(`approved-use-case contract: ${useCase.id}`, () => {
    const fixture = fixturesDocument.fixtures[useCase.id];
    assert.ok(fixture, `${useCase.id} needs a deterministic fixture.`);
    assert.equal(fixture.expectedResults?.length, useCase.workflow.steps.length, `${useCase.id} needs one explicit expected result per step.`);
    assert.deepEqual(fixture.expectedActionSequence, useCase.workflow.steps.map(step => step.actionId));

    for (const [index, step] of useCase.workflow.steps.entries()) {
      const definition = normalizedActions.find(item => item.id === step.actionId);
      assert.ok(definition, `${useCase.id}/${step.id} references a missing action.`);
      const alternatives=step.paramsAnyOf??[step.params??{}];
      assert.ok(!step.paramsAnyOf||(step.paramsAnyOf.length>=2&&step.paramsAnyOf.length<=8),`${useCase.id}/${step.id} paramsAnyOf must contain 2–8 alternatives.`);
      for(const params of alternatives)assert.ok(validateAction({ id: step.actionId, params }, normalizedActions), `${useCase.id}/${step.id} has invalid action parameters.`);
      const proposal=fixture.proposals[index];
      assert.ok(proposal?.id===step.actionId&&matchExpectedParams(step,proposal.params??{}).matches,`${useCase.id}/${step.id} simulation fixture must use one allowed exact parameter alternative.`);
      assert.ok(step.expectedResult?.trim().length >= 20, `${useCase.id}/${step.id} needs an observable expected result.`);
      assert.doesNotMatch(step.expectedResult, /registered handler reports a confirmed success/i);

      const expected = fixture.expectedResults[index];
      assert.equal(expected.status, 'success', `${useCase.id}/${step.id} expected result status must be explicit.`);
      const allowedFields = new Set(definition.resultFields ?? []);
      for (const field of Object.keys(expected.data ?? {})) {
        assert.ok(allowedFields.has(field), `${useCase.id}/${step.id} asserts undeclared result field ${field}.`);
      }
      if (definition.requiresConfirmation) {
        assert.ok(useCase.confirmationRequirements.some(item => item.includes(step.actionId)), `${useCase.id}/${step.id} must document its confirmation requirement.`);
        assert.equal(fixture.confirmations?.[step.id], true, `${useCase.id}/${step.id} fixture must model confirmation.`);
      }
    }
    assert.deepEqual(useCase.openQuestions, [], `${useCase.id} cannot be approved with unresolved questions.`);
  });
}
