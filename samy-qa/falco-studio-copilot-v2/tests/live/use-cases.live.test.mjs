import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callFalcoWorkflow, getLiveCircuitState, recordLiveScenario } from '../../../lib/live-client.mjs';

import {evaluateUseCase} from '../../../lib/evaluate-use-case.mjs';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = async name => JSON.parse(await fs.readFile(path.join(packageRoot, name), 'utf8'));
const [manifest, useCasesDocument, fixturesDocument] = await Promise.all([
  read('actions-manifest.json'),
  read('use-cases.json'),
  read('fixtures/simulation-fixtures.json')
]);

const runnable = useCasesDocument.useCases.filter(item => item.status !== 'deprecated' && item.testLevels?.includes('live'));


for (const useCase of runnable) {
  test(`live use-case evaluation: ${useCase.id}`, async t => {
    const circuit = getLiveCircuitState();
    if (circuit.open) {
      const reason = `Skipped without sending a request: live QA circuit is open after ${circuit.source} failure (${circuit.code}); retry after approximately ${circuit.retryAfterSeconds}s.`;
      await recordLiveScenario({useCaseId:useCase.id,status:'skipped',category:'infrastructure',stage:'circuit_open',actionTrace:[],error:reason,errorCode:circuit.code,errorSource:circuit.source,retryAfterSeconds:circuit.retryAfterSeconds});
      t.skip(reason);
      return;
    }
    const {record,error} = await evaluateUseCase({useCase,manifest,useCasesDocument,fixturesDocument,runWorkflow:callFalcoWorkflow});
    await recordLiveScenario(record);
    if (error) throw error;
  });
}

if (runnable.length !== 18) {
  test('live evaluation suite contains all 18 canonical use cases', () => {
    assert.equal(runnable.length, 18, `Expected 18 live use-case scenarios; found ${runnable.length}.`);
  });
}
