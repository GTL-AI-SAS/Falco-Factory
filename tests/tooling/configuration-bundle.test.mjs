import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { falcoActions } from '../../copilot/actions.manifest.js';
import { normalizeQualificationSuite } from '../../lib/projects/qualification.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const bundle = path.join(root, 'falco_configuration');
const readJson = async name => JSON.parse(await fs.readFile(path.join(bundle, name), 'utf8'));
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

test('versioned Copilot import package metadata matches its actual payload', async () => {
  const [manifest, actionManifest, actions, suite, examples, readme, examplesReadme, qaSuite] = await Promise.all([
    readJson('CONFIG_MANIFEST.json'), readJson('ACTIONS_MANIFEST.json'), readJson('ACTIONS.json'),
    readJson('TESTS.json'), readJson('examples.es.json'),
    fs.readFile(path.join(bundle, 'README.md'), 'utf8'),
    fs.readFile(path.join(bundle, 'EXAMPLES_README.md'), 'utf8'),
    fs.readFile(path.join(root, 'falco-qa/falco-studio-copilot-v2/TESTS.json'), 'utf8').then(JSON.parse)
  ]);

  assert.equal(manifest.packageVersion, '1.2.3');
  assert.equal(manifest.factoryBaseline, '1.12.38');
  assert.equal(manifest.actionProtocolVersion, 3);
  assert.equal(manifest.actionCount, 15);
  assert.equal(manifest.liveScenarioCount, suite.live.length);
  assert.equal(manifest.liveScenarioCount, 36);
  assert.equal(manifest.manualCheckCount, suite.manual.length);
  assert.equal(manifest.manualCheckCount, 8);
  assert.deepEqual(suite.manual, qaSuite.manual, 'importable qualification suite must retain the canonical eight manual acceptance checks');
  assert.deepEqual(normalizeQualificationSuite(suite, falcoActions).missing, [], 'formal suite must satisfy every live, manual, workflow and confirmation coverage requirement');
  assert.equal(Object.hasOwn(manifest.files, 'MANUAL_SHOWCASE.json'), false, 'showcase prompts must never enter the Copilot qualification import package');
  assert.equal(manifest.spanishExampleCount, examples.examples.length);
  assert.equal(manifest.spanishExampleCount, 95);
  assert.equal(actionManifest.actionCount, 15);
  assert.equal(actionManifest.actions.length, 15);
  assert.equal(actions.length, 15);
  assert.equal(suite.workflows.length, 3);
  assert.equal(sha256(await fs.readFile(path.join(bundle, 'ACTIONS.json'))),
    sha256(await fs.readFile(path.join(root, 'copilot/ACTIONS.json'))));
  assert.equal(sha256(await fs.readFile(path.join(bundle, 'ACTIONS_MANIFEST.json'))),
    sha256(await fs.readFile(path.join(root, 'copilot/ACTIONS_MANIFEST.json'))));
  assert.equal(sha256(await fs.readFile(path.join(bundle, 'TESTS.json'))),
    sha256(await fs.readFile(path.join(root, 'falco-qa/falco-studio-copilot-v2/TESTS.json'))));
  assert.equal(examples.libraryVersion, '1.2.2');
  assert.match(readme, /configuration package 1\.2\.3/);
  assert.match(readme, /Factory baseline:\*\* 1\.12\.38/);
  assert.match(readme, /libraryVersion` 1\.2\.2/);
  assert.match(examplesReadme, /library version 1\.2\.2/);
  assert.match(examplesReadme, /this package’s `examples\.es\.json`/);
  assert.doesNotMatch(examplesReadme, /copilot\/examples\.es\.json/);

  for (const [name, expectedHash] of Object.entries(manifest.files)) {
    const actual = sha256(await fs.readFile(path.join(bundle, name)));
    assert.equal(actual, expectedHash, `${name} does not match CONFIG_MANIFEST.json`);
  }
});

test('configuration package checksum inventory covers every package file except itself', async () => {
  const names = (await fs.readdir(bundle, { withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name !== 'SHA256SUMS.txt')
    .map(entry => entry.name)
    .sort();
  const checksumText = await fs.readFile(path.join(bundle, 'SHA256SUMS.txt'), 'utf8');
  const checksums = new Map(checksumText.trim().split(/\r?\n/).map(line => {
    const match = line.match(/^([a-f0-9]{64})  (.+)$/);
    assert.ok(match, `invalid checksum line: ${line}`);
    return [match[2], match[1]];
  }));
  assert.deepEqual([...checksums.keys()].sort(), names);
  for (const name of names) {
    const actual = sha256(await fs.readFile(path.join(bundle, name)));
    assert.equal(actual, checksums.get(name), `${name} does not match SHA256SUMS.txt`);
  }
});
