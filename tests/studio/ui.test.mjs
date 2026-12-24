import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {fileURLToPath} from 'node:url';
import { randomUUID } from 'node:crypto';
import { createUiServer, configFromForm } from '../../lib/studio/ui-server.mjs';
import { createStudioIntro } from '../../ui/intro.js';
import { VERSION } from '../../lib/shared/args.mjs';
import { canonicalWorkerName, isStudioWorkerName } from '../../lib/shared/worker-names.mjs';
import {generate} from '../../lib/projects/generate.mjs';
import {readProject} from '../../lib/projects/projects.mjs';
import {importQualification,runQualificationGate} from '../../lib/projects/qualification.mjs';
import {liveCheckpointPath,writeLiveCheckpoint,liveConfigurationFingerprint,liveProviderConfigurationFingerprint,liveScheduleFingerprint} from '../../samy-qa/lib/live-checkpoint.mjs';

const baseline = { name: 'falco-ui-test', business: 'UI Test Business', provider: 'anthropic', model:'claude-sonnet-5-5', origin: 'http://localhost:3000', faq: 'Opening hours: 9 to 5', instructions: 'Only answer documented facts.' };

async function withServer(t, options = {}) {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'falco-ui-test-'));
  const app = createUiServer({ port: 0, root: tmp, ...options });
  const url = await app.listen();
  const bootstrap = await (await fetch(`${url}/api/bootstrap`)).json();
  t.after(async () => { await app.close(); await fs.rm(tmp, { recursive: true, force: true }); });
  return { tmp, app, url, token: bootstrap.token,
    async post(route, data, extraHeaders = {}) {
      const resp = await fetch(`${url}${route}`, { method: 'POST', headers: {
        'Content-Type': 'application/json', 'X-Falco-Local-Token': bootstrap.token, Origin: url, ...extraHeaders,
      }, body: JSON.stringify(data) });
      return { code: resp.status, body: await resp.json() };
    } };
}
async function waitForJob(env, id) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const response = await fetch(`${env.url}/api/jobs/${id}`);
    const data = await response.json();
    if (['failed', 'partial', 'deployed', 'generated'].includes(data.job.status)) return data.job;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error('Job did not finish');
}


