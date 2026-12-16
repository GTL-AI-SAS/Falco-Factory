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

const actions = normalizeActions(falcoActions);
const actionDefinition = id => actions.find(item => item.id === id);
const ACCOUNT = 'a'.repeat(32);

async function waitForTelemetrySettled(requests,statuses) {
  const deadline=Date.now()+5000;
  while(Date.now()<deadline && (requests.length===0 || statuses.length<requests.length)) {
    await new Promise(resolve=>setTimeout(resolve,25));
  }
  assert.ok(requests.length>0,'Expected at least one local lifecycle telemetry request.');
  assert.equal(statuses.length,requests.length,'Every local lifecycle telemetry request must receive a response.');
  assert.ok(statuses.every(status=>status===202),'Every lifecycle telemetry write must be accepted by Studio.');
}

async function runScenario() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'falco-copilot-account-context-qa-'));
  const chatBodies = [];
  const cloudWorkerCalls = [];
  const pageErrors = [];
  const writes = [];
  const telemetryRequests = [];
  const telemetryStatuses = [];
  let browser;
  let app;
  try {
    const runner = {
      connections:{ list:async()=>[], verify:async()=>({connected:false,factoryCompatible:false,accounts:[],recommendation:'No real credentials are used.'}) },
      connectionStatus:async()=>({wranglerReady:true,version:'4.166.0',installedVersion:'4.166.0',cliPresent:true,nodeVersion:process.version,platform:process.platform}),
      authDiagnostics:async()=>({connected:false,factoryCompatible:false,secureStorage:false,accounts:[],permissions:{workersRead:{status:'not_checked',label:'Not checked'}},recommendation:'Isolated browser fixture; no Cloudflare credentials are configured.'}),
      cloudWorkers:async ({accountId='',authProfile=''}={})=>{
        cloudWorkerCalls.push({accountId,authProfile});
        return {accountId:accountId || ACCOUNT,workers:[{name:'falco-example',source:'remote'}],inventoryComplete:true};
      },
      copilotProtocolFetcher:async()=>Response.json({actionProtocolVersion:3}),
      chatFetch:async(_url,options)=>{
        const body=JSON.parse(options.body);chatBodies.push(body);
        assert.equal(body.actionProtocol,3);
        if(!body.actionResult) return Response.json({
          reply:'I will discover Falco Workers in the selected Studio account.',
          action:{id:'studio.workers.discover',params:{}},
          actionRequestId:'33333333-3333-4333-a333-333333333333',
          actionDefinition:actionDefinition('studio.workers.discover')
        });
        assert.equal(body.actionResult.status,'success');
        return Response.json({reply:'I found one Falco Worker in the selected Cloudflare account. The inventory is complete.'});
      },
      generate:async()=>{throw new Error('Generate must not run during discovery.');},
      deploy:async()=>{throw new Error('Deploy must not run during discovery.');}
    };
    app=createUiServer({root,port:0,runner,copilotProtocolFetcher:runner.copilotProtocolFetcher});
    const base=await app.listen();
    try {
      browser=await chromium.launch({
        ...(process.env.FALCO_CHROMIUM?{executablePath:process.env.FALCO_CHROMIUM}:{}),
        headless:true,
        args:process.platform==='linux'?['--no-sandbox','--disable-dev-shm-usage']:[]
      });
    } catch(error) { return {skipped:`Playwright browser binary unavailable: ${error.message}`}; }

    const page=await browser.newPage({viewport:{width:1365,height:900},reducedMotion:'reduce'});
    page.setDefaultTimeout(10000);
    page.on('pageerror',error=>pageErrors.push(error.message));
    page.on('request',request=>{
      const url=new URL(request.url());
      if(request.method()==='POST' && url.pathname==='/api/copilot/telemetry') {
        let payload={};
        try { payload=JSON.parse(request.postData() || '{}'); } catch {}
        telemetryRequests.push(payload);
        return;
      }
      if(request.method()==='POST' && url.pathname.startsWith('/api/') && !['/api/copilot/chat','/api/studio/session'].includes(url.pathname)) {
        writes.push(`${request.method()} ${url.pathname}`);
      }
    });
    page.on('response',response=>{
      const url=new URL(response.url());
      if(response.request().method()==='POST' && url.pathname==='/api/copilot/telemetry') telemetryStatuses.push(response.status());
    });

    await page.goto(base);
    // These fixtures request reduced motion, so Studio may dismiss the intro
    // automatically as soon as startup is ready. Wait for the completed state
    // rather than trying to click a skip button that may already be hidden.
    await page.waitForFunction(()=>document.querySelector('#studioIntro')?.hidden===true);
    await page.waitForFunction(()=>document.querySelector('#sidebarCopilot')?.disabled===false);
    await page.locator('#sidebarManage').click();
    await page.waitForFunction(()=>document.querySelector('#manageView')?.hidden===false);
    await page.locator('#cloudCatalogPanel details.cloud-manual-account summary').click();
    await page.locator('#remoteAccountManual').fill(ACCOUNT);
    await page.locator('#sidebarCopilot').click();
    const input=page.locator('#falcoCopilotMount [data-falco-input]');
    await input.waitFor({state:'visible'});
    await input.fill('Discover Falco Workers in the Cloudflare account selected in this Studio view. Do not ask me to repeat its account ID.');
    await page.locator('#falcoCopilotMount [data-falco-send]').click();

    const finalReply=page.locator('#falcoCopilotMount .falco__bubble--assistant').last();
    await finalReply.waitFor({state:'visible'});
    await page.waitForFunction(()=>document.querySelectorAll('#falcoCopilotMount .falco__bubble--assistant').length>=2);
    assert.match(await finalReply.textContent(),/one Falco Worker.*complete/i);
    assert.equal(chatBodies.length,2);
    assert.equal(chatBodies[0].actionResult,undefined);
    assert.equal(chatBodies[1].actionResult.action.id,'studio.workers.discover');
    assert.deepEqual(chatBodies[1].actionResult.action.params,{},'The model should omit optional accountId/authProfile and rely on the selected Studio target.');
    assert.match(
      chatBodies[0].message,
      /(?:Selected Cloudflare target: account|Destino de Cloudflare seleccionado: cuenta) a{32}/i,
      'The selected account context must be present regardless of the Studio UI language.'
    );
    assert.equal(chatBodies[1].actionResult.status,'success');
    assert.equal(chatBodies[1].actionResult.data.accountId,ACCOUNT);
    assert.equal(chatBodies[1].actionResult.data.workerCount,1);
    assert.match(chatBodies[1].actionResult.data.workerNames,/falco-example/);
    assert.ok(cloudWorkerCalls.some(call=>call.accountId===ACCOUNT),'The local handler must call the real Studio API route with the selected account.');
    await waitForTelemetrySettled(telemetryRequests,telemetryStatuses);
    assert.deepEqual(writes,[],'Read-only discovery must not trigger operational POST requests; local lifecycle telemetry is checked separately.');
    for(const event of telemetryRequests) {
      assert.match(event.requestId,/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
      assert.match(event.actionId,/^studio\./);
      assert.doesNotMatch(JSON.stringify(event),/apiKey|password|secret|authorization|accessToken|refreshToken/i,'Telemetry payloads must not contain credentials.');
    }
    const telemetryFile=path.join(root,'.falco-operations','copilot-lifecycle.json');
    const telemetryEvents=JSON.parse(await fs.readFile(telemetryFile,'utf8'));
    assert.ok(Array.isArray(telemetryEvents) && telemetryEvents.length===telemetryRequests.length,'Every accepted telemetry event must be persisted to local Studio operation history.');
    assert.ok(telemetryEvents.some(event=>event.stage==='action_proposed'),'Persisted telemetry should include the Copilot action proposal.');
    assert.ok(telemetryEvents.some(event=>event.stage==='workflow_completed'),'Persisted telemetry should include the workflow final state.');
    assert.deepEqual(pageErrors,[]);
    await page.close();
    return {skipped:null};
  } finally {
    await browser?.close().catch(()=>{});
    await app?.close().catch(()=>{});
    await fs.rm(root,{recursive:true,force:true});
  }
}

test('browser E2E: omitted accountId is resolved from the selected Manage Workers context', async t=>{
  if(!chromium) return t.skip('Playwright is not installed in this host project. Run npm ci before the browser QA suite.');
  const result=await runScenario();
  if(result.skipped) return t.skip(result.skipped);
});
