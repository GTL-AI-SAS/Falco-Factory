import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { falcoActions } from '../copilot/actions.manifest.js';
import { normalizeActions } from '../frontend-kit-template/actions/action-contract.js';
import { manifestFingerprint } from '../falco-qa/lib/manifest.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = async file => JSON.parse(await fs.readFile(file, 'utf8'));
const stable = value => JSON.stringify(value);

export async function inspectCopilotManifestSync(root = ROOT) {
  const canonical = normalizeActions(falcoActions);
  const snapshotPath = path.join(root, 'copilot/ACTIONS_MANIFEST.json');
  const legacyPath = path.join(root, 'copilot/ACTIONS.json');
  const qaPath = path.join(root, 'falco-qa/falco-studio-copilot-v2/actions-manifest.json');
  const specPath = path.join(root, 'falco-qa/falco-studio-copilot-v2/falco-spec.json');
  const errors = [];
  const snapshot = await readJson(snapshotPath).catch(error => { errors.push(`Cannot read ACTIONS_MANIFEST.json: ${error.message}`); return null; });
  const legacy = await readJson(legacyPath).catch(error => { errors.push(`Cannot read ACTIONS.json: ${error.message}`); return null; });
  const qa = await readJson(qaPath).catch(error => { errors.push(`Cannot read QA actions-manifest.json: ${error.message}`); return null; });
  const spec = await readJson(specPath).catch(error => { errors.push(`Cannot read QA falco-spec.json: ${error.message}`); return null; });
  for (const [name, actions] of [
    ['ACTIONS_MANIFEST.json', snapshot?.actions],
    ['ACTIONS.json', legacy],
    ['QA actions-manifest.json', qa?.actions]
  ]) {
    if (!Array.isArray(actions)) { if (actions !== null && actions !== undefined) errors.push(`${name} must contain an action array.`); continue; }
    try {
      const normalized = normalizeActions(actions);
      if (stable(normalized) !== stable(canonical)) errors.push(`${name} is stale or differs from copilot/actions.manifest.js.`);
    } catch (error) { errors.push(`${name} contains an invalid action contract: ${error.message}`); }
  }
  if (snapshot && snapshot.actionCount !== undefined && snapshot.actionCount !== canonical.length) errors.push('ACTIONS_MANIFEST.json actionCount is stale.');
  if (qa && qa.worker !== snapshot?.worker) errors.push('QA action snapshot Worker identity differs from the canonical Copilot snapshot.');
  if (spec && spec.actionManifestFingerprint !== manifestFingerprint(canonical)) errors.push('QA falco-spec.json action fingerprint is stale; run the per-Falco QA sync after reviewing action changes.');
  if (spec && spec.actionCount !== canonical.length) errors.push('QA falco-spec.json actionCount is stale.');
  return { valid: errors.length === 0, errors, actionCount: canonical.length, fingerprint: manifestFingerprint(canonical), canonical };
}

export async function syncCopilotManifest({ root = ROOT, check = false } = {}) {
  const canonical = normalizeActions(falcoActions);
  const snapshotPath = path.join(root, 'copilot/ACTIONS_MANIFEST.json');
  const legacyPath = path.join(root, 'copilot/ACTIONS.json');
  const current = await readJson(snapshotPath);
  const next = {
    ...current,
    actionProtocolVersion: 3,
    actionCount: canonical.length,
    actions: canonical,
    sourceOfTruth: 'copilot/actions.manifest.js'
  };
  if (check) {
    const result = await inspectCopilotManifestSync(root);
    if (!result.valid) throw new Error(result.errors.join('\n'));
    return result;
  }
  await fs.writeFile(snapshotPath, JSON.stringify(next, null, 2) + '\n');
  await fs.writeFile(legacyPath, JSON.stringify(canonical, null, 2) + '\n');
  return { actionCount: canonical.length, fingerprint: manifestFingerprint(canonical), files: ['copilot/ACTIONS_MANIFEST.json', 'copilot/ACTIONS.json'] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.slice(2).some(arg => arg !== '--check')) throw new Error('Usage: node scripts/sync-copilot-manifest.mjs [--check]');
    const result = await syncCopilotManifest({ check: process.argv.includes('--check') });
    if (process.argv.includes('--check')) console.log(`Copilot action contract synchronized: ${result.actionCount} actions · ${result.fingerprint}`);
    else console.log(`Generated ${result.files.join(', ')} from copilot/actions.manifest.js (${result.actionCount} actions). Then run falco qa sync and review workflows if the contract changed.`);
  } catch (error) {
    console.error(`Copilot manifest sync: ${error.message}`);
    process.exitCode = 1;
  }
}