test('Cloudflare Connections is a dedicated workspace with Wrangler diagnostics and FOX-compatible state helpers', async t => {
  const env = await withServer(t, { runner: { connectionStatus: async () => ({ wranglerReady:true,version:'4.166.0',installedVersion:'4.166.0',cliPresent:true,nodeVersion:'v22.16.0',platform:'win32' }) } });
  const html = await (await fetch(env.url)).text();
  assert.match(html, new RegExp(`v${VERSION.replaceAll('.', '\\.')}`));
  assert.match(html, new RegExp(`Samy Studio v${VERSION.replaceAll('.', '\\.')}`));
  assert.doesNotMatch(html, /__SAMY_STUDIO_VERSION__/);
  assert.match(html, /id="sidebarConnections"/);
  assert.match(html, /id="connectionsView" hidden/);
  assert.match(html,/id="welcomeMessage"/);
  assert.match(html,/id="manageWelcomeMessage"/);
  assert.match(html,/id="saveWelcomeMessage"/);
  assert.match(html,/id="qualityObservabilityPanel"/);
  assert.match(html,/id="qualificationProductionBoolean"/);
  for(const id of ['qualificationRunTechnical','qualificationRunProviders','qualificationRunRuntime','qualificationRunRegression','qualificationRunLive','qualificationRunStatus','qualificationRunOutput','qualificationLiveDialog','qualificationLiveForm','qualificationLiveCredentialFields','qualificationLiveWorkerConfirm','qualificationLiveRequestCap','qualificationLiveAuthorize'])assert.match(html,new RegExp(`id=\"${id}\"`),id);
  assert.match(html,/id="authObservabilityValue"/);
  assert.match(html, /id="cfIdentity"/);
  assert.match(html, /id="connectionProfile"[^>]*maxlength="58"/);
  assert.match(html, /<span class="prefix-name">falco-<\/span>/);
  assert.doesNotMatch(html, /Delete connection/);
  const status = await (await fetch(env.url + '/api/connections/status')).json();
  assert.equal(status.wranglerReady,true);
  assert.equal(status.installedVersion,'4.166.0');
  const appJs=await(await fetch(env.url+'/app.js')).text();
  assert.match(appJs,/if\(switchMode\('manage'\)\)\{[\s\S]{0,180}loadManagedProject\(created.folder/);
  const navigationModule=await fetch(env.url+'/copilot-navigation.js');
  assert.equal(navigationModule.status,200);
  assert.match(await navigationModule.text(),/createCopilotUiNavigator/);
  assert.match(html,/data-falco-anchor=\"live-test-operations\"/);
  assert.match(appJs,/project\.folder===folder&&project\.name===job\.name/);
  const stateModule = await (await fetch(env.url + '/connection-state.js')).text();
  assert.match(stateModule,/summarizeConnections/);
});

test('Create stores a bounded initial frontend welcome message',()=>{
  const c=configFromForm({...baseline,welcomeMessage:'Welcome to our service.'});
  assert.equal(c.welcomeMessage,'Welcome to our service.');
  assert.equal(configFromForm({...baseline,welcomeMessage:undefined}).welcomeMessage,'Hello! How can I help you?');
  assert.throws(()=>configFromForm({...baseline,welcomeMessage:'x'.repeat(501)}),/welcome message/i);
});

test('Falco creation always canonicalizes one mandatory falco- prefix', () => {
  const suffix = configFromForm({ ...baseline, name: 'example-workspace' });
  const full = configFromForm({ ...baseline, name: 'falco-example-workspace' });
  const repeated = configFromForm({ ...baseline, name: 'falco-falco-example-workspace' });
  assert.equal(suffix.name, 'falco-example-workspace');
  assert.equal(full.name, 'falco-example-workspace');
  assert.equal(repeated.name, 'falco-example-workspace');
});

test('Create form persists an optional independent fallback provider/model without storing its key',()=>{
  const c=configFromForm({...baseline,name:'fallback-demo',fallbackEnabled:true,fallbackProvider:'openai',fallbackModel:'gpt-fallback',fallbackOnRateLimit:true});
  assert.equal(c.fallbackEnabled,true);assert.equal(c.fallbackProvider,'openai');assert.equal(c.fallbackModel,'gpt-fallback');
  assert.equal(c.fallbackOnRateLimit,true);assert.equal(JSON.stringify(c).includes('API_KEY'),false);
  assert.throws(()=>configFromForm({...baseline,fallbackEnabled:true,fallbackProvider:'mock',fallbackModel:'mock-v1'}),/fallback/i);
});

test('Studio exposes separate fallback provider controls in Create and Manage',async t=>{
  const env=await withServer(t);const html=await(await fetch(env.url)).text();
  for(const id of ['createFallbackEnabled','createFallbackProvider','createFallbackModel','createFallbackKey','createFallbackOnRateLimit','createFallbackPrecheck',
    'manageFallbackEnabled','managedFallbackProviderEdit','managedFallbackModelEdit','managedFallbackKeyEdit','manageFallbackOnRateLimit','manageFallbackPrecheck','rotateFallbackKey'])
    assert.match(html,new RegExp(`id="${id}"`),id);
  assert.match(html,/FALLBACK_API_KEY/);
  assert.match(html,/same-provider fallback may share/i);
});

test('Live AI UI uses actual fallback HTTP attempts rather than synthetic forced failures in its request-cap minimum',async()=>{
  const source=await fs.readFile(new URL('../../ui/app.js',import.meta.url),'utf8');
  assert.match(source,/function fallbackQualificationRequestCount\(project\)/);
  assert.match(source,/return tiers\+\(rateLimitProbe\?1:0\)/);
  assert.match(source,/function renderLiveQualificationMonitor\(run\)/);
  assert.match(source,/provider_attempt_started/);
  assert.match(source,/provider_transport_failed/);
  assert.match(source,/provider_response_retry_scheduled/);
  assert.match(source,/Invalid model response retry scheduled/);
  assert.match(source,/provider_cooldown_skipped/);
  assert.equal((source.match(/fallbackQualificationRequestCount\(/g)||[]).length,5,
    'the qualification summary and authorization dialog must share the same fallback request-cap calculation');
});

test('Live AI scenario detail and event timeline display value-free exact-parameter mismatch fields',async()=>{
  const source=await fs.readFile(new URL('../../ui/app.js',import.meta.url),'utf8');
  assert.match(source,/const parameterMatchLines=match=>/);
  assert.match(source,/missing fields: \$\{alternative\.missingFields\.join\(', '\)\}/);
  assert.match(source,/unexpected fields: \$\{alternative\.unexpectedFields\.join\(', '\)\}/);
  assert.match(source,/value mismatch: \$\{alternative\.mismatchedFields\.join\(', '\)\}/);
  assert.match(source,/type mismatch: \$\{alternative\.typeMismatches\.join\(', '\)\}/);
  assert.match(source,/lines\.push\(\.\.\.parameterMatchLines\(trace\.parameterMatch\)\)/);
  assert.match(source,/details\.push\(\.\.\.parameterMatchLines\(trace\.parameterMatch\)\)/);
});

test('Live AI resume remains enabled when a valid checkpoint exists but no DPAPI credential profile was saved',async()=>{
  const source=await fs.readFile(new URL('../../ui/app.js',import.meta.url),'utf8');
  assert.match(source,/\$\('qualificationLiveResume'\)\.checked=preferResume&&resume\.available/);
  assert.doesNotMatch(source,/qualificationLiveResume'\)\.disabled=preferResume&&resume\.available&&!savedProfile\.available/);
  assert.match(source,/the verified checkpoint can still be resumed/);
  assert.match(source,/Provider credentials were not saved; re-enter the same credentials to resume/);
  assert.match(source,/A normally completed run has no pending scenarios/);
});

test('Studio Live AI dialog exposes a paced, resumable scheduler with pause/resume/cancel controls',async t=>{
  const env=await withServer(t);const html=await(await fetch(env.url)).text();
  for(const id of ['qualificationLiveScenarioDelay','qualificationLiveTurnDelay','qualificationLiveFallbackDelay','qualificationLiveAdaptiveQuota','qualificationLiveRetries','qualificationLiveResume',
    'qualificationLiveResumeWrap','qualificationLiveResumeHelp','qualificationLiveRecovery','qualificationLiveRecoveryText','qualificationLiveResumeCheckpoint','qualificationLivePause','qualificationLiveResumeRun','qualificationLiveCancelRun','qualificationRunProgress','qualificationLiveMonitor','qualificationLivePhaseBadge','qualificationLiveScenarioList','qualificationLiveProviderTimeline','qualificationLiveEventOutput','qualificationLiveDownloadEvents'])
    assert.match(html,new RegExp(`id="${id}"`),id);
  assert.match(html,/Cooldown between scenarios/);
  assert.match(html,/stop on daily, monthly or exhausted quota/i);
  assert.match(html,/Resume saved completed PASS\/FAIL\/INCONCLUSIVE outcomes and the pending retry attempt/);
  assert.match(html,/Resume from checkpoint/);
  assert.match(html,/What Falco is doing/);
  assert.match(html,/Structured diagnostic events/);
  assert.match(html,/Provider activity/);
  assert.match(html,/Sanitized local runtime and scheduler events/);
});

test('Create form never inherits CLOUDFLARE_ACCOUNT_ID and deployment requires an explicit account selection', () => {
  const prior = process.env.CLOUDFLARE_ACCOUNT_ID;
  const environmentAccount = 'b'.repeat(32), selectedAccount = 'a'.repeat(32);
  process.env.CLOUDFLARE_ACCOUNT_ID = environmentAccount;
  try {
    const localOnly = configFromForm({ ...baseline });
    assert.equal(localOnly.accountId, '', 'a local generation must not inherit the launcher account');
    assert.throws(() => configFromForm({ ...baseline }, { deployRequested: true }), /choose the exact Cloudflare account/);
    const pinned = configFromForm({ ...baseline, accountId: selectedAccount }, { deployRequested: true });
    assert.equal(pinned.accountId, selectedAccount, 'the selected account must override the environment default');
  } finally {
    if (prior === undefined) delete process.env.CLOUDFLARE_ACCOUNT_ID;
    else process.env.CLOUDFLARE_ACCOUNT_ID = prior;
  }
});

test('form validation: accepts plain business instructions; rejects path traversal and oversized FAQ', () => {
  const good = configFromForm({ ...baseline, outputFolder: 'falco-unique', faq: 'x'.repeat(1500) });
  assert.ok(good.output.endsWith(path.join('.generated', 'falco-unique')));
  assert.equal(good.instructions, baseline.instructions);
  assert.throws(() => configFromForm({ ...baseline, outputFolder: '../../secret' }), /Output folder/);
  assert.doesNotThrow(() => configFromForm({ ...baseline, faq: 'x'.repeat(254000), instructions:'i'.repeat(2000) }));
  assert.throws(() => configFromForm({ ...baseline, faq: 'x'.repeat(254001), instructions:'i'.repeat(2000) }), /Shared Embedded/);
});

test('replacement requires typed exact worker name', () => {
  assert.throws(() => configFromForm({ ...baseline, force: true, confirmName: 'wrong' }), /type its exact name/);
  assert.equal(configFromForm({ ...baseline, force: true, confirmName: baseline.name }).force, true);
});

test('Create exposes one account-first deployment target selector and no conflicting manual account field', async t => {
  const env = await withServer(t);
  const html = await (await fetch(env.url)).text();
  assert.match(html, /id="createDeploymentTarget"[^>]*required/);
  assert.match(html, /id="refreshCreateAccounts"/);
  assert.match(html, /Create this Worker in Cloudflare account/);
  assert.doesNotMatch(html, /id="createAuthProfile"/);
  assert.doesNotMatch(html, /id="createAccountSelect"/);
  assert.doesNotMatch(html, /id="accountId"/);
  assert.match(html, /id="summaryAccount"/);
});

test('create form offers Falco or Fox and shows the matching prefix before a suffix-only input', async t => {
  const env = await withServer(t);
  const html = await (await fetch(env.url)).text();
  assert.match(html, /<span class=\"prefix-name\" id=\"createNamePrefix\">falco-<\/span>/);
  assert.match(html, /id=\"name\"[^>]*placeholder=\"example-workspace\"[^>]*maxlength=\"57\"/);
  assert.match(html, /name="family" value="falco" checked/);
  assert.match(html, /name="family" value="fox" \/>/);
  assert.equal((html.match(/name="family"/g) || []).length, 2, 'the choice exists only in Create');
});

test('Falco and Fox names keep one prefix, and a name without one is a Falco', () => {
  for (const [typed, expected] of [['bakery','falco-bakery'],['falco-bakery','falco-bakery'],['fox-bakery','fox-bakery'],
    ['FOX-bakery','fox-bakery'],['fox-falco-bakery','fox-bakery'],['falco-falco-bakery','falco-bakery'],['foxy','falco-foxy']]) {
    assert.equal(canonicalWorkerName(typed), expected, typed);
    assert.equal(configFromForm({ name:typed, business:'Family test', provider:'gemini', model:'gemini-2.5-flash' }).name, expected);
  }
  assert.equal(canonicalWorkerName('copy', 'fox'), 'fox-copy');
  assert.equal(isStudioWorkerName('other-worker'), false);
});

test('a Fox generates and opens like a Falco, and an unrecognized Fox cannot be deleted', async t => {
  const accountId = 'a'.repeat(32), deleted = [];
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'samy-fox-'));
  const app = createUiServer({ root, port:0, runner:{ cloudWorkers:async () => ({ accountId, workers:[{ name:'fox-bakery' }, { name:'fox-someone-else' }] }),
    removeCloudflareWorker:async input => { deleted.push(input.name); return { deleted:true }; }, logTokens:{ states:async () => ({}) } } });
  const url = await app.listen();
  t.after(async () => { await app.close(); await fs.rm(root, { recursive:true, force:true }); });
  const config = configFromForm({ name:'fox-bakery', business:'Bakery', provider:'gemini', model:'gemini-2.5-flash', accountId }, { root });
  await generate(config);
  const { token } = await (await fetch(url + '/api/bootstrap')).json();
  const { projects } = await (await fetch(url + '/api/projects', { headers:{ 'X-Falco-Local-Token':token } })).json();
  assert.deepEqual(projects.map(project => project.name), ['fox-bakery']);
  const remove = name => fetch(url + '/api/cloudflare/workers/delete', { method:'POST', headers:{ 'Content-Type':'application/json', 'X-Falco-Local-Token':token, Origin:url },
    body:JSON.stringify({ accountId, name, confirmation:name, acknowledge:'DELETE' }) });
  assert.equal((await remove('fox-someone-else')).status, 409);
  assert.equal((await remove('fox-bakery')).status, 200);
  assert.deepEqual(deleted, ['fox-bakery']);
});

test('generic starter example loads neutral knowledge and GET/POST/PATCH/archive API actions', async t => {
  const env = await withServer(t);
  const response = await fetch(env.url + '/api/example/workspace');
  assert.equal(response.status, 200);
  const example = await response.json();
  assert.equal(example.name, 'falco-example-workspace');
  assert.equal(example.business, 'Example Workspace');
  assert.deepEqual(example.actions.map(action => action.id), [
    'api.records.get','api.tickets.create','api.tickets.update','api.records.archive'
  ]);
  assert.equal(example.actions[0].requiresConfirmation, false);
  assert.ok(example.actions.slice(1).every(action => action.requiresConfirmation === true));
  const html = await (await fetch(env.url)).text();
  assert.match(html, /Load generic example/);
  assert.match(html, /Use API actions example/);
  assert.doesNotMatch(html, /Gallinas|Valientes|Make a reservation|restaurant/i);
});


test('create and edit import .txt/.md into knowledge editors and .json/.txt/.md into action editors', async t => {
  const env = await withServer(t);
  const html = await (await fetch(env.url)).text();
  for (const id of ['instructionsFile','faqFile','manageInstructionsFile','manageFaqFile']) {
    assert.match(html, new RegExp(`id=\"${id}\"[^>]*accept=\"\.md,\.txt`));
    assert.doesNotMatch(html.match(new RegExp(`<input[^>]*id=\"${id}\"[^>]*>`))?.[0] ?? '', /\.json/);
  }
  for (const id of ['actionsFile','manageActionsFile']) {
    assert.match(html, new RegExp(`id=\"${id}\"[^>]*accept=\"\.json,\.md,\.txt,application\/json`));
  }
  assert.match(html, /id=\"historyEnabled\"/);
  assert.match(html, /id=\"manageHistoryEnabled\"/);
  assert.match(html, /3 prior content versions for 7 days/);
  const app = await fs.readFile(new URL('../../ui/app.js', import.meta.url), 'utf8');
  assert.match(app, /new TextDecoder\('utf-8', \{ fatal: true \}\)/);
  assert.ok(app.includes("key === 'actions' ? /\\.(?:json|md|txt)$/i : /\\.(?:md|txt)$/i"));
  assert.match(app, /api\('\/api\/actions\/validate'/);
  assert.match(app, /setManagedHistoryEnabled/);
  assert.equal(configFromForm({ ...baseline }).historyEnabled, undefined, 'new projects keep local history off by default');
  assert.equal(configFromForm({ ...baseline, historyEnabled: true }).historyEnabled, true);
});

test('Create UI replaces Mock with Anthropic and uses a live model dropdown', async t => {
  const env = await withServer(t);
  const html = await (await fetch(env.url)).text();
  assert.match(html, /data-provider="anthropic"/);
  assert.match(html, /value="anthropic" checked/);
  assert.match(html, /id="model" name="model" class="styled-select"/);
  assert.match(html, /id="loadModels"/);
  assert.match(html, /Fetch models/);
  assert.doesNotMatch(html, /data-provider="mock"/);
  assert.match(html, /id="managedModelEdit" class="styled-select"/);
  assert.match(html, /id="labModel" class="styled-select"/);
});

test('provider model catalog endpoint is local-token protected and proxies the selected provider securely', async t => {
  const env = await withServer(t);
  const originalFetch = globalThis.fetch;
  let upstream;
  globalThis.fetch = async (url, options) => {
    upstream = { url:String(url), headers:options.headers };
    return Response.json({ data:[{id:'gpt-5.4-mini'},{id:'text-embedding-3-large'}] });
  };
  const request = (headers = {}) => new Promise((resolve,reject) => {
    const target = new URL('/api/provider-models',env.url);
    const body = JSON.stringify({provider:'openai',apiKey:'provider-secret'});
    const req = http.request(target,{method:'POST',headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body),Origin:env.url,...headers}},res => {
      const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('end',()=>resolve({code:res.statusCode,body:JSON.parse(Buffer.concat(chunks).toString())}));
    });
    req.on('error',reject);req.end(body);
  });
  try {
    const rejected = await request();
    assert.equal(rejected.code,403);
    const response = await request({'X-Falco-Local-Token':env.token});
    assert.equal(response.code,200);
    assert.deepEqual(response.body.models.map(model=>model.id),['gpt-5.4-mini']);
    assert.equal(upstream.url,'https://api.openai.com/v1/models');
    assert.equal(upstream.headers.Authorization,'Bearer provider-secret');
    assert.equal(JSON.stringify(response.body).includes('provider-secret'),false);
  } finally { globalThis.fetch = originalFetch; }
});

test('dashboard side panels start collapsed, remember explicit preferences, and expose live Cloudflare Worker diagnostics', async t => {
  const env = await withServer(t);
  const html = await (await fetch(env.url)).text();
  const sidePanels = [...html.matchAll(/<details\b[^>]*class="[^"]*\bside-panel\b[^"]*"[^>]*>/g)].map(match => match[0]);
  assert.ok(sidePanels.length >= 8, 'Create and Manage keep their optional panels');
  assert.ok(sidePanels.every(tag => !/\sopen(?:\s|>|=)/.test(tag)), 'every optional side panel starts collapsed');
  assert.doesNotMatch(html, /assistantPreviewPanel|previewBusiness|previewMessage|Assistant preview/);
  for (const id of ['cloudflareWorkerPanel','cfWorkerName','cfWorkerAccount','cfDeploymentId','cfActiveVersions',
    'cfCompatibilityDate','cfCompatibilityFlags','cfRemoteState','cfBindingList','cfHealthBadge','refreshCloudflareWorker']) assert.match(html,new RegExp(`id="${id}"`));
  const app = await fs.readFile(new URL('../../ui/app.js', import.meta.url), 'utf8');
  assert.match(app,/falco\.studio\.side-panels\.v1/);
  assert.match(app,/localStorage\.setItem\(sidePanelPreferenceKey/);
  assert.match(app,/api\(`\/api\/cloudflare\/workers\/inspect\?/);
  assert.doesNotMatch(app,/\$\('previewBusiness'\)|\$\('previewMessage'\)/);
});

test('Studio exposes confirmed stale-local cleanup and dismissible alerts without a sidebar cinematic widget', async t => {
  const env = await withServer(t);
  const html = await (await fetch(env.url)).text();
  assert.match(html, /id="staleLocalProjectsDialog"/);
  assert.match(html, /id="deleteStaleLocalProjects"/);
  assert.match(html, /id="keepStaleLocalProjects"/);
  assert.match(html, /id="dismissRemoteWorkerStatus"/);
  assert.match(html, /data-dismiss-alert="formError"/);
  assert.match(html, /data-dismiss-alert="manageError"/);
  assert.match(html, /data-dismiss-alert="testLabRecovery"/);
  for (const id of ['modelHelp','managedModelStatus','labModelStatus']) assert.match(html, new RegExp(`data-dismiss-model-status=\"${id}\"`));
  assert.doesNotMatch(html, /sidebar-film|brandFilm|replayIntro/);
  assert.match(html, /id="introVideo"/, 'the startup cinematic remains available');
});

test('Studio intro starts playback and Skip Intro restores the application workspace', () => {
  const listeners = new Map();
  const makeElement = () => ({
    hidden: false, inert: false, textContent: '', currentTime: 0, muted: false,
    defaultPlaybackRate: 1, playbackRate: 1, dataset: { src: '/assets/samy-intro.mp4' },
    attributes: new Map(), classList: {
      values: new Set(), add(value) { this.values.add(value); }, remove(value) { this.values.delete(value); },
    },
    addEventListener(type, handler) { const list = listeners.get(this) ?? new Map(); const handlers = list.get(type) ?? []; handlers.push(handler); list.set(type, handlers); listeners.set(this, list); },
    dispatch(type, event = {}) { for (const handler of listeners.get(this)?.get(type) ?? []) handler({ target: this, ...event }); },
    setAttribute(name, value) { this.attributes.set(name, value); },
    removeAttribute(name) { this.attributes.delete(name); },
    hasAttribute(name) { return this.attributes.has(name); },
    focus() { this.focused = true; },
    pause() { this.paused = true; },
    play() { this.played = true; return Promise.resolve(); },
  });
  const overlay = makeElement(), app = makeElement(), video = makeElement(), status = makeElement(), skip = makeElement(), workspace = makeElement();
  const body = { classList: { values: new Set(), add(value) { this.values.add(value); }, remove(value) { this.values.delete(value); } } };
  const elements = { studioIntro: overlay, studioApp: app, introVideo: video, introStatus: status, skipIntro: skip };
  const document = { body, getElementById: id => elements[id], querySelector: () => workspace };
  const intro = createStudioIntro({ document, reducedMotion: false });

  intro.start();
  assert.equal(video.played, true, 'the cinematic starts when Studio starts');
  assert.equal(app.inert, true, 'the workspace is inert while the intro is active');
  assert.equal(overlay.hidden, false);
  skip.dispatch('click');
  assert.equal(video.paused, true, 'Skip Intro stops the video');
  overlay.dispatch('transitionend', { propertyName: 'opacity' });
  assert.equal(overlay.hidden, true, 'Skip Intro closes the overlay');
  assert.equal(app.inert, false, 'Skip Intro restores the workspace');
  assert.equal(app.attributes.has('aria-hidden'), false);
  assert.equal(body.classList.values.has('intro-active'), false);
});

test('Studio serves every transitive browser module imported by the app entrypoint', async t => {
  const env = await withServer(t);
  const pending = ['/app.js'];
  const visited = new Set();
  const importPatterns = [
    /\bimport\s+(?:[^'";]*?\s+from\s*)?['"]([^'"]+)['"]/g,
    /\bexport\s+[^'";]*?\s+from\s*['"]([^'"]+)['"]/g,
  ];

  while (pending.length) {
    const route = pending.shift();
    if (visited.has(route)) continue;
    visited.add(route);
    const response = await fetch(env.url + route);
    assert.equal(response.status, 200, `browser module ${route} must resolve`);
    assert.match(response.headers.get('content-type') || '', /javascript/,
      `${route} must be served as JavaScript`);
    const source = await response.text();
    for (const pattern of importPatterns) {
      pattern.lastIndex = 0;
      for (const match of source.matchAll(pattern)) {
        const specifier = match[1];
        if (specifier.startsWith('.') || specifier.startsWith('/')) {
          pending.push(new URL(specifier, env.url + route).pathname);
        }
      }
    }
  }
  assert.ok(visited.has('/intro.js'), 'the intro controller must be part of the loaded application');
  assert.ok(visited.has('/context-retrieval.mjs'), 'the Examples dependency must be served to the browser');
});

test('Studio serves the Samy, Falco and Fox identity assets and favicon with the correct media types', async t => {
  const env = await withServer(t);
  const html = await (await fetch(env.url)).text();
  assert.match(html, /rel="icon" href="\/favicon.ico"/);
  assert.match(html, /rel="apple-touch-icon"/);
  assert.doesNotMatch(html, /M6 12 40 5/);
  for (const [route, file, type] of [
    ['/favicon.ico', 'favicon.ico', 'image/x-icon'],
    ['/assets/falco-emblem.svg', 'falco-emblem.svg', 'image/svg+xml'],
    ['/assets/falco-app-icon.svg', 'falco-app-icon.svg', 'image/svg+xml'],
    ['/assets/fox-emblem.svg', 'fox-emblem.svg', 'image/svg+xml'],
    ['/assets/fox-app-icon.svg', 'fox-app-icon.svg', 'image/svg+xml'],
    ['/assets/samy-emblem.svg', 'samy-emblem.svg', 'image/svg+xml'],
    ['/assets/samy-app-icon.svg', 'samy-app-icon.svg', 'image/svg+xml'],
    ['/assets/samy-logo.svg', 'samy-logo.svg', 'image/svg+xml'],
    ['/assets/apple-touch-icon.png', 'apple-touch-icon.png', 'image/png'],
    ['/assets/favicon-32.png', 'favicon-32.png', 'image/png']
  ]) {
    const response = await fetch(env.url + route);
    assert.equal(response.status, 200, route);
    assert.equal(response.headers.get('content-type'), type);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), await fs.readFile(new URL('../../ui/assets/' + file, import.meta.url)));
  }
  assert.equal((await fetch(env.url + '/assets/not-public.svg')).status, 404);
});

test('existing Worker chat works without a deployment job or local source and uses the selected account', async t => {
  const accountId = 'a'.repeat(32);
  let called;
  const env = await withServer(t, { runner: {
    cloudWorkers: async input => { assert.equal(input.accountId, accountId); return { accountId, workers: [{ name: baseline.name }] }; },
    workerEndpoint: async input => { assert.deepEqual(input, { accountId, name: baseline.name }); return 'https://falco-ui-test.demo.workers.dev/chat'; },
    chatFetch: async (endpoint, options) => { called = { endpoint, options }; return Response.json({ reply: 'Hello from the existing Falco', action: { id: 'workspace.open_view', params: { view:'overview' } } }); },
    deploy: async () => { throw new Error('Chat must not deploy'); }
  } });
  const result = await env.post('/api/cloudflare/workers/chat', { accountId, name: baseline.name, message: 'Hola' });
  assert.equal(result.code, 200);
  assert.equal(result.body.reply, 'Hello from the existing Falco');
  assert.equal(result.body.action.id, 'workspace.open_view');
  assert.equal(called.endpoint, 'https://falco-ui-test.demo.workers.dev/chat');
  assert.deepEqual(JSON.parse(called.options.body), { message: 'Hola', history: [], actionProtocol:2 });
  assert.equal(called.options.headers.Authorization, undefined, 'Cloudflare management credentials are not sent to chat');
  assert.equal(env.app.jobs.size, 0);
  assert.deepEqual(await fs.readdir(env.tmp), []);
});

test('Studio serves the cinematic film with HEAD and byte ranges for native video playback', async t => {
  const env = await withServer(t);
  const video = await fs.readFile(new URL('../../assets/brand/samy/samy-intro.mp4', import.meta.url));
  const route = env.url + '/assets/samy-intro.mp4';
  const head = await fetch(route, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-type'), 'video/mp4');
  assert.equal(head.headers.get('content-length'), String(video.length));
  assert.equal(head.headers.get('accept-ranges'), 'bytes');
  assert.equal((await head.arrayBuffer()).byteLength, 0);
  for (const [range, expected, position] of [
    ['bytes=0-63', video.subarray(0, 64), `0-63`],
    ['bytes=-64', video.subarray(-64), `${video.length - 64}-${video.length - 1}`],
    [`bytes=${video.length - 64}-`, video.subarray(-64), `${video.length - 64}-${video.length - 1}`]
  ]) {
    const response = await fetch(route, { headers: { Range: range } });
    assert.equal(response.status, 206);
    assert.equal(response.headers.get('content-range'), `bytes ${position}/${video.length}`);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), expected);
  }
  for (const range of [`bytes=${video.length}-`, 'bytes=20-10', 'bytes=-0', 'bytes=0-1,4-5', 'invalid']) {
    const response = await fetch(route, { headers: { Range: range } });
    assert.equal(response.status, 416);
    assert.equal(response.headers.get('content-range'), `bytes */${video.length}`);
    assert.equal((await response.arrayBuffer()).byteLength, 0);
  }
  assert.deepEqual(Buffer.from(await (await fetch(route)).arrayBuffer()), video);
});

test('existing Worker chat rejects invalid targets and messages and preserves Worker diagnostics', async t => {
  const accountId = 'a'.repeat(32);
  let requests = 0;
  const env = await withServer(t, { runner: {
    cloudWorkers: async () => ({ accountId, workers: [{ name: baseline.name }] }),
    workerEndpoint: async () => 'https://falco-ui-test.demo.workers.dev/chat',
    chatFetch: async () => { requests++; return Response.json({ error: 'provider_rate_limited', message: 'Provider quota reached.', providerStatus: 429 }, { status: 503 }); }
  } });
  const payload = { accountId, name: baseline.name, message: 'Hola' };
  for (const invalid of [{ accountId: 'bad' }, { name: '../../other' }, { message: '' }, { message: 'a'.repeat(2001) }]) {
    assert.equal((await env.post('/api/cloudflare/workers/chat', { ...payload, ...invalid })).code, 400);
  }
  assert.equal((await env.post('/api/cloudflare/workers/chat', { ...payload, name: 'falco-missing' })).code, 404);
  assert.equal((await env.post('/api/cloudflare/workers/chat', { ...payload, accountId: 'b'.repeat(32) })).code, 404);
  assert.equal((await env.post('/api/cloudflare/workers/chat', payload, { 'X-Falco-Local-Token': 'bad' })).code, 403);
  assert.equal(requests, 0);
  const failed = await env.post('/api/cloudflare/workers/chat', payload);
  assert.equal(failed.code, 503);
  assert.equal(failed.body.code, 'provider_rate_limited');
  assert.match(failed.body.error, /Provider quota reached/);
  assert.equal(requests, 1);
});

test('studio serves the frontend and blocks cross-origin mutation or requests missing token', async t => {
  const env = await withServer(t);
  const html = await (await fetch(env.url)).text();
  assert.match(html, /<title>Samy Studio<\/title>/);
  assert.match(html, /Generate & deploy/);
  assert.match(html, /Authentication &amp; permissions/);
  assert.match(html, /copyAuthSecureCommand/);
  assert.match(html, /createActionCheck/);
  assert.match(html, /manageActionCheck/);
  const noToken = await fetch(`${env.url}/api/preview`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: env.url }, body: '{}' });
  assert.equal(noToken.status, 403);
  const evilOrigin = await env.post('/api/preview', baseline, { Origin: 'https://evil.example' });
  assert.equal(evilOrigin.code, 403);
  const badHostCode = await new Promise((resolve, reject) => {
    http.get(env.url + '/api/bootstrap', { headers: { Host: 'somewhere.example:1234' } }, response => {
      response.resume(); resolve(response.statusCode);
    }).on('error', reject);
  });
  assert.equal(badHostCode, 403);
});

test('preview leaves disk unchanged and generation writes complete project', async t => {
  const env = await withServer(t);
  const before = await env.post('/api/preview', baseline);
  assert.equal(before.code, 200);
  assert.equal(before.body.localExists, false);
  assert.ok(before.body.files.includes('package-lock.json'));
  assert.ok(before.body.files.includes('.falco-runtime.json'));
  await assert.rejects(fs.stat(path.join(env.tmp, '.generated')));
  const started = await env.post('/api/jobs', { ...baseline, mode: 'generate' });
  assert.equal(started.code, 202);
  const job = await waitForJob(env, started.body.job.id);
  assert.equal(job.status, 'generated');
  const marker = JSON.parse(await fs.readFile(path.join(env.tmp, '.generated', baseline.name, '.falco-generated.json'), 'utf8'));
  assert.equal(marker.historyEnabled, false, 'new projects keep local history off by default');
  assert.equal(job.url, null);
  const context = await fs.readFile(path.join(env.tmp, '.generated', baseline.name, 'src/business-context.mjs'), 'utf8');
  assert.match(context, /Opening hours: 9 to 5/);
  const after = await env.post('/api/preview', baseline);
  assert.equal(after.body.localExists, true);
  assert.equal(after.body.forceRequired, true);
});

test('default mode never overwrites existing generated project', async t => {
  const env = await withServer(t);
  let started = await env.post('/api/jobs', { ...baseline, mode: 'generate' });
  assert.equal((await waitForJob(env, started.body.job.id)).status, 'generated');
  started = await env.post('/api/jobs', { ...baseline, mode: 'generate' });
  const second = await waitForJob(env, started.body.job.id);
  assert.equal(second.status, 'failed');
  assert.match(second.error, /Project directory exists/);
  started = await env.post('/api/jobs', { ...baseline, force: true, confirmName: baseline.name, mode: 'generate' });
  assert.equal((await waitForJob(env, started.body.job.id)).status, 'generated');
});

test('Copilot lifecycle telemetry is locally authenticated and persists only allowlisted metadata',async t=>{
  const env=await withServer(t);
  const event={stage:'confirmation_displayed',at:new Date().toISOString(),actionId:'studio.project.run_current',requestId:randomUUID(),
    workerName:'falco-telemetry-test',mode:'deploy',accountIdMasked:'abcdef…1234',apiKey:'do-not-store-this-secret'};
  const saved=await env.post('/api/copilot/telemetry',event);
  assert.equal(saved.code,202);
  assert.equal(saved.body.accepted,true);
  const persisted=await fs.readFile(path.join(env.tmp,'.falco-operations','copilot-lifecycle.json'),'utf8');
  assert.match(persisted,/confirmation_displayed/);
  assert.match(persisted,/abcdef…1234/);
  assert.doesNotMatch(persisted,/do-not-store-this-secret|apiKey/);
});

test('existing local project deploy uses its persisted account, correlates the action ID and deduplicates repeats',async t=>{
  const accountId='a'.repeat(32),actionRequestId=randomUUID(),key='local-deploy-test-key-do-not-persist';
  let deployCalls=0,receivedConfig,receivedOptions,remoteChecks=0;
  const runner={
    session:async c=>({accountId:c.accountId,authProfile:c.authProfile||''}),
    cloudflareGet:async(session,endpoint)=>{remoteChecks++;assert.equal(session.accountId,accountId);assert.equal(endpoint,'/workers/scripts/falco-local-deploy');return {found:false};},
    deploy:async(c,options)=>{deployCalls++;receivedConfig=c;receivedOptions=options;options.logger('Synthetic deployment accepted.');return {status:'deployed',url:'https://falco-local-deploy.gtl-ai.workers.dev',secret:'configured',accountId};},
    smoke:async()=>({health:true,cors:true,chat:true,verification:{health:true,cors:true,chat:true,action:null,healthStatus:'pass',corsStatus:'pass',chatStatus:'pass'}})
  };
  const env=await withServer(t,{runner});
  const generated=await env.post('/api/jobs',{...baseline,name:'falco-local-deploy',provider:'gemini',model:'gemini-2.5-flash',accountId,historyEnabled:true,mode:'generate'});
  assert.equal(generated.code,202);
  assert.equal((await waitForJob(env,generated.body.job.id)).status,'generated');
  const listing=await(await fetch(`${env.url}/api/projects`)).json();
  const project=listing.projects.find(item=>item.name==='falco-local-deploy');
  assert.ok(project);
  assert.equal(project.accountId,accountId);
  const payload={mode:'deploy',folder:project.folder,revision:project.revision,apiKey:key};
  const headers={'X-Falco-Copilot-Action-Request-Id':actionRequestId};
  const started=await env.post('/api/jobs',payload,headers);
  assert.equal(started.code,202);
  assert.equal(started.body.job.copilotActionRequestId,actionRequestId);
  assert.ok(!JSON.stringify(started.body).includes(key));
  const job=await waitForJob(env,started.body.job.id);
  assert.equal(job.status,'deployed');
  assert.equal(job.operation,'deploy');
  assert.equal(job.accountId,accountId);
  assert.equal(job.copilotActionRequestId,actionRequestId);
  assert.equal(receivedConfig.accountId,accountId);
  assert.equal(receivedConfig.force,false,'first deploy must never replace an existing remote Worker');
  assert.equal(receivedOptions.apiKey,key);
  assert.equal(receivedOptions.requireExisting,false);
  assert.equal(receivedOptions.preserveSecret,false);
  assert.equal(deployCalls,1);
  assert.equal(remoteChecks,1);
  assert.ok(!JSON.stringify(job).includes(key));
  const duplicate=await env.post('/api/jobs',payload,headers);
  assert.equal(duplicate.code,202);
  assert.equal(duplicate.body.reused,true);
  assert.equal(duplicate.body.job.id,started.body.job.id);
  assert.equal(deployCalls,1,'the same actionRequestId must not execute a second deployment');
  const mismatched=await env.post('/api/jobs',{...payload,revision:'d'.repeat(64)},headers);
  assert.equal(mismatched.code,409,'a request ID cannot be reused for a different payload');
  const history=await(await fetch(`${env.url}/api/operations?name=falco-local-deploy`)).json();
  assert.ok(history.operations.some(item=>item.copilotActionRequestId===actionRequestId));
  // Simulate a Studio restart: the process-local cache is gone, but the local
  // idempotency journal and operation history must still block a second deploy.
  const restarted=createUiServer({root:env.tmp,port:0,runner});
  const restartedUrl=await restarted.listen();
  t.after(async()=>restarted.close());
  const bootstrap=await(await fetch(`${restartedUrl}/api/bootstrap`)).json();
  const replay=await fetch(`${restartedUrl}/api/jobs`,{method:'POST',headers:{'Content-Type':'application/json','X-Falco-Local-Token':bootstrap.token,Origin:restartedUrl,...headers},body:JSON.stringify(payload)});
  const replayBody=await replay.json();
  assert.equal(replay.status,202);
  assert.equal(replayBody.reused,true);
  assert.equal(replayBody.job.id,started.body.job.id);
  assert.equal(deployCalls,1,'a restart must not make the same actionRequestId deploy twice');
});

test('first deploy of an existing local project refuses to overwrite an already-present remote Worker',async t=>{
  const accountId='b'.repeat(32);let deployCalls=0,remoteChecks=0;
  const env=await withServer(t,{runner:{
    session:async c=>({accountId:c.accountId}),
    cloudflareGet:async()=>{remoteChecks++;return {found:true};},
    deploy:async()=>{deployCalls++;throw new Error('Deployment must be blocked before Wrangler is invoked.');}
  }});
  const generated=await env.post('/api/jobs',{...baseline,name:'falco-existing-remote',provider:'gemini',model:'gemini-2.5-flash',accountId,mode:'generate'});
  assert.equal((await waitForJob(env,generated.body.job.id)).status,'generated');
  const listing=await(await fetch(`${env.url}/api/projects`)).json();
  const project=listing.projects.find(item=>item.name==='falco-existing-remote');
  const started=await env.post('/api/jobs',{mode:'deploy',folder:project.folder,revision:project.revision,apiKey:'test-key'});
  const result=await waitForJob(env,started.body.job.id);
  assert.equal(result.status,'failed');
  assert.match(result.error,/already exists.*Use Manage.*Update/i);
  assert.equal(remoteChecks,1);
  assert.equal(deployCalls,0);
});

test('UI deploy supplies key to Wrangler adapter without including it in job or generated files', async t => {
  let capturedKey = '',capturedFallbackKey='',fallbackCheck;
  const accountId = 'a'.repeat(32);
  const env = await withServer(t, { runner: {
    session: async c => ({ accountId: c.accountId, authProfile: c.authProfile || '' }),
    testProvider:async args=>{fallbackCheck=args;return {ok:true};},
    deploy: async (c, options) => { capturedKey = options.apiKey;capturedFallbackKey=options.fallbackApiKey; options.logger('Authentication: OK'); assert.equal(c.accountId, accountId); return { status: 'deployed', url: 'https://falco-ui-ai.gtl-ai.workers.dev', secret: 'configured' }; },
    smoke: async () => ({ health: { status: 'ok' }, chat: null }),
  } });
  const key = 'secret-UNIT-TEST-ONLY-do-not-persist';
  const fallbackKey='fallback-UNIT-TEST-ONLY-do-not-persist';
  const request = { ...baseline, name:'falco-ui-ai',provider:'openai',model:'gpt-5.4-mini',accountId,apiKey:key,mode:'deploy',
    fallbackEnabled:true,fallbackProvider:'anthropic',fallbackModel:'claude-sonnet-5-5',fallbackApiKey:fallbackKey,fallbackPrecheck:true };
  const started = await env.post('/api/jobs', request);
  assert.equal(started.code, 202);
  assert.ok(!JSON.stringify(started.body).includes(key));
  const job = await waitForJob(env, started.body.job.id);
  assert.equal(job.status, 'deployed');
  assert.equal(job.verification.health, true);
  assert.equal(capturedKey, key);
  assert.equal(capturedFallbackKey,fallbackKey);assert.equal(fallbackCheck.provider,'anthropic');assert.equal(fallbackCheck.model,'claude-sonnet-5-5');
  assert.ok(!JSON.stringify(job).includes(key));
  assert.ok(!JSON.stringify(job).includes(fallbackKey));
  const generated = await fs.readFile(path.join(env.tmp, '.generated', request.name, 'wrangler.json'), 'utf8');
  assert.ok(!generated.includes(key));assert.ok(!generated.includes(fallbackKey));
});

test('Create deployment endpoint rejects a missing account even when the launcher exports a default account', async t => {
  const prior = process.env.CLOUDFLARE_ACCOUNT_ID;
  process.env.CLOUDFLARE_ACCOUNT_ID = 'b'.repeat(32);
  try {
    const env = await withServer(t);
    const response = await env.post('/api/jobs', { ...baseline, apiKey:'test-provider-key', mode:'deploy' });
    assert.equal(response.code, 400);
    assert.match(response.body.error, /choose the exact Cloudflare account/i);
  } finally {
    if (prior === undefined) delete process.env.CLOUDFLARE_ACCOUNT_ID;
    else process.env.CLOUDFLARE_ACCOUNT_ID = prior;
  }
});

test('deployment is blocked before generation when Wrangler resolves a different Cloudflare account', async t => {
  const selectedAccount = 'a'.repeat(32), resolvedAccount = 'b'.repeat(32);
  let generated = false, deployed = false;
  const env = await withServer(t, { runner: {
    session: async () => ({ accountId: resolvedAccount }),
    generate: async c => { generated = true; return { config:c, files:[] }; },
    deploy: async () => { deployed = true; return { status:'deployed', url:'https://wrong-account.example.workers.dev' }; }
  } });
  const started = await env.post('/api/jobs', { ...baseline, accountId:selectedAccount, apiKey:'test-provider-key', mode:'deploy' });
  assert.equal(started.code, 202);
  const job = await waitForJob(env, started.body.job.id);
  assert.equal(job.status, 'failed');
  assert.match(job.error, /account verification mismatch/i);
  assert.equal(generated, false, 'project generation must not start when the selected account does not match');
  assert.equal(deployed, false, 'no Cloudflare deployment may occur after an account mismatch');
});

test('paid provider deployment requires key, but preview and generate-only do not', async t => {
  const env = await withServer(t);
  const d = { ...baseline, provider: 'gemini', model: 'gemini-2.5-flash', accountId: 'a'.repeat(32) };
  assert.equal((await env.post('/api/preview', d)).code, 200);
  const blocked = await env.post('/api/jobs', { ...d, mode: 'deploy' });
  assert.equal(blocked.code, 400);
  assert.match(blocked.body.error, /provider API key/);
  const generated = await env.post('/api/jobs', { ...d, mode: 'generate' });
  assert.equal((await waitForJob(env, generated.body.job.id)).status, 'generated');
});

test('deployment partial failure reports status correctly; no false success', async t => {
  const accountId = 'a'.repeat(32);
  const env = await withServer(t, { runner: {
    session: async c => ({ accountId: c.accountId, authProfile: c.authProfile || '' }),
    deploy: async () => ({ status: 'deployed_without_secret', url: 'https://falco-ui-test.gtl-ai.workers.dev', secret: 'not configured', secretError: 'Secure secret configuration is incomplete.' }),
  } });
  const started = await env.post('/api/jobs', { ...baseline, accountId, apiKey:'test-provider-key', mode: 'deploy' });
  const job = await waitForJob(env, started.body.job.id);
  assert.equal(job.status, 'partial');
  assert.equal(job.partial, true);
  assert.match(job.events.map(e => e.message).join(' '), /secret configuration is incomplete/);
});


test('confirmed deployment remains deployed when post-deployment verification fails', async t => {
  const accountId = 'a'.repeat(32);
  const verification = {
    health:true,cors:false,chat:null,action:null,
    healthStatus:'pass',corsStatus:'failed',chatStatus:'skipped',actionStatus:'not_configured'
  };
  const env = await withServer(t, { runner: {
    session: async c => ({ accountId:c.accountId, authProfile:c.authProfile || '' }),
    deploy: async () => ({ status:'deployed', url:'https://falco-ui-ai.gtl-ai.workers.dev', secret:'configured' }),
    smoke: async () => { throw Object.assign(new Error('CORS preflight failed for http://localhost:3000 (HTTP 404).'), { verification }); }
  }});
  const started = await env.post('/api/jobs', {
    ...baseline, name:'falco-ui-ai', accountId, apiKey:'test-provider-key', mode:'deploy'
  });
  assert.equal(started.code, 202);
  const job = await waitForJob(env, started.body.job.id);
  assert.equal(job.status, 'deployed', 'a verified active Cloudflare version remains a successful deployment');
  assert.equal(job.partial, false);
  assert.equal(job.readiness, 'verification incomplete');
  assert.match(job.error, /Deployment succeeded, but post-deployment verification is incomplete/);
  assert.equal(job.verification.corsStatus, 'failed');
  assert.ok(job.events.some(event => event.stage === 'warning' && /Deployment succeeded/.test(event.message)));
});

test('action verification configuration requires an existing action and an explicit test message', () => {
  const action = [{ id:'workspace.open_view', description:'Open a workspace view when requested.', parameters:{ view:{ type:'string', enum:['overview','projects','support'] } } }];
  const config = configFromForm({ ...baseline, provider:'gemini', actions:action, checkAction:true, actionMessage:'Please open the overview.' });
  assert.equal(config.checkAction, true);
  assert.equal(config.actionMessage, 'Please open the overview.');
  assert.throws(() => configFromForm({ ...baseline, provider:'gemini', checkAction:true, actionMessage:'Please open the overview.' }), /configure at least one action/);
  assert.throws(() => configFromForm({ ...baseline, provider:'gemini', actions:action, checkAction:true, actionMessage:'' }), /test message/);
  assert.throws(() => configFromForm({ ...baseline, provider:'mock', actions:action, checkAction:true, actionMessage:'Please open the overview.' }), /Mock is available only/);
});

test('action verification after deployment is opt-in and uses one request to check chat plus proposal', async t => {
  let captured;
  const action = [{ id:'workspace.open_view', description:'Open a workspace view when requested.', parameters:{ view:{ type:'string', enum:['overview','projects','support'] } } }];
  const accountId = 'a'.repeat(32);
  const env = await withServer(t, { runner: {
    session: async c => ({ accountId: c.accountId, authProfile: c.authProfile || '' }),
    deploy: async () => ({ status:'deployed', url:'https://falco-ui-ai.gtl-ai.workers.dev', secret:'preserved (not changed)' }),
    smoke: async (url, options) => {
      captured = { url, options };
      return { health:{status:'ok'}, chat:{reply:'Opening option 01'}, verification:{
        health:true,cors:true,chat:true,action:true,actionId:'workspace.open_view',
        healthStatus:'pass',corsStatus:'pass',chatStatus:'pass',actionStatus:'pass'
      }};
    }
  }});
  const request = { ...baseline, name:'falco-ui-ai', provider:'gemini', model:'gemini-2.5-flash',
    accountId, apiKey:'test-provider-key', actions:action, checkAction:true, actionMessage:'Please open the overview.', mode:'deploy' };
  const started = await env.post('/api/jobs', request);
  assert.equal(started.code, 202);
  const job = await waitForJob(env, started.body.job.id);
  assert.equal(job.status, 'deployed');
  assert.equal(job.readiness, 'ready');
  assert.equal(captured.options.chat, true);
  assert.equal(captured.options.action.id, 'workspace.open_view');
  assert.deepEqual(captured.options.action.params, { view:'overview' });
  assert.equal(captured.options.action.message, 'Please open the overview.');
});

test('Studio explains untested provider and action checks with explicit statuses', async t => {
  const accountId = 'a'.repeat(32);
  const env = await withServer(t, { runner: {
    session: async c => ({ accountId: c.accountId, authProfile: c.authProfile || '' }),
    deploy: async () => ({ status:'deployed', url:'https://falco-ui-ai.gtl-ai.workers.dev', secret:'preserved (not changed)' }),
    smoke: async () => ({ health:{status:'ok'}, chat:null, verification:{
      health:true,cors:true,chat:null,action:null,
      healthStatus:'pass',corsStatus:'pass',chatStatus:'not_authorized',actionStatus:'not_configured'
    }})
  }});
  const request = { ...baseline, name:'falco-ui-ai', provider:'gemini', model:'gemini-2.5-flash',
    accountId, apiKey:'test-provider-key', mode:'deploy' };
  const started = await env.post('/api/jobs', request);
  const job = await waitForJob(env, started.body.job.id);
  assert.equal(job.verification.chatStatus, 'not_authorized');
  assert.equal(job.verification.actionStatus, 'not_configured');
  assert.equal(job.readiness, 'verification incomplete');
});

test('Manage keeps remote-recovery and runtime/secret warnings visible after reopening a reconstructed project', async () => {
  const source = await fs.readFile(new URL('../../ui/app.js', import.meta.url), 'utf8');
  assert.match(source, /project\.recovery\?\.source === 'cloudflare'/);
  assert.match(source, /custom runtime source not fully verifiable/);
  assert.match(source, /primary API key required before update/);
});


test('Qualification credential status reveals only presence and blocks a Live AI run before spawning when keys are missing',async t=>{
  const repoRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
  let spawnCount=0;
  const env=await withServer(t,{runner:{testRoot:repoRoot,spawn:()=>{spawnCount++;throw Error('must not spawn');}}});
  const config=configFromForm({...baseline,name:'falco-live-credentials-missing',provider:'anthropic'} ,{root:env.tmp});
  await generate(config);
  const project=await readProject(env.tmp,'falco-live-credentials-missing');
  const status=await fetch(`${env.url}/api/projects/${project.folder}/qualification/credentials`);
  assert.equal(status.status,200);
  const requirements=(await status.json()).requirements;
  assert.deepEqual(requirements.primary,{binding:'ANTHROPIC_API_KEY',configured:false});
  assert.deepEqual(requirements.fallback,[]);
  assert.equal(JSON.stringify(requirements).includes('API key value'),false);
  const started=await env.post(`/api/projects/${project.folder}/qualification/runs`,{
    task:'live',revision:project.revision,confirmName:project.name,accountId:project.accountId,
    authorizeLive:true,maxChatRequests:1,credentials:{}
  });
  assert.equal(started.code,400);
  assert.match(started.body.error,/Missing required Live AI credentials: ANTHROPIC_API_KEY/);
  assert.equal(spawnCount,0,'Missing credentials must be rejected before the test subprocess is created.');
});

test('Live AI resume validates the checkpoint, accepts re-entered credentials and honors the newly authorized cumulative cap',async t=>{
  let captured=null,spawnCount=0;
  const env=await withServer(t,{runner:{spawn:(_command,args,options)=>{
    spawnCount++;captured={args:[...args],credential:options.env.ANTHROPIC_API_KEY,evaluator:options.env.FALCO_QA_EVALUATOR_CONFIG};
    const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.kill=()=>true;
    setTimeout(()=>{child.stdout.end();child.stderr.end();child.emit('close',0,null);},20);
    return child;
  }}});
  await generate(configFromForm({...baseline,name:'falco-resume-form-test',provider:'anthropic'},{root:env.tmp}));
  const project=await readProject(env.tmp,'falco-resume-form-test');
  const suite={schemaVersion:1,repeats:1,workflows:[],live:[{id:'L1',prompt:'Hello',steps:[],replyIncludes:['hello']},{id:'L2',prompt:'Hello again',steps:[],replyIncludes:['hello']}],manual:[{id:'M1',prompt:'Hello',expected:'Greeting',preconditions:'Disposable test environment',cleanup:'None',actions:[],workflows:[],risk:'read-only'}]};
  await importQualification(project,suite);
  const q=await runQualificationGate(project,'technical',async()=>({status:'PASS'}));
  const schedule={scenarioDelayMs:5000,turnDelayMs:1000,fallbackDelayMs:1000,adaptiveQuotaHandling:true,maxRetries:3,evaluator:{enabled:false}};
  const file=liveCheckpointPath(env.tmp,project.folder);
  const checkpoint={schemaVersion:2,worker:project.name,artifactHash:q.artifactHash,suiteHash:q.suiteHash,configHash:liveConfigurationFingerprint(project,schedule),providerConfigHash:liveProviderConfigurationFingerprint(project),scheduleHash:liveScheduleFingerprint(schedule),...schedule,calls:53,cases:[{id:'L1',repeat:1,status:'PASS',stepCount:0}],currentCase:'L2',phase:'interrupted',resumeEligible:true};
  await writeLiveCheckpoint(file,checkpoint);
  const route=`/api/projects/${project.folder}/qualification/runs`;
  const body={task:'live',revision:project.revision,confirmName:project.name,accountId:project.accountId,authorizeLive:true,resumeLive:true,maxProviderRequests:180,scenarioDelayMs:90000,turnDelayMs:5000,fallbackDelayMs:0,adaptiveQuotaHandling:false,maxRateLimitRetries:1,credentials:{ANTHROPIC_API_KEY:'synthetic-reentered-key-123456'},evaluator:{enabled:false}};
  const credentials=await(await fetch(`${env.url}/api/projects/${project.folder}/qualification/credentials`)).json();
  assert.equal(credentials.resume.available,true);assert.equal(credentials.savedProfile.available,false);
  const noAuth=await env.post(route,{...body,authorizeLive:false});assert.equal(noAuth.code,400);
  const lowCap=await env.post(route,{...body,maxProviderRequests:53});assert.equal(lowCap.code,400);assert.match(lowCap.body.error,/above the 53 already consumed/);
  await writeLiveCheckpoint(file,{...checkpoint,suiteHash:'a'.repeat(64)});
  const stale=await env.post(route,body);assert.equal(stale.code,409);assert.match(stale.body.error,/TESTS.json suite/);
  assert.equal(spawnCount,0,'Unauthorized, exhausted and stale checkpoint requests must not spawn a runner.');
  await writeLiveCheckpoint(file,checkpoint);
  const accepted=await env.post(route,body);assert.equal(accepted.code,202,JSON.stringify(accepted.body));
  assert.equal(spawnCount,1);assert.deepEqual(captured.args.slice(-7),['180','5000','1000','1000','true','3','resume']);
  assert.equal(captured.credential,'synthetic-reentered-key-123456');assert.equal(captured.evaluator,undefined);
  let run=accepted.body.run;
  for(let i=0;i<50&&run.status==='running';i++){await new Promise(r=>setTimeout(r,20));run=(await(await fetch(`${env.url}${route}/${run.id}`)).json()).run;}
  assert.equal(run.status,'passed');
  assert.deepEqual(JSON.parse(await fs.readFile(file,'utf8')),checkpoint,'Mock resume must not rewrite the saved checkpoint.');
});

test('Live AI qualification receives only scoped credentials and redacts them from persisted output',async t=>{
  const repoRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
  const saved={};
  for(const key of ['ANTHROPIC_API_KEY','FALLBACK_API_KEY','FALCO_FALLBACK_API_KEY','FALCO_PROVIDER_API_KEY','CLOUDFLARE_API_TOKEN','OPENAI_API_KEY','FALCO_LOCAL_TOKEN','NODE_OPTIONS']){
    saved[key]=process.env[key];delete process.env[key];
  }
  process.env.CLOUDFLARE_API_TOKEN='unrelated-cloudflare-token-should-not-pass';
  process.env.OPENAI_API_KEY='unrelated-openai-key-should-not-pass';
  let captured=null,passedEnvRef=null;
  const spawn=(command,args,options)=>{
    passedEnvRef=options.env;captured={command,args:[...args],env:{...options.env}};
    const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();
    process.nextTick(()=>{
      child.stdout.write(JSON.stringify({primary:options.env.ANTHROPIC_API_KEY,fallback:options.env.FALLBACK_API_KEY})+'\n');
      child.stdout.end();child.stderr.end();child.emit('close',0,null);
    });
    return child;
  };
  try{
    const env=await withServer(t,{runner:{testRoot:repoRoot,spawn}});
    const config=configFromForm({...baseline,name:'falco-live-credentials-scope',provider:'anthropic',model:'claude-test',fallbackEnabled:true,fallbackProvider:'gemini',fallbackModel:'gemini-test'},{root:env.tmp});
    await generate(config);
    const project=await readProject(env.tmp,'falco-live-credentials-scope');
    const primary='primary-live-key-123456789',fallback='fallback-live-key-987654321';
    const started=await env.post(`/api/projects/${project.folder}/qualification/runs`,{
      task:'live',revision:project.revision,confirmName:project.name,accountId:project.accountId,
      authorizeLive:true,maxChatRequests:20,credentials:{ANTHROPIC_API_KEY:primary,FALLBACK_API_KEY:fallback}
    });
    assert.equal(started.code,202,JSON.stringify(started.body));
    let run=started.body.run;
    for(let attempt=0;attempt<100&&run.status==='running';attempt++){
      await new Promise(resolve=>setTimeout(resolve,20));
      run=(await(await fetch(`${env.url}/api/projects/${project.folder}/qualification/runs/${run.id}`)).json()).run;
    }
    assert.equal(run.status,'passed',run.output);
    assert.ok(captured);
    assert.equal(captured.env.ANTHROPIC_API_KEY,primary);
    assert.equal(captured.env.FALLBACK_API_KEY,fallback);
    for(const key of ['CLOUDFLARE_API_TOKEN','OPENAI_API_KEY','FALCO_LOCAL_TOKEN','NODE_OPTIONS','FALCO_PROVIDER_API_KEY','FALCO_FALLBACK_API_KEY'])assert.equal(captured.env[key],undefined,`${key} must not reach the live test child.`);
    assert.ok(captured.args.every(arg=>!String(arg).includes(primary)&&!String(arg).includes(fallback)),'Credentials must never be passed as command arguments.');
    const serialized=JSON.stringify(run);
    assert.doesNotMatch(serialized,/primary-live-key-123456789|fallback-live-key-987654321/);
    assert.match(run.output,/REDACTED/);
    assert.equal(passedEnvRef.ANTHROPIC_API_KEY,'','Parent process credential environment is scrubbed after output redaction.');
    assert.equal(passedEnvRef.FALLBACK_API_KEY,'','Fallback credential environment is scrubbed after output redaction.');
    const report=await fs.readFile(path.join(env.tmp,'.falco-operations','qualification-runs',project.folder,`${run.id}.json`),'utf8');
    assert.doesNotMatch(report,/primary-live-key-123456789|fallback-live-key-987654321/);
  }finally{
    for(const [key,value] of Object.entries(saved)){if(value===undefined)delete process.env[key];else process.env[key]=value;}
  }
});

test('Studio Live AI run exposes pause, resume and cancel controls through the local authenticated API',async t=>{
  let child=null,childEnv=null;
  const env=await withServer(t,{runner:{spawn:(_command,_args,options)=>{
    childEnv=options.env;child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.kill=()=>true;
    setTimeout(()=>child.stdout.write(
      'FALCO_LIVE_PROGRESS '+JSON.stringify({phase:'waiting',completedCases:1,totalCases:18,calls:2,maxRequests:40,scenarioDelayMs:60000,turnDelayMs:3000,fallbackDelayMs:1000,conversationTurns:1,workerChatRequests:1,providerHttpAttempts:1,nextRequestInMs:55000,provider:'gemini',model:'gemini-3.5-flash-lite'})+'\n'+
      'FALCO_LIVE_EVENT '+JSON.stringify({type:'provider_attempt_started',source:'scheduler',caseId:'UC-STUDIO-NAVIGATE',provider:'gemini',model:'gemini-3.5-flash-lite',fallback:false,tier:0,attempt:1,calls:1,maxRequests:40,providerHttpAttempts:1,workerChatRequests:1,scenarioDelayMs:60000,turnDelayMs:3000,fallbackDelayMs:1000})+'\n'+
      'FALCO_LIVE_EVENT '+JSON.stringify({type:'provider_chat_telemetry',source:'worker-runtime',provider:'gemini',model:'gemini-3.5-flash-lite',status:'success',inputTokens:10,outputTokens:4,apiKey:'must-not-persist'})+'\n'+
      'FALCO_LIVE_EVENT '+JSON.stringify({type:'scenario_failed',source:'scenario',caseId:'LIVE-CANCEL-WORKER-LOAD',repeat:1,status:'FAIL',diagnosticCategory:'response_quality',diagnosticStage:'response_assertions',diagnosticMessage:'Reply cancellation assertion failed.',assertionFailures:['reply_cancellation_missing'],actionTrace:[{request:1,stage:'initial_user_message',proposedAction:{id:'studio.worker.load',params:{workerName:'falco-example',accountId:'0123456789abcdef0123456789abcdef'}},finalReply:false},{request:2,stage:'after_action_result',finalReply:true,replyLength:45,replyPreview:'Se rechazó la confirmación. No hubo cambios.'}]})+'\n'+
      'FALCO_LIVE_EVENT '+JSON.stringify({type:'scenario_retry_scheduled',source:'scenario',caseId:'UC-RETRY-EXAMPLE',repeat:1,status:'running',scenarioAttempt:1,nextScenarioAttempt:2,maxScenarioAttempts:3,retryReason:'first_attempt_failed',attemptHistory:[{attempt:1,status:'FAIL',diagnosticCategory:'reasoning'}]})+'\n'+
      'FALCO_LIVE_EVENT '+JSON.stringify({type:'scenario_passed',source:'scenario',caseId:'UC-RETRY-EXAMPLE',repeat:1,status:'PASS',scenarioAttempt:3,maxScenarioAttempts:3,flakyRecovered:true,attemptHistory:[{attempt:1,status:'FAIL'},{attempt:2,status:'PASS'},{attempt:3,status:'PASS'}]})+'\n'
    ),10);
    return child;
  }}});
  const config=configFromForm({...baseline,name:'falco-live-controls'},{root:env.tmp});await generate(config);
  const project=await readProject(env.tmp,'falco-live-controls');
  const saved=process.env.ANTHROPIC_API_KEY;process.env.ANTHROPIC_API_KEY='local-live-control-test-key-123456';
  try{
    const started=await env.post('/api/projects/falco-live-controls/qualification/runs',{
      task:'live',revision:project.revision,confirmName:project.name,accountId:project.accountId,authorizeLive:true,
      maxProviderRequests:40,scenarioDelayMs:60000,turnDelayMs:3000,fallbackDelayMs:1000,adaptiveQuotaHandling:true,maxRateLimitRetries:3,resumeLive:false,credentials:{}
    });
    assert.equal(started.code,202);
    const id=started.body.run.id,controlFile=childEnv.FALCO_QA_CONTROL_FILE;
    assert.ok(controlFile);
    let initialRun;
    for(let i=0;i<20;i++){
      initialRun=(await(await fetch(`${env.url}/api/projects/falco-live-controls/qualification/runs/${id}`)).json()).run;
      if(initialRun.progress)break;
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    // Force the recent-event view to roll over while preserving earlier failed outcome and counters.
    for(let i=0;i<300;i++)child.stdout.write('FALCO_LIVE_EVENT '+JSON.stringify({type:'scenario_wait_started',source:'scheduler',caseId:'CASE-LATER',waitMs:60000})+'\n');
    const pause=await env.post(`/api/projects/falco-live-controls/qualification/runs/${id}/control`,{action:'pause'});
    assert.equal(pause.code,200);assert.deepEqual(JSON.parse(await fs.readFile(controlFile,'utf8')),{paused:true,cancelled:false});
    const resume=await env.post(`/api/projects/falco-live-controls/qualification/runs/${id}/control`,{action:'resume'});
    assert.equal(resume.code,200);assert.deepEqual(JSON.parse(await fs.readFile(controlFile,'utf8')),{paused:false,cancelled:false});
    const cancel=await env.post(`/api/projects/falco-live-controls/qualification/runs/${id}/control`,{action:'cancel'});
    assert.equal(cancel.code,200);assert.deepEqual(JSON.parse(await fs.readFile(controlFile,'utf8')),{paused:false,cancelled:true});
    child.stdout.end();child.stderr.end();child.emit('close',1,null);
    let run;
    for(let i=0;i<30;i++){
      run=(await(await fetch(`${env.url}/api/projects/falco-live-controls/qualification/runs/${id}`)).json()).run;
      if(run.status!=='running')break;
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    assert.equal(run.status,'cancelled');
    assert.equal(run.controlFile,undefined);
    assert.equal(run.liveEvents.length,250);assert.equal(run.liveEventsDropped,55);
    assert.equal(run.liveJournal,undefined,'polling must not repeatedly send the entire journal');
    assert.equal(run.liveScenarioLedger.length,2);assert.equal(run.liveScenarioLedger[0].type,'scenario_failed');
    assert.equal(run.liveScenarioLedger[1].type,'scenario_passed');assert.equal(run.liveScenarioLedger[1].flakyRecovered,true);
    assert.equal(run.liveScenarioLedger[0].actionTrace[0].proposedAction.params.accountId,'[REDACTED]');
    assert.equal(run.liveScenarioLedger[0].actionTrace[1].replyPreview,'Se rechazó la confirmación. No hubo cambios.');
    assert.equal(run.liveSummary.providerAttempts,1);assert.equal(run.liveSummary.inputTokens,10);
    const report=(await(await fetch(`${env.url}/api/projects/falco-live-controls/qualification/runs/${id}/report`)).json());
    assert.equal(report.events.length,305);assert.equal(report.olderEventsOmitted,0);assert.equal(report.events[0].type,'provider_attempt_started');assert.equal(report.scenarioLedger[0].type,'scenario_failed');
    assert.equal(report.scenarioLedger[1].flakyRecovered,true);assert.equal(report.summary.scenariosRecovered,1);
    assert.equal(report.summary.providerAttempts,1);assert.doesNotMatch(JSON.stringify(report),/must-not-persist/);
    const persisted=JSON.parse(await fs.readFile(path.join(env.tmp,'.falco-operations','qualification-runs','falco-live-controls',`${id}.json`),'utf8'));
    assert.equal(persisted.liveJournal.length,305);assert.equal(persisted.liveScenarioLedger.length,2);
    assert.doesNotMatch(JSON.stringify(run),/must-not-persist/);
    assert.doesNotMatch(run.output,/FALCO_LIVE_EVENT|FALCO_LIVE_PROGRESS/);
    assert.equal(initialRun.progress?.phase,'waiting');
    await assert.rejects(fs.access(controlFile),{code:'ENOENT'});
  }finally{
    if(saved===undefined)delete process.env.ANTHROPIC_API_KEY;else process.env.ANTHROPIC_API_KEY=saved;
  }
});

test('Studio runs an allowlisted local provider suite and exposes sanitized results through the Qualification panel API', async t => {
  const repoRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
  const env=await withServer(t,{runner:{testRoot:repoRoot}});
  const config=configFromForm({...baseline,name:'falco-runner-ui'},{root:env.tmp});
  await generate(config);
  const project=await readProject(env.tmp,'falco-runner-ui');
  const started=await env.post('/api/projects/falco-runner-ui/qualification/runs',{
    task:'providers',revision:project.revision,confirmName:project.name,accountId:project.accountId
  });
  assert.equal(started.code,202);
  assert.equal(started.body.run.status,'running');
  let run;
  for(let attempt=0;attempt<100;attempt++){
    const response=await fetch(`${env.url}/api/projects/falco-runner-ui/qualification/runs/${started.body.run.id}`);
    const body=await response.json();run=body.run;
    if(run.status!=='running')break;
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  assert.equal(run.status,'passed',run.output);
  assert.match(run.output,/Tests: 47 · Passed: 47 · Failed: 0/);
  assert.match(run.output,/No failing tests\./);
  assert.doesNotMatch(run.output,/# Subtest:|^ok \d+/m);
  assert.equal(run.summary.passed,47);
  assert.equal(run.summary.failed,0);
  assert.equal(run.folder,'falco-runner-ui');
  assert.ok(run.logFile);
  const savedTap=await fs.readFile(path.join(env.tmp,run.logFile),'utf8');
  assert.match(savedTap,/# pass 47/);
  assert.match(savedTap,/# tests 47/);

  const verboseStarted=await env.post('/api/projects/falco-runner-ui/qualification/runs',{
    task:'providers',revision:project.revision,confirmName:project.name,accountId:project.accountId,verbose:true
  });
  assert.equal(verboseStarted.code,202);
  let verboseRun;
  for(let attempt=0;attempt<100;attempt++){
    const response=await fetch(`${env.url}/api/projects/falco-runner-ui/qualification/runs/${verboseStarted.body.run.id}`);
    verboseRun=(await response.json()).run;
    if(verboseRun.status!=='running')break;
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  assert.equal(verboseRun.status,'passed',verboseRun.output);
  assert.match(verboseRun.output,/# pass 47/);
  assert.match(verboseRun.output,/# Subtest:/);
});


test('Test Lab launch and semantic evaluator controls remain readable at narrow widths',async t=>{
  const env=await withServer(t);const html=await(await fetch(env.url)).text();
  assert.doesNotMatch(html,/Compare Copilot intelligence|Knowledge starter/);
  assert.match(html,/id="qualificationLiveDiagnosticOnly" checked/);
  assert.match(html,/lab-launch-actions/);
  assert.match(html,/qualification-evaluator-toggle/);
  const css=await(await fetch(env.url+'/styles.css')).text();
  assert.match(css,/qualification-live-dialog \.field input:not\(\[type=\"checkbox\"\]\):not\(\[type=\"radio\"\]\)/);
  assert.match(css,/qualification-evaluator-toggle input\[type=\"checkbox\"\]/);
  assert.match(css,/lab-launch-card \{ display:grid; grid-template-columns:48px minmax\(0,1fr\) auto;/);
  assert.match(css,/lab-launch-actions \{ display:flex/);
});

test('production qualification is a four-gate founder checklist with consistent import controls',async t=>{
  const env=await withServer(t);
  const html=await(await fetch(env.url)).text();
  const app=await(await fetch(env.url+'/app.js')).text();
  const css=await(await fetch(env.url+'/styles.css')).text();
  const suite=JSON.parse(await fs.readFile(new URL('../../falco_configuration/TESTS.json',import.meta.url),'utf8'));
  assert.match(html,/id="qualificationGateTechnicalStatus"/);
  assert.match(html,/id="qualificationGateLiveStatus"/);
  assert.match(html,/id="qualificationGateManualStatus"/);
  assert.match(html,/id="qualificationGateApprovalStatus"/);
  assert.match(html,/id="qualificationManualChecklist"/);
  for(const removed of ['qualificationCase','qualificationObserved','qualificationEvidence','qualificationOperator','qualificationOutcome'])assert.doesNotMatch(html,new RegExp(`id="${removed}"`));
  for(const id of ['actionsFile','manageActionsFile','createExamplesFile','manageExamplesFile','instructionsFile','faqFile','manageInstructionsFile','manageFaqFile'])assert.match(html,new RegExp(`class="btn outline compact upload-control" for="${id}"`));
  assert.equal(suite.live.length,45);
  assert.equal(suite.manual.length,14);
  assert.match(app,/status:passed\?'PASS':'SKIPPED'/);
  assert.match(app,/operator:'Studio operator'/);
  assert.doesNotMatch(app,/qualificationMutation\('manual'/);
  assert.match(css,/\.qualification-manual-row/);
  assert.match(css,/\.upload-control\.btn/);
});

test('manual acceptance checklist expands each core check into operator instructions and pass criteria',async t=>{
  const env=await withServer(t);
  const app=await(await fetch(env.url+'/app.js')).text();
  const css=await(await fetch(env.url+'/styles.css')).text();
  assert.match(app,/qualification-manual-toggle/);
  assert.match(app,/aria-expanded/);
  assert.match(app,/aria-controls/);
  assert.match(app,/prompt\.textContent=testCase\.prompt/);
  assert.match(app,/\['You should see',testCase\.expected\]/);
  assert.match(app,/\['Before you start',testCase\.preconditions\]/);
  assert.match(app,/\['Afterward',testCase\.cleanup\]/);
  assert.match(app,/details\.hidden=expanded/);
  assert.match(css,/\.qualification-manual-details/);
  assert.match(css,/\.qualification-manual-toggle:focus-visible/);
  assert.match(css,/\.qualification-manual-details\[hidden\]\{display:none\}/);
});

test('manual checks are one copyable prompt each, and the suite import explains a wrong file',async t=>{
  const env=await withServer(t);
  const html=await(await fetch(env.url)).text();
  const app=await(await fetch(env.url+'/app.js')).text();
  assert.doesNotMatch(html+app,/showcase/i);
  assert.equal((await fetch(env.url+'/manual-showcase.json')).status,404);
  assert.match(html,/data-falco-anchor="manual-checks"/);
  assert.match(html,/id="qualificationFileName"/);
  assert.match(html,/id="qualificationImport" disabled/);
  assert.match(app,/navigator\.clipboard\.writeText\(testCase\.prompt\)/);
  assert.match(app,/not a test suite\. Choose TESTS\.json/);
});
