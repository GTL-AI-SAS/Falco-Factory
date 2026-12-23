import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { falcoActions } from '../../copilot/actions.manifest.js';
import { normalizeActions } from '../../templates/worker/src/action-contract.mjs';
import { normalizeExamples } from '../../templates/worker/src/examples.mjs';
import { selectActions } from '../../templates/worker/src/context-retrieval.mjs';
import { normalizeQualificationSuite } from '../../lib/projects/qualification.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = name => fs.readFile(path.join(root, name), 'utf8');
const readJson = async name => JSON.parse(await read(name));

test('the Copilot import package contains only its README and the five importable files', async () => {
  assert.deepEqual((await fs.readdir(path.join(root, 'falco_configuration'))).sort(),
    ['ACTIONS.json','README.md','TESTS.json','WORKER_INSTRUCTIONS.md','WORKER_KNOWLEDGE.md','examples.es.json']);
});

test('the import package matches its canonical sources', async () => {
  for (const name of ['ACTIONS.json','WORKER_INSTRUCTIONS.md','WORKER_KNOWLEDGE.md','TESTS.json']) {
    assert.equal(await read(`falco_configuration/${name}`), await read(`copilot/${name}`), `${name} differs from copilot/${name}`);
  }
  assert.equal(await read('falco_configuration/TESTS.json'), await read('falco-qa/falco-studio-copilot-v2/TESTS.json'));
  assert.deepEqual(normalizeActions(await readJson('falco_configuration/ACTIONS.json')), normalizeActions(falcoActions));
});

test('the import package is complete, internally valid and described correctly', async () => {
  const [actions, suite, examples, readme] = await Promise.all([readJson('falco_configuration/ACTIONS.json'),
    readJson('falco_configuration/TESTS.json'), readJson('falco_configuration/examples.es.json'), read('falco_configuration/README.md')]);
  assert.equal(actions.length, 16);
  assert.equal(suite.live.length, 45);
  assert.equal(suite.manual.length, 14);
  assert.equal(suite.workflows.length, 3);
  assert.deepEqual(normalizeQualificationSuite(suite, falcoActions).missing, [], 'every action, workflow and confirmation needs coverage');
  assert.equal(normalizeExamples(examples, normalizeActions(actions)).examples.length, 95, 'every example must match the packaged actions');
  assert.equal(examples.libraryVersion, '1.2.2');
  assert.match(readme, /configuration package 1\.3\.2/);
  assert.match(readme, /16 actions/);
  assert.match(readme, /95 examples, `libraryVersion` 1\.2\.2/);
  assert.match(readme, /45 Live AI scenarios, 14 manual checks/);
});

test('every manual check is one short prompt for one action, with at most 15 checks', async () => {
  const [suite, actions] = await Promise.all([readJson('falco_configuration/TESTS.json'), readJson('falco_configuration/ACTIONS.json')]);
  assert.ok(suite.manual.length <= 15);
  for (const check of suite.manual) {
    assert.equal(check.actions.length, 1, `${check.id} must use one action`);
    assert.deepEqual(check.workflows, []);
    assert.ok(check.title && check.prompt.length <= 120, `${check.id} needs a title and a short prompt`);
    const visible = selectActions(normalizeActions(actions), { message: check.prompt, history: [], actionProtocol: 3 }).visibleActions.map(action => action.id);
    assert.ok(visible.includes(check.actions[0]), `${check.id}: the Copilot could not choose ${check.actions[0]}`);
  }
});
