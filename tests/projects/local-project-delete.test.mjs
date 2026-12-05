import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createUiServer } from '../../lib/studio/ui-server.mjs';
import { normalizeConfig } from '../../lib/shared/args.mjs';
import { generate } from '../../lib/projects/generate.mjs';
import { readProject } from '../../lib/projects/projects.mjs';

const ACCOUNT = '1234567890abcdef1234567890abcdef';
const OTHER_ACCOUNT = 'abcdefabcdefabcdefabcdefabcdefab';

async function createProject(root, { folder = 'falco-local-delete', name = folder, accountId = ACCOUNT } = {}) {
  const config = normalizeConfig({ name, business: 'Local Delete Test', provider: 'anthropic', model: 'claude-sonnet-5-5',
    origin: 'http://localhost:3000', 'account-id': accountId, output: path.join('.generated', folder) }, root);
  Object.assign(config, { faq: 'Local FAQ', instructions: 'Local instructions', historyEnabled: true });
  await generate(config);
  return readProject(root, folder);
}

async function setup(t, { cloudWorkers } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'falco-local-delete-'));
  const cloudCalls = [];
  const server = createUiServer({ root, port: 0, runner: {
    cloudWorkers: async input => { cloudCalls.push(input); return cloudWorkers ? cloudWorkers(input) : { accountId: ACCOUNT, workers: [], inventoryComplete: true }; }
  }});
  const url = await server.listen();
  const bootstrap = await (await fetch(url + '/api/bootstrap')).json();
  t.after(async () => { await server.close(); await fs.rm(root, { recursive: true, force: true }); });
  return {
    root, url, cloudCalls,
    get: async route => { const response = await fetch(url + route); return { status: response.status, body: await response.json() }; },
    post: async (route, data) => {
      const response = await fetch(url + route, { method: 'POST', headers: {
        'Content-Type': 'application/json', Origin: url, 'X-Falco-Local-Token': bootstrap.token
      }, body: JSON.stringify(data) });
      return { status: response.status, body: await response.json() };
    }
  };
}

function confirmation(project, overrides = {}) {
  return { name: project.name, confirmName: project.name, revision: project.revision, acknowledge: 'DELETE LOCAL COPY', ...overrides };
}

test('manual local deletion removes only local project and its orphaned operation history; Cloudflare is never queried', async t => {
  const e = await setup(t);
  const project = await createProject(e.root);
  const operationDir = path.join(e.root, '.falco-operations', project.name);
  await fs.mkdir(operationDir, { recursive: true });
  await fs.writeFile(path.join(operationDir, '00000000-0000-4000-8000-000000000001.json'), '{}');
  const connectionMetadata = path.join(e.root, '.falco-connections.json');
  await fs.writeFile(connectionMetadata, '{"profiles":[]}');

  const result = await e.post(`/api/projects/${project.folder}/delete-local`, confirmation(project));
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.deleted, { folder: project.folder, name: project.name, accountId: ACCOUNT });
  assert.equal(result.body.operationHistoryRemoved, true);
  assert.equal(result.body.remoteResourcesChanged, false);
  assert.equal(result.body.cloudflareWorkerRetained, true);
  assert.equal(e.cloudCalls.length, 0);
  await assert.rejects(fs.stat(project.output), { code: 'ENOENT' });
  await assert.rejects(fs.stat(operationDir), { code: 'ENOENT' });
  assert.equal(await fs.readFile(connectionMetadata, 'utf8'), '{"profiles":[]}');
});

test('manual local deletion rejects missing or incorrect confirmation and stale revisions', async t => {
  const e = await setup(t);
  const project = await createProject(e.root);
  let result = await e.post(`/api/projects/${project.folder}/delete-local`, confirmation(project, { acknowledge: '' }));
  assert.equal(result.status, 400);
  result = await e.post(`/api/projects/${project.folder}/delete-local`, confirmation(project, { confirmName: 'wrong-name' }));
  assert.equal(result.status, 400);
  result = await e.post(`/api/projects/${project.folder}/delete-local`, confirmation(project, { revision: '0'.repeat(64) }));
  assert.equal(result.status, 409);
  assert.ok((await fs.stat(project.output)).isDirectory());
});

test('manual local deletion refuses locked projects and preserves their files', async t => {
  const e = await setup(t);
  const project = await createProject(e.root);
  const lock = project.output + '.falco-lock';
  await fs.writeFile(lock, 'another process');
  const result = await e.post(`/api/projects/${project.folder}/delete-local`, confirmation(project));
  assert.equal(result.status, 409);
  assert.match(result.body.error, /locked/i);
  assert.ok((await fs.stat(project.output)).isDirectory());
});

test('manual local deletion keeps shared operation history when another local project uses the same Worker name', async t => {
  const e = await setup(t);
  const first = await createProject(e.root, { folder: 'falco-shared-first', name: 'falco-shared-worker', accountId: ACCOUNT });
  await createProject(e.root, { folder: 'falco-shared-second', name: 'falco-shared-worker', accountId: OTHER_ACCOUNT });
  const operationDir = path.join(e.root, '.falco-operations', first.name);
  await fs.mkdir(operationDir, { recursive: true });
  await fs.writeFile(path.join(operationDir, '00000000-0000-4000-8000-000000000001.json'), '{}');
  const result = await e.post(`/api/projects/${first.folder}/delete-local`, confirmation(first));
  assert.equal(result.status, 200);
  assert.equal(result.body.operationHistoryRemoved, false);
  assert.ok((await fs.stat(operationDir)).isDirectory());
  assert.ok((await fs.stat(path.join(e.root, '.generated', 'falco-shared-second'))).isDirectory());
  assert.equal(e.cloudCalls.length, 0);
});

test('local project deletion confirmation dialog and trash control are present in Studio', async t => {
  const e = await setup(t);
  const html = await (await fetch(e.url)).text();
  const app = await (await fetch(e.url + '/app.js')).text();
  assert.match(html, /id="deleteLocalProjectDialog"/);
  assert.match(html, /id="deleteLocalProjectConfirmName"/);
  assert.match(app, /className='project-delete'/);
  assert.match(app, /\/delete-local/);
  assert.match(app, /remoteResourcesChanged !== false/);
});
