import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createUiServer } from '../../../../lib/studio/ui-server.mjs';
import { falcoActions } from '../../../../copilot/actions.manifest.js';
import { normalizeActions } from '../../../../frontend-kit-template/actions/action-contract.js';

let chromium;
try { ({ chromium } = await import('playwright')); } catch { /* Browser suite is optional when Playwright is not installed. */ }

const actionSpecs = normalizeActions(falcoActions);
const actionDefinition = id => actionSpecs.find(item => item.id === id);
const ACCOUNT = 'a'.repeat(32);
const REQUEST_IDS = {
  navigate: '11111111-1111-4111-a111-111111111111',
  configure: '22222222-2222-4222-a222-222222222222'
};

async function waitForTelemetrySettled(requests,statuses) {
  const deadline=Date.now()+5000;
  while(Date.now()<deadline && (requests.length===0 || statuses.length<requests.length)) {
    await new Promise(resolve=>setTimeout(resolve,25));
  }
  assert.ok(requests.length>0,'Expected at least one local lifecycle telemetry request.');
  assert.equal(statuses.length,requests.length,'Every local lifecycle telemetry request must receive a response.');
  assert.ok(statuses.every(status=>status===202),'Every lifecycle telemetry write must be accepted by Studio.');
}

function actionProposal(id, params, requestId, reply) {
  return Response.json({
    reply,
    action: { id, params },
    actionRequestId: requestId,
    actionDefinition: actionDefinition(id)
  });
}

