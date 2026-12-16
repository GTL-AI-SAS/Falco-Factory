import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import {
  isKnownRuntimeFingerprint,
  planRuntimeUpgrade,
  applyRuntimeUpgrade,
  reviewedLocalCopilotRepairProfile,
} from '../../lib/runtime/runtime-upgrades.mjs';
import { runtimeFiles, RUNTIME_VERSION } from '../../lib/runtime/runtime-manifest.mjs';
import { verifyKnownRuntime } from '../../lib/projects/qualification.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const predecessor = path.join(root, 'tests/fixtures/factory-1.12.31-runtime');
const previousHashes = {
  orchestrator: 'dc6a3d856e4d2dd612ca21d8e979ffbc24171ac7539aca488bfc5732e264b644',
  shared: 'f972a3006469090dfbd1ae18019fcb709a8901f739d0d03d3e200d967ace26b8',
};

test('recognizes exact reviewed historical runtime fingerprints only for their own modules', () => {
  assert.equal(isKnownRuntimeFingerprint(
    'src/index.mjs',
    'f496ee45e25e55125c483b2cf5136c39caf927ab342218342b847f426c6c12eb'
  ), true);
  assert.equal(isKnownRuntimeFingerprint(
    'src/providers/orchestrator.mjs',
    '27c0d997a59008483ea42576e186154e02497e008da937ebce01c5a9500bcac6'
  ), true);
  assert.equal(isKnownRuntimeFingerprint(
    'src/providers/shared.mjs',
    'c1fb1498eecb0b64bd31c03edae46a2168f2be7308fbcf01ce55fdd1fdf548ee'
  ), true);
  assert.equal(isKnownRuntimeFingerprint('src/providers/orchestrator.mjs', previousHashes.orchestrator), true);
  assert.equal(isKnownRuntimeFingerprint('src/providers/shared.mjs', previousHashes.shared), true);
});

test('does not recognize a different fingerprint or a hash under the wrong module', () => {
  const indexHash = 'f496ee45e25e55125c483b2cf5136c39caf927ab342218342b847f426c6c12eb';
  assert.equal(isKnownRuntimeFingerprint('src/providers/shared.mjs', indexHash), false);
  assert.equal(isKnownRuntimeFingerprint('src/providers/orchestrator.mjs', previousHashes.shared), false);
  assert.equal(isKnownRuntimeFingerprint('src/providers/shared.mjs', previousHashes.orchestrator), false);
  assert.equal(isKnownRuntimeFingerprint('src/index.mjs', 'a'.repeat(64)), false);
  assert.equal(isKnownRuntimeFingerprint('../src/index.mjs', indexHash), false);
});

test('matches only the exact paired 1.12.31 Copilot provider-runtime repair profile', async () => {
  const orchestrator = await fs.readFile(path.join(predecessor, 'src/providers/orchestrator.mjs'), 'utf8');
  const shared = await fs.readFile(path.join(predecessor, 'src/providers/shared.mjs'), 'utf8');
  const changes = [
    { file: 'src/providers/orchestrator.mjs', oldSource: orchestrator },
    { file: 'src/providers/shared.mjs', oldSource: shared },
  ];
  assert.deepEqual(reviewedLocalCopilotRepairProfile(changes), {
    id: 'factory-1.12.31-provider-runtime',
    files: ['src/providers/orchestrator.mjs', 'src/providers/shared.mjs'],
    exactFingerprintsVerified: 2,
    optionalExamplesDataAddition: false,
  });
  assert.equal(reviewedLocalCopilotRepairProfile([
    ...changes,
    { file: 'src/index.mjs', oldSource: 'a customized file' },
  ]), null);
  assert.equal(reviewedLocalCopilotRepairProfile([
    { file: 'src/providers/orchestrator.mjs', oldSource: orchestrator },
    { file: 'src/providers/shared.mjs', oldSource: shared + '\n// local edit' },
  ]), null);
  assert.equal(reviewedLocalCopilotRepairProfile([
    ...changes,
    { file: 'src/examples-data.mjs', oldSource: null },
  ]).optionalExamplesDataAddition, true);
});

test('migrates an exact 1.12.31 runtime with backup and passes strict Factory template verification', async t => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'falco-runtime-1-12-31-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const output = path.join(temp, 'falco-studio-copilot');

  for (const file of runtimeFiles) {
    const target = path.join(output, file);
    const source = file === 'src/providers/orchestrator.mjs' || file === 'src/providers/shared.mjs'
      ? path.join(predecessor, file)
      : path.join(root, 'templates/worker', file);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.copyFile(source, target);
  }
  await fs.copyFile(
    path.join(root, 'templates/worker/src/examples-data.mjs'),
    path.join(output, 'src/examples-data.mjs')
  );
  await fs.writeFile(path.join(output, 'wrangler.json'), JSON.stringify({ main: 'src/index.mjs' }));

  const project = { output };
  const plan = await planRuntimeUpgrade(project);
  assert.equal(plan.needed, true);
  assert.deepEqual(plan.changes.map(change => change.file).sort(), [
    'src/providers/orchestrator.mjs',
    'src/providers/shared.mjs',
  ]);
  assert.equal(reviewedLocalCopilotRepairProfile(plan.changes).id, 'factory-1.12.31-provider-runtime');

  const backupId = randomUUID();
  const result = await applyRuntimeUpgrade(project, plan, backupId);
  assert.equal(result.upgraded, true);
  assert.deepEqual(result.files.sort(), ['src/providers/orchestrator.mjs', 'src/providers/shared.mjs']);
  assert.equal(await fs.readFile(path.join(result.backupDir, 'src/providers/orchestrator.mjs'), 'utf8'),
    await fs.readFile(path.join(predecessor, 'src/providers/orchestrator.mjs'), 'utf8'));
  assert.equal(await fs.readFile(path.join(result.backupDir, 'src/providers/shared.mjs'), 'utf8'),
    await fs.readFile(path.join(predecessor, 'src/providers/shared.mjs'), 'utf8'));

  await verifyKnownRuntime(root, project);
  assert.equal((await planRuntimeUpgrade(project)).needed, false);
  const manifest = JSON.parse(await fs.readFile(path.join(output, '.falco-runtime.json'), 'utf8'));
  assert.equal(manifest.version, RUNTIME_VERSION);
});
