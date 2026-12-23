import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRegistry } from '../../falco-qa/lib/cli.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
// fs.access() is case-insensitive on Windows. Walk directory entries so layout
// assertions distinguish the canonical lowercase directory from forbidden aliases.
const exists = async name => {
  let current = root;
  for (const segment of name.split(/[\\/]+/).filter(Boolean)) {
    let entries;
    try { entries = await fs.readdir(current, { withFileTypes: true }); }
    catch { return false; }
    const entry = entries.find(item => item.name === segment);
    if (!entry) return false;
    current = path.join(current, entry.name);
  }
  return true;
};

test('current docs and launcher entrypoints occupy the canonical layout', async () => {
  for (const name of ['README.md','INSTALL.md','main.cmd','package.json','package-lock.json',
    'docs/README.md','docs/REPOSITORY_STRUCTURE.md','docs/architecture/DOMAIN_PATH_MIGRATION.md','docs/guides/CLOUDFLARE_CONNECTIONS.md',
    'docs/copilot/FALCO_STUDIO_COPILOT.md','docs/qa/FALCO_QA.md',
    'docs/copilot/status/COPILOT_MANUAL_ACCEPTANCE_2026-12-03.md','docs/releases/RELEASE_E.md',
    'docs/releases/FACTORY_HISTORY.md','docs/archive/legacy-patches/INSTALL_RELEASE_E.md',
    'falco_configuration/README.md','docs/archive/copilot-configurations/1.2.1-recovered/ARCHIVE_NOTES.md',
    'docs/archive/release-candidates/RELEASE_L_CANDIDATE.md']) {
    assert.ok(await exists(name), `${name} is missing`);
  }
  for (const name of ['RELEASE_A.md','RELEASE_B.md','RELEASE_C.md','RELEASE_D.md','RELEASE_E.md',
    'INSTALL.txt','PATCH_README.md','README.txt','ui/index.html.v193-boot-hotfix.bak',
    'Falco_Configuration','docs/DOMAIN_PATH_MIGRATION.md','docs/RELEASE_L_CANDIDATE.md',
    'ACTIONS.json','ACTIONS_MANIFEST.json','CONFIG_MANIFEST.json','CONNECTION_RESOLUTION_INSTRUCTIONS.md',
    'EXAMPLES_README.md','PROFILE_ID_REGRESSION.md','SHA256SUMS.txt','TESTS.json',
    'UI_NAVIGATION_REGISTRY.md','WORKER_INSTRUCTIONS.md','WORKER_KNOWLEDGE.md','examples.es.json',
    'OVERLAY_INSTALL_UI_INTELLIGENCE_V1.txt','UI_INTELLIGENCE_V1_0_1_MANUAL_CASE_FIX.md',
    'UI_INTELLIGENCE_V1_0_2_BROWSER_FIX.md']) {
    assert.equal(await exists(name), false, `${name} should not be in the active tree`);
  }
});

test('only the current Copilot QA package is discoverable; legacy snapshots are archived', async () => {
  const qaRoot = path.join(root, 'falco-qa');
  const registry = await loadRegistry(qaRoot);
  assert.equal(registry.workers.filter(item => item.worker === 'falco-studio-copilot').length, 1);
  assert.equal(registry.workers.find(item => item.worker === 'falco-studio-copilot').path, 'falco-studio-copilot-v2');
  assert.equal(await exists('falco-qa/falco-studio-copilot/falco-spec.json'), false);
  for (const name of ['falco-qa/archive/falco-studio-copilot-pre-recreation/falco-spec.json',
    'falco-qa/falco-studio-copilot-v2/reports/.gitkeep']) assert.ok(await exists(name), name);
  assert.equal(await exists('falco-qa/archive/falco-studio-copilot-legacy-root'), false);
  assert.equal(await exists('falco-qa/archive/legacy-snapshots/falco-studio-copilot-legacy-root'), true);
  const archivedReports = await fs.readdir(path.join(root, 'falco-qa/archive/falco-studio-copilot-pre-recreation/reports'));
  assert.equal(archivedReports.filter(name => name.endsWith('.json')).length, 12);
});

test('agent instructions and canonical source domains are present; no flat modules or regression suites', async () => {
  assert.ok(await exists('AGENTS.md'));
  assert.ok(await exists('docs/architecture/DOMAIN_PATH_MIGRATION.md'));
  for (const dir of ['cloudflare','projects','runtime','providers','studio','test-lab','shared']) {
    assert.ok((await fs.readdir(path.join(root, 'lib', dir))).some(name => name.endsWith('.mjs')), dir);
  }
  for (const dir of ['cloudflare','projects','runtime','providers','studio','copilot','test-lab','tooling']) {
    assert.ok((await fs.readdir(path.join(root, 'tests', dir))).some(name => name.endsWith('.test.mjs')), dir);
  }
  assert.deepEqual((await fs.readdir(path.join(root, 'lib'))).filter(name => name.endsWith('.mjs')), []);
  assert.deepEqual((await fs.readdir(path.join(root, 'tests'))).filter(name => name.endsWith('.test.mjs')), []);
  const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.test, 'node --test "tests/*/*.test.mjs"');
  assert.match(pkg.scripts.check, /falco:qa:core:v2.*falco:check-examples.*falco:check-examples:es/);
});