async function runStudioScenario({ startView = 'connections', cancelConfigure = false, preloadGeminiCatalog = false } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'falco-studio-workflow-qa-'));
  const chatBodies = [];
  const telemetryRequests = [];
  const telemetryStatuses = [];
  let generateCalls = 0;
  let deployCalls = 0;
  let browser;
  let app;
  try {
    const runner = {
      connections: {
        list: async () => [],
        verify: async () => ({ connected: false, factoryCompatible: false, accounts: [], recommendation: 'No real Cloudflare credentials are used by this browser fixture.' })
      },
      connectionStatus: async () => ({
        wranglerReady: true,
        version: '4.166.0',
        installedVersion: '4.166.0',
        cliPresent: true,
        nodeVersion: process.version,
        platform: process.platform
      }),
      authDiagnostics: async () => ({
        connected: false,
        factoryCompatible: false,
        secureStorage: false,
        accounts: [],
        permissions: { workersRead: { status: 'not_checked', label: 'Not checked' } },
        recommendation: 'Isolated browser test; no Cloudflare credentials are configured.'
      }),
      cloudWorkers: async () => ({ accountId: ACCOUNT, workers: [], inventoryComplete: true }),
      copilotProtocolFetcher: async () => Response.json({ actionProtocolVersion: 3 }),
      chatFetch: async (_url, options) => {
        const body = JSON.parse(options.body);
        chatBodies.push(body);
        assert.equal(body.actionProtocol, 3, 'Studio must negotiate protocol v3 for sequential workflows.');

        if (!body.actionResult) {
          if (startView === 'create') {
            return actionProposal('studio.create.configure', {
              workerName: 'falco-test-final-2', provider: 'gemini', business: 'GTL AI QA', model: 'gemini-2.5-flash'
            }, REQUEST_IDS.configure, 'I will configure the requested Worker in the current Create form.');
          }
          return actionProposal('studio.navigate', { view: 'create' }, REQUEST_IDS.navigate, 'I will open Create first.');
        }

        if (body.actionResult.status === 'cancelled') {
          throw new Error('Cancelled Create confirmation must be resolved locally without a model continuation.');
        }
        if (body.actionResult.status !== 'success') {
          return Response.json({ reply: 'The workflow stopped because the previous operation did not succeed.' });
        }

        if (body.actionResult.action.id === 'studio.navigate') {
          return actionProposal('studio.create.configure', {
            workerName: 'falco-test-final-2', provider: 'gemini', business: 'GTL AI QA', model: 'gemini-2.5-flash'
          }, REQUEST_IDS.configure, 'Create is open. I will populate the requested settings.');
        }
        if (body.actionResult.action.id === 'studio.create.configure') {
          return Response.json({ reply: body.actionResult.data.modelRequired
            ? 'The Create form contains falco-test-final-2, Gemini and GTL AI QA. The requested model is not in the loaded catalog yet; fetch models locally. Nothing was generated or deployed.'
            : 'The Create form contains falco-test-final-2, Gemini, GTL AI QA and the selected gemini-2.5-flash model. Nothing was generated or deployed.' });
        }
        throw new Error(`Unexpected action result in QA fixture: ${body.actionResult.action?.id}`);
      },
      generate: async () => { generateCalls++; throw new Error('Generation must not run during this configuration-only workflow.'); },
      deploy: async () => { deployCalls++; throw new Error('Deployment must not run during this configuration-only workflow.'); }
    };

    app = createUiServer({ root, port: 0, runner, copilotProtocolFetcher: runner.copilotProtocolFetcher });
    const base = await app.listen();
    try {
      browser = await chromium.launch({
        ...(process.env.FALCO_CHROMIUM ? { executablePath: process.env.FALCO_CHROMIUM } : {}),
        headless: true,
        args: process.platform === 'linux' ? ['--no-sandbox', '--disable-dev-shm-usage'] : []
      });
    } catch (error) {
      return { skipped: `Playwright browser binary unavailable: ${error.message}` };
    }

    const page = await browser.newPage({
      viewport: { width: 1365, height: 900 },
      reducedMotion: 'reduce'
    });
    page.setDefaultTimeout(10000);
    const pageErrors = [];
    const nonCopilotWrites = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('request', request => {
      const url = new URL(request.url());
      if (request.method() === 'POST' && url.pathname === '/api/copilot/telemetry') {
        let payload={};
        try { payload=JSON.parse(request.postData() || '{}'); } catch {}
        telemetryRequests.push(payload);
        return;
      }
      if (request.method() === 'POST' && url.pathname.startsWith('/api/') && !['/api/copilot/chat','/api/studio/session','/api/provider-models'].includes(url.pathname)) {
        nonCopilotWrites.push(`${request.method()} ${url.pathname}`);
      }
    });
    page.on('response', response => {
      const url = new URL(response.url());
      if(response.request().method()==='POST' && url.pathname==='/api/copilot/telemetry') telemetryStatuses.push(response.status());
    });

    await page.goto(base);
    // Reduced-motion mode can auto-dismiss the intro before Playwright sees
    // the skip button. Synchronize on the real ready state instead.
    await page.waitForFunction(() => document.querySelector('#studioIntro')?.hidden === true, null, { timeout: 10000 });
    await page.waitForFunction(() => document.querySelector('#sidebarCopilot')?.disabled === false, null, { timeout: 10000 });

    if (startView === 'connections') {
      await page.locator('#sidebarConnections').click();
      await page.waitForFunction(() => document.querySelector('#connectionsView')?.hidden === false);
    } else if (startView === 'manage') {
      await page.locator('#sidebarManage').click();
      await page.waitForFunction(() => document.querySelector('#manageView')?.hidden === false);
    } else {
      assert.equal(await page.locator('#createView').isVisible(), true);
    }

    if (preloadGeminiCatalog) {
      assert.equal(startView,'create','The preloaded model-catalog scenario starts directly in Create.');
      await page.route('**/api/provider-models', route => route.fulfill({
        status:200,
        contentType:'application/json',
        body:JSON.stringify({ models:[{ id:'gemini-2.5-flash', label:'Gemini Flash' }] })
      }));
      // The radio input is intentionally visually hidden; interact with the
      // visible provider card exactly as a user would, then verify its state.
      await page.locator('label.provider[data-provider="gemini"]').click();
      assert.equal(
        await page.locator('input[name="provider"][value="gemini"]').isChecked(),
        true,
        'Clicking the visible Gemini provider card selects its radio input.'
      );
      await page.locator('#apiKey').fill('test-gemini-key-not-for-chat');
      await page.locator('#loadModels').click();
      await page.waitForFunction(() => document.querySelector('#model')?.disabled === false);
      await page.locator('#model').selectOption('gemini-2.5-flash');
    }

    await page.locator('#sidebarCopilot').click();
    const input = page.locator('#falcoCopilotMount [data-falco-input]');
    await input.waitFor({ state: 'visible' });
    await input.fill('Create falco-test-final-2 using Gemini with business label GTL AI QA and request model gemini-2.5-flash. Configure the form only; do not generate or deploy.');
    await page.locator('#falcoCopilotMount [data-falco-send]').click();

    const confirmation = page.locator('#falcoCopilotMount [data-falco-confirmation][role="group"]');
    await confirmation.waitFor({ state: 'visible' });
    assert.equal(await page.locator('#workspaceMode').textContent(), 'Create new');
    assert.equal(await page.locator('#createView').isVisible(), true);
    assert.equal(await page.locator('#name').inputValue(), '', 'Navigation alone must not configure the form before the user confirms the configuration step.');
    assert.equal(await page.locator('input[name="provider"][value="anthropic"]').isChecked(), !preloadGeminiCatalog);
    assert.equal(await page.locator('input[name="provider"][value="gemini"]').isChecked(), preloadGeminiCatalog);
    const originalBusiness = await page.locator('#business').inputValue();

    const expectedCallsBeforeConfirmation = startView === 'create' ? 1 : 2;
    assert.equal(chatBodies.length, expectedCallsBeforeConfirmation, 'The next proposal must arrive only after the previous step has completed.');
    if (startView !== 'create') {
      assert.equal(chatBodies[1].actionResult.action.id, 'studio.navigate');
      assert.equal(chatBodies[1].actionResult.status, 'success');
      assert.equal(chatBodies[1].actionResult.data.view, 'create');
      if (startView === 'connections') assert.equal(await page.locator('#connectionsView').isVisible(), false);
      if (startView === 'manage') assert.equal(await page.locator('#manageView').isVisible(), false);
    }

    if (cancelConfigure) await confirmation.locator('[data-falco-cancel]').click();
    else await confirmation.locator('[data-falco-confirm]').click();

    const finalReply = page.locator('#falcoCopilotMount .falco__bubble--assistant').last();
    await finalReply.waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.querySelectorAll('#falcoCopilotMount .falco__bubble--assistant').length >= 2);
    const replyText = await finalReply.textContent();

    if (cancelConfigure) {
      assert.match(replyText, /operación no ejecutada|no se ejecutó|cancelled/i);
      assert.equal(await page.locator('#name').inputValue(), '');
      assert.equal(await page.locator('input[name="provider"][value="anthropic"]').isChecked(), true);
      assert.equal(await page.locator('#business').inputValue(), originalBusiness);
    } else {
      assert.match(replyText, /falco-test-final-2.*Gemini.*GTL AI QA/i);
      assert.equal(await page.locator('#name').inputValue(), 'test-final-2');
      assert.equal(await page.locator('input[name="provider"][value="gemini"]').isChecked(), true);
      assert.equal(await page.locator('#business').inputValue(), 'GTL AI QA');
      assert.equal(await page.locator('#createDeploymentTarget').inputValue(), '', 'No Cloudflare account is selected implicitly.');
      assert.equal(chatBodies.at(-1).actionResult.status, 'success');
      assert.equal(chatBodies.at(-1).actionResult.action.id, 'studio.create.configure');
      assert.equal(chatBodies.at(-1).actionResult.data.workerName, 'falco-test-final-2');
      assert.equal(chatBodies.at(-1).actionResult.data.provider, 'gemini');
      assert.equal(chatBodies.at(-1).actionResult.data.business, 'GTL AI QA');
      assert.equal(chatBodies.at(-1).actionResult.data.businessRequired, false);
      if (preloadGeminiCatalog) {
        assert.equal(await page.locator('#model').inputValue(), 'gemini-2.5-flash');
        assert.equal(await page.locator('#model').isDisabled(), false);
        assert.equal(await page.locator('#apiKey').inputValue(), 'test-gemini-key-not-for-chat');
        assert.equal(chatBodies.at(-1).actionResult.data.modelRequired, false);
        assert.equal(chatBodies.at(-1).actionResult.data.providerKeyRequired, false);
        assert.equal(chatBodies.at(-1).actionResult.data.configuredFields, 'workerName,provider,business,model');
        assert.doesNotMatch(JSON.stringify(chatBodies), /test-gemini-key-not-for-chat/, 'Provider keys must never enter the Copilot chat request.');
      } else {
        assert.equal(await page.locator('#model').inputValue(), '');
        assert.equal(await page.locator('#model').isDisabled(), true, 'Model selection remains a separate local setup step.');
        assert.equal(await page.locator('#apiKey').inputValue(), '', 'No provider credential is entered or stored by this workflow.');
        assert.equal(chatBodies.at(-1).actionResult.data.modelRequired, true);
        assert.equal(chatBodies.at(-1).actionResult.data.providerKeyRequired, true);
        assert.equal(chatBodies.at(-1).actionResult.data.configuredFields, 'workerName,provider,business');
      }
    }

    assert.equal(generateCalls, 0, 'Configuration must not generate project files.');
    assert.equal(deployCalls, 0, 'Configuration must not deploy to Cloudflare.');
    await waitForTelemetrySettled(telemetryRequests,telemetryStatuses);
    assert.deepEqual(nonCopilotWrites, [], 'The workflow must not make operational write requests; local lifecycle telemetry is checked separately.');
    for(const event of telemetryRequests) {
      assert.match(event.requestId,/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
      assert.match(event.actionId,/^studio\./);
      assert.doesNotMatch(JSON.stringify(event),/apiKey|password|secret|authorization|accessToken|refreshToken/i,'Telemetry payloads must not contain credentials.');
    }
    const telemetryFile=path.join(root,'.falco-operations','copilot-lifecycle.json');
    const telemetryEvents=JSON.parse(await fs.readFile(telemetryFile,'utf8'));
    assert.ok(Array.isArray(telemetryEvents) && telemetryEvents.length===telemetryRequests.length,'Every accepted telemetry event must be persisted to local Studio operation history.');
    if(cancelConfigure) {
      assert.ok(telemetryEvents.some(event=>event.stage==='user_cancelled' && event.actionId==='studio.create.configure' && event.reason==='user_declined'),
        'A declined Create confirmation must be recorded with the user_declined reason.');
      assert.ok(telemetryEvents.some(event=>event.stage==='final_state' && event.actionId==='studio.create.configure' && event.status==='cancelled' && event.reason==='user_declined'),
        'The cancelled action must have a persisted terminal state.');
      assert.equal(telemetryEvents.some(event=>event.stage==='handler_invoked' && event.actionId==='studio.create.configure'),false,
        'A declined Create configuration must never invoke its action handler.');
      assert.equal(chatBodies.length,expectedCallsBeforeConfirmation,
        'Cancellation is local: it must not send a cancelled action result back to the model.');
    } else {
      assert.equal(chatBodies.length,expectedCallsBeforeConfirmation+1,'A successful action result is returned to the model exactly once.');
    }
    assert.deepEqual(pageErrors,[]);
    await page.close();
    return { skipped: null, chatRequests: chatBodies.length };
  } finally {
    await browser?.close().catch(() => {});
    await app?.close().catch(() => {});
    await fs.rm(root, { recursive: true, force: true });
  }
}

async function runOrSkip(t, options) {
  if (!chromium) return t.skip('Playwright is not installed in this host project. Run npm ci before the browser QA suite.');
  const result = await runStudioScenario(options);
  if (result.skipped) return t.skip(result.skipped);
}

test('browser E2E: Create from Connections navigates first, then configures the real Studio form', async t => {
  await runOrSkip(t, { startView: 'connections' });
});

test('browser E2E: Create from Manage navigates first, then configures the real Studio form', async t => {
  await runOrSkip(t, { startView: 'manage' });
});

test('browser E2E: Create from Create configures without redundant navigation', async t => {
  await runOrSkip(t, { startView: 'create' });
});

test('browser E2E: cancelling Create configuration stops before changing the real form', async t => {
  await runOrSkip(t, { startView: 'connections', cancelConfigure: true });
});

test('browser E2E: v2 Create prefill selects a requested model only when it exists in the local provider catalog', async t => {
  await runOrSkip(t, { startView: 'create', preloadGeminiCatalog: true });
});
