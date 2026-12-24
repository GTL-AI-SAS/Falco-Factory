import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { simulateWorkflow } from '../../../lib/simulation.mjs';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = async name => JSON.parse(await fs.readFile(path.join(packageRoot, name), 'utf8'));
const [manifest, useCasesDocument, fixturesDocument] = await Promise.all([
  read('actions-manifest.json'), read('use-cases.json'), read('fixtures/simulation-fixtures.json')
]);
const runnable = useCasesDocument.useCases.filter(item => item.status !== 'deprecated' && item.testLevels?.includes('simulation') && fixturesDocument.fixtures[item.id]);

for (const useCase of runnable) {
  test(`${useCase.id}: deterministic workflow simulation`, async () => {
    const result = await simulateWorkflow({ useCase, actions: manifest.actions, fixture: fixturesDocument.fixtures[useCase.id] });
    assert.equal(result.status, fixturesDocument.fixtures[useCase.id].expectedFinalStatus ?? 'success');
    assert.equal(result.modelCalls, 0);
    assert.equal(result.providerCalls, 0);
    assert.equal(result.stepCount, useCase.workflow.steps.length);
  });
}

if (!runnable.length) test('at least one simulation fixture exists', { skip: 'No simulation-ready use cases have been generated.' }, () => {});
