import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

let chromium;
try { ({ chromium } = await import('playwright')); } catch { /* Optional in host applications. */ }

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const workspaceRoot = path.resolve(packageRoot, '../..');
const REQUEST_IDS = Object.freeze([
  '11111111-1111-4111-a111-111111111111',
  '22222222-2222-4222-a222-222222222222'
]);
async function findKitRoot() {
  for (const candidate of [path.join(workspaceRoot, 'frontend-kit-template'), workspaceRoot]) {
    if (await fs.access(path.join(candidate, 'core/falco-client.js')).then(() => true, () => false) &&
        await fs.access(path.join(candidate, 'widget/falco-widget.js')).then(() => true, () => false)) return candidate;
  }
  throw new Error('Could not locate the exported frontend-kit assets.');
}
async function loadStaticServer() {
  for (const candidate of [
    path.join(workspaceRoot, 'integration/tools/falco-static-server.mjs'),
    path.join(workspaceRoot, 'frontend-kit-template/integration/tools/falco-static-server.mjs')
  ]) {
    if (await fs.access(candidate).then(() => true, () => false)) return import(pathToFileURL(candidate).href);
  }
  throw new Error('Could not locate the local static test server.');
}

async function runScenario({ cancelConfiguration = false, doubleConfirm = false, expireConfirmation = false } = {}) {
  const kitRoot = await findKitRoot();
  const { createStaticServer } = await loadStaticServer();
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'falco-widget-qa-'));
  let server, browser;
  try {
    await fs.cp(path.join(kitRoot, 'core'), path.join(tempRoot, 'core'), { recursive: true });
    await fs.cp(path.join(kitRoot, 'widget'), path.join(tempRoot, 'widget'), { recursive: true });
    await fs.mkdir(path.join(tempRoot, 'actions'), { recursive: true });
    await fs.mkdir(path.join(tempRoot, 'config'), { recursive: true });
    for (const file of ['action-controller.js', 'action-contract.js']) await fs.copyFile(path.join(kitRoot, 'actions', file), path.join(tempRoot, 'actions', file));

    const actions = [
      { id: 'demo.navigate', description: 'Open a Studio view.', parameters: { view: { type: 'string', enum: ['connections', 'create'], description: 'Studio view' } }, requiresConfirmation: false, resultFields: ['view'] },
      { id: 'demo.configure', description: 'Configure a local Falco project.', parameters: { workerName: { type: 'string', minLength: 7, maxLength: 63, description: 'Worker name' }, provider: { type: 'string', enum: ['gemini', 'openai'], description: 'AI provider' } }, requiresConfirmation: true, resultFields: ['workerName', 'provider'] }
    ];
    await fs.writeFile(path.join(tempRoot, 'actions/actions.manifest.js'), `export const falcoActions = Object.freeze(${JSON.stringify(actions)});\n`);
    await fs.writeFile(path.join(tempRoot, 'config/falco.config.js'), `export const falcoConfig = Object.freeze({ endpoint: 'https://falco-qa-mock.example.workers.dev/chat', actionProtocol: 3, maxWorkflowSteps: 5, timeoutMs: 10000, maxHistory: 8, assistantName: 'QA Falco', welcomeMessage: 'Ready' });\n`);
    await fs.writeFile(path.join(tempRoot, 'index.html'), `<!doctype html><html><head><meta charset="utf-8"><title>Falco QA</title></head><body><div id="mount"></div><script type="module">
      import { mountFalcoWidget } from './widget/falco-widget.js';
      const actions = ${JSON.stringify(actions)};
      const calls = []; window.__falcoCalls = calls; window.__falcoBodies = []; window.__falcoLifecycle = [];
      const first = { id: 'demo.navigate', params: { view: 'create' } };
      const second = { id: 'demo.configure', params: { workerName: 'falco-test-final-2', provider: 'gemini' } };
      const requestIds = ${JSON.stringify(REQUEST_IDS)};
      const fetchImpl = async (_url, init) => {
        const body = JSON.parse(init.body); window.__falcoBodies.push(body);
        if (!body.actionResult) return Response.json({ reply: 'Opening Create.', action: first, actionRequestId: requestIds[0], actionDefinition: actions[0] });
        if (body.actionResult.status === 'cancelled') {
          throw new Error('Cancelled actions must be resolved locally and must not trigger a model continuation.');
        }
        if (body.actionResult.action.id === 'demo.navigate') return Response.json({ reply: 'Create is open. Configure the project.', action: second, actionRequestId: requestIds[1], actionDefinition: actions[1] });
        return Response.json({ reply: 'Worker configured successfully.' });
      };
      const actionHandlers = {
        'demo.navigate': async params => { calls.push({ id: 'demo.navigate', params }); return { ok: true, data: { view: params.view }, message: 'Create opened.' }; },
        'demo.configure': async params => { calls.push({ id: 'demo.configure', params }); return { ok: true, data: { workerName: params.workerName, provider: params.provider }, message: 'Project configured.' }; }
      };
      await mountFalcoWidget('#mount', {
        fetchImpl,
        actionHandlers,
        confirmationTimeoutMs:${expireConfirmation ? 1000 : 120000},
        confirmationDeclinedMessage:'Configuration cancelled; no changes were made.',
        onActionLifecycle:event=>window.__falcoLifecycle.push(event)
      });
    </script></body></html>`);

    server = await createStaticServer({ root: tempRoot, port: 0, host: 'localhost' });
    try { browser = await chromium.launch({ ...(process.env.FALCO_CHROMIUM ? { executablePath: process.env.FALCO_CHROMIUM } : {}), headless: true }); }
    catch (error) { return { skipped: `Playwright browser binary unavailable: ${error.message}` }; }
    const page = await browser.newPage();
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.goto(`http://localhost:${server.address().port}/`);
    await page.getByRole('button', { name: 'Chat' }).click();
    await page.getByPlaceholder('Write a message').fill('Open Create and configure falco-test-final-2 using Gemini.');
    await page.getByRole('button', { name: 'Send' }).click();
    await page.getByRole('group', { name: 'Confirm action' }).waitFor({ state: 'visible', timeout: 5000 });
    const beforeConfirmation = await page.evaluate(() => window.__falcoCalls.map(item => item.id));
    assert.deepEqual(beforeConfirmation, ['demo.navigate'], 'The first action must finish before the second action asks for confirmation.');
    if (expireConfirmation) await page.waitForTimeout(1150);
    else if (cancelConfiguration) await page.getByRole('button', { name: 'Cancel' }).click();
    else if (doubleConfirm) await page.getByRole('button', { name: 'Confirm' }).dblclick();
    else await page.getByRole('button', { name: 'Confirm' }).click();
    const expectedCancelled=cancelConfiguration||expireConfirmation;
    const expectedReply = expireConfirmation
      ? 'La confirmación venció antes de ejecutarse. No se realizó ningún cambio.'
      : cancelConfiguration
        ? 'Configuration cancelled; no changes were made.'
        : 'Worker configured successfully.';
    await page.getByText(expectedReply, { exact: true }).waitFor({ state: 'visible', timeout: 5000 });
    if(expireConfirmation) {
      await page.getByText('La confirmación venció; no se ejecutó la operación.', { exact: true }).waitFor({ state: 'visible', timeout: 1000 });
    }
    const calls = await page.evaluate(() => window.__falcoCalls);
    const bodies = await page.evaluate(() => window.__falcoBodies);
    assert.deepEqual(calls.map(item => item.id), expectedCancelled ? ['demo.navigate'] : ['demo.navigate', 'demo.configure']);
    // The model sees the initial proposal and the successful navigation result.
    // A declined/expired confirmation is resolved locally: it must not trigger
    // another provider request merely to tell the model that the user cancelled.
    assert.equal(bodies.length, expectedCancelled ? 2 : 3);
    assert.ok(bodies.every(body => body.actionProtocol === 3));
    assert.equal(bodies[1].actionResult.status, 'success');
    assert.equal(bodies[1].actionResult.action.id, 'demo.navigate');
    if (!expectedCancelled) {
      assert.equal(bodies[2].actionResult.status, 'success');
      assert.equal(bodies[2].actionResult.action.id, 'demo.configure');
    } else {
      assert.equal(bodies.some(body => body.actionResult?.status === 'cancelled'), false);
    }
    const lifecycle=await page.evaluate(()=>window.__falcoLifecycle);
    const second=lifecycle.filter(event=>event.requestId===REQUEST_IDS[1]);
    assert.ok(second.some(event=>event.stage==='action_proposed'));
    assert.ok(second.some(event=>event.stage==='confirmation_displayed'));
    assert.ok(second.some(event=>event.stage==='context_validated'));
    assert.ok(second.some(event=>event.stage==='user_cancelled'&&event.reason===(expireConfirmation?'confirmation_expired':'user_declined'))===expectedCancelled);
    assert.equal(second.filter(event=>event.stage==='handler_invoked').length,expectedCancelled?0:1);
    assert.equal(second.filter(event=>event.stage==='final_state').length,1);
    assert.deepEqual(pageErrors, []);
    await page.close();
    return { skipped: null };
  } finally {
    await browser?.close().catch(() => {});
    await new Promise(resolve => server?.close(resolve) ?? resolve());
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}

test('browser E2E: widget completes a sequential two-action workflow with separate confirmation', async t => {
  if (!chromium) return t.skip('Playwright is not installed in this host project.');
  const result = await runScenario();
  if (result.skipped) return t.skip(result.skipped);
});

test('browser E2E: cancelling the second action stops the workflow without executing it', async t => {
  if (!chromium) return t.skip('Playwright is not installed in this host project.');
  const result = await runScenario({ cancelConfiguration: true });
  if (result.skipped) return t.skip(result.skipped);
});

test('browser E2E: double-clicking Confirm dispatches the action only once',async t=>{
  if(!chromium)return t.skip('Playwright is not installed in this host project.');
  const result=await runScenario({doubleConfirm:true});
  if(result.skipped)return t.skip(result.skipped);
});

test('browser E2E: an expired confirmation stops without dispatching the action',async t=>{
  if(!chromium)return t.skip('Playwright is not installed in this host project.');
  const result=await runScenario({expireConfirmation:true});
  if(result.skipped)return t.skip(result.skipped);
});
