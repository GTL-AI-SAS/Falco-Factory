import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRegistry } from '../../falco-qa/lib/cli.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const exists = async name => fs.access(path.join(root, name)).then(() => true, () => false);

test('current docs and launcher entrypoints occupy the canonical layout', async () => {
  for (const name of ['README.md','INSTALL.md','main.cmd','package.json','package-lock.json',
    'docs/README.md','docs/REPOSITORY_STRUCTURE.md','docs/guides/CLOUDFLARE_CONNECTIONS.md',
    'docs/copilot/FALCO_STUDIO_COPILOT.md','docs/qa/FALCO_QA.md',
    'docs/copilot/status/COPILOT_MANUAL_ACCEPTANCE_2026-12-03.md','docs/releases/RELEASE_E.md',
    'docs/releases/FACTORY_HISTORY.md','docs/archive/legacy-patches/INSTALL_RELEASE_E.md']) {
    assert.ok(await exists(name), `${name} is missing`);
  }
  for (const name of ['RELEASE_A.md','RELEASE_B.md','RELEASE_C.md','RELEASE_D.md','RELEASE_E.md',
    'INSTALL.txt','PATCH_README.md','README.txt','ui/index.html.v193-boot-hotfix.bak']) {
    assert.equal(await exists(name), false, `${name} should not be in the active tree`);
  }
});

test('only the current Copilot QA package is discoverable; legacy snapshots are archived', async () => {
  const qaRoot = path.join(root, 'falco-qa');
  const registry = await loadRegistry(qaRoot);
  assert.equal(registry.workers.filter(item => item.worker === 'falco-studio-copilot').length, 1);
  assert.equal(registry.workers.find(item => item.worker === 'falco-studio-copilot').path, 'falco-studio-copilot-v2');
  assert.equal(await exists('falco-qa/falco-studio-copilot/falco-spec.json'), false);
  for (const name of ['falco-qa/archive/falco-studio-copilot-legacy-root/falco-spec.json',
    'falco-qa/archive/falco-studio-copilot-pre-recreation/falco-spec.json',
    'falco-qa/falco-studio-copilot-v2/reports/.gitkeep']) assert.ok(await exists(name), name);
});

test('agent instructions and canonical source domains are present; no flat modules or regression suites', async () => {
  assert.ok(await exists('AGENTS.md'));
  assert.ok(await exists('docs/DOMAIN_PATH_MIGRATION.md'));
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
