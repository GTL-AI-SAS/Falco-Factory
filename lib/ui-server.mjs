import { needsExpandedKvRuntime, needsExpandedActionRuntime } from '../templates/worker/src/action-contract.mjs';
import { assertExpandedRuntime } from './expanded-runtime.mjs';
import http from 'node:http';
import { createConnectionManager, validateAuthProfile } from './cloudflare-auth.mjs';
import { assignProjectConnection } from './project-connection.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { checkKnowledge, publishKv, kvStatus } from './knowledge-kv.mjs';
import { planKvMigration, migrateToKv } from './kv-migration.mjs';
import { normalizeConfig, VERSION, WRANGLER_VERSION } from './args.mjs';
import { generate } from './generate.mjs';
import { deploy, runWrangler, getCloudflareSession, getCloudflareAuthDiagnostics, cfGet, actualWorkerUrl } from './deploy.mjs';
import { createFrontendKit, detectActionProtocol } from './frontend-kit.mjs';
import { getDeployedOrigins } from './worker-origins.mjs';
import { getDeployedClientActions } from './worker-actions.mjs';
import { prepareActionUpgrade, applyClientActions } from './action-updates.mjs';
import { planRuntimeUpgrade, applyRuntimeUpgrade } from './runtime-upgrades.mjs';
import { planProviderSharedRepair, applyProviderSharedRepair } from './provider-runtime-compat.mjs';
import { normalizeExamples, assertExampleBudget, writeExamples } from './examples.mjs';
import { normalizeClientActions } from './client-actions.mjs';
import { prepareCorsUpgrade, applyOriginChanges } from './origin-updates.mjs';
import { readProject, listProjects, previewChanges, makeSnapshot, listVersions, readVersion, asGenerateConfig, importLocalProject, writeKnowledge, setProjectHistoryEnabled, deleteLocalFalcoProjects } from './projects.mjs';
import { smoke } from './smoke.mjs';
import { buildActionTest } from './verification.mjs';
import { sampleParameters } from '../templates/worker/src/action-contract.mjs';
import { RUNTIME_VERSION } from './runtime-manifest.mjs';
import { assertRemote, inspectRemote, saveRemote, deploymentLedger } from './remote-state.mjs';
import { recordOperation, operations } from './operation-history.mjs';
import { withProjectLock, assertNoPendingTransaction, atomicJson } from './project-files.mjs';
import { architecture, compileSections, exportProject, publishVersion, replaceProviderSecret, replaceFallbackSecret, restoreProposal, saveSections, settingsProposal, stageDeployment, updateSettings, verifyCustomDomain } from './management.mjs';
import { createActionController } from '../frontend-kit-template/actions/action-controller.js';
import { normalizeActions as normalizeCopilotActions, validateAction as validateCopilotAction,
  validateActionResult as validateCopilotActionResult, interactiveAction as isInteractiveCopilotAction,
  requestIdValid as validCopilotRequestId, plain as isPlainCopilotObject } from '../frontend-kit-template/actions/action-contract.js';
import { falcoActions } from '../copilot/actions.manifest.js';
import { COPILOT_CHAT_ENDPOINT } from '../copilot/config.js';
import { verticals } from './verticals.mjs';
import { testProvider } from './provider-check.mjs';
import { listProviderModels } from './provider-models.mjs';
import { countProviderTokens } from './provider-token-count.mjs';
import { discoverCloudflareWorkers, mergeRemoteWithLocal, findStaleLocalFalcoProjects, inspectCloudflareWorker } from './cloudflare-workers.mjs';
import { loadExistingFalco, deleteCloudflareFalco } from './worker-lifecycle.mjs';
import { refreshProject, readDeployedProject } from './project-refresh.mjs';
import { browserLifecycle } from './browser-lifecycle.mjs';
import { studioWorkspaceId } from './studio-launch.mjs';
import { createTestLab } from './test-lab.mjs';
import { createPreviewAdapter } from './preview-deploy.mjs';
import { prepareTestSource } from './test-lab-workspace.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UI_DIR = path.join(ROOT, 'ui');

const REQUIRED_WRANGLER_VERSION = WRANGLER_VERSION;
export async function wranglerStatus(root = ROOT) {
  let installedVersion = '', cliPresent = false;
  try {
    const manifest = JSON.parse(await fs.readFile(path.join(root, 'node_modules', 'wrangler', 'package.json'), 'utf8'));
    installedVersion = typeof manifest.version === 'string' ? manifest.version : '';
  } catch { /* The visible status below explains that Wrangler is unavailable. */ }
  try { cliPresent = (await fs.stat(path.join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js'))).isFile(); }
  catch { /* Package metadata alone is not enough; the CLI entry point must exist. */ }
  return { wranglerReady: installedVersion === REQUIRED_WRANGLER_VERSION && cliPresent,
    version: REQUIRED_WRANGLER_VERSION, installedVersion, cliPresent, nodeVersion: process.version, platform: process.platform };
}
const CONTENT_SECURITY_POLICY = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const COPILOT_ACTIONS = normalizeCopilotActions(falcoActions);
const STUDIO_ASSETS = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/action-contract.js', ['../frontend-kit-template/actions/action-contract.js', 'application/javascript; charset=utf-8']],
  ['/copilot/widget/falco-widget.js', ['../frontend-kit-template/widget/falco-widget.js', 'application/javascript; charset=utf-8']],
  ['/copilot/widget/falco-widget.html', ['../frontend-kit-template/widget/falco-widget.html', 'text/html; charset=utf-8']],
  ['/copilot/widget/falco-widget.css', ['../frontend-kit-template/widget/falco-widget.css', 'text/css; charset=utf-8']],
  ['/copilot/core/falco-client.js', ['../frontend-kit-template/core/falco-client.js', 'application/javascript; charset=utf-8']],
  ['/copilot/core/falco-workflow.js', ['../frontend-kit-template/core/falco-workflow.js', 'application/javascript; charset=utf-8']],
  ['/copilot/actions/action-controller.js', ['../frontend-kit-template/actions/action-controller.js', 'application/javascript; charset=utf-8']],
  ['/copilot/actions/action-contract.js', ['../frontend-kit-template/actions/action-contract.js', 'application/javascript; charset=utf-8']],
  ['/copilot/actions/actions.manifest.js', ['../copilot/actions.manifest.js', 'application/javascript; charset=utf-8']],
  ['/copilot/config/falco.config.js', ['../copilot/config.js', 'application/javascript; charset=utf-8']],
  ['/copilot-actions.js', ['copilot-actions.js', 'application/javascript; charset=utf-8']],
  ['/action-contract.mjs', ['../templates/worker/src/action-contract.mjs', 'application/javascript; charset=utf-8']],
  ['/examples.mjs', ['../templates/worker/src/examples.mjs', 'application/javascript; charset=utf-8']],
  ['/action-contract.mjs', ['../templates/worker/src/action-contract.mjs', 'application/javascript; charset=utf-8']],
  ['/app.js', ['app.js', 'application/javascript; charset=utf-8']],
  ['/test-lab.js', ['test-lab.js', 'application/javascript; charset=utf-8']],
  ['/test-lab-actions.js', ['test-lab-actions.js', 'application/javascript; charset=utf-8']],
  ['/actions/action-controller.js', ['../frontend-kit-template/actions/action-controller.js', 'application/javascript; charset=utf-8']],
  ['/actions/action-contract.js', ['../frontend-kit-template/actions/action-contract.js', 'application/javascript; charset=utf-8']],
  ['/connections.js', ['connections.js', 'application/javascript; charset=utf-8']],
  ['/connection-state.js', ['connection-state.js', 'application/javascript; charset=utf-8']],
  ['/sounds.js', ['sounds.js', 'application/javascript; charset=utf-8']],
  ['/intro.js', ['intro.js', 'application/javascript; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/inter.woff2', ['inter.woff2', 'font/woff2']],
  ['/space-grotesk.woff2', ['space-grotesk.woff2', 'font/woff2']],
  ['/favicon.ico', ['assets/favicon.ico', 'image/x-icon']],
  ['/assets/favicon-32.png', ['assets/favicon-32.png', 'image/png']],
  ['/assets/apple-touch-icon.png', ['assets/apple-touch-icon.png', 'image/png']],
  ['/assets/falco-logo-dark.png', ['assets/falco-logo-dark.png', 'image/png']],
  ['/assets/falco-logo-compact.png', ['assets/falco-logo-compact.png', 'image/png']],
  ['/assets/falco-emblem.svg', ['assets/falco-emblem.svg', 'image/svg+xml']],
  ['/assets/falco-app-icon.svg', ['assets/falco-app-icon.svg', 'image/svg+xml']],
  ['/assets/falco-brushstroke-cinematic.mp4', ['../assets/brand/falco-brushstroke-cinematic.mp4', 'video/mp4']],
]);

export function configFromForm(form, { root = ROOT, deployRequested = false } = {}) {
  if (!form || typeof form !== 'object' || Array.isArray(form)) throw new Error('Invalid configuration.');
  const enteredName = typeof form.name === 'string' ? form.name.trim() : '';
  // The Falco namespace is mandatory. Accept either the suffix or a full name,
  // and collapse pasted/repeated prefixes to exactly one canonical prefix.
  const name = 'falco-' + enteredName.replace(/^(?:falco-)+/i, '');
  const business = typeof form.business === 'string' ? form.business.trim() : '';
  const outputFolder = typeof form.outputFolder === 'string' && form.outputFolder.trim() ? form.outputFolder.trim() : name;
  if (!/^[a-z][a-z0-9-]{1,61}[a-z0-9]$/.test(outputFolder)) throw new Error('Output folder must use 3–63 lowercase letters, digits or hyphens.');
  const provider = typeof form.provider === 'string' ? form.provider : 'anthropic';
  const accountId = typeof form.accountId === 'string' ? form.accountId.trim() : '';
  if (accountId && !/^[a-f0-9]{32}$/i.test(accountId)) throw new Error('Choose a valid 32-character Cloudflare account from the Create deployment target selector.');
  if (form.authProfile && !accountId) throw new Error('Choose an explicit Cloudflare account for the selected connection.');
  if (deployRequested && !accountId) throw new Error('Deployment blocked: choose the exact Cloudflare account in the Create panel. Falco will not substitute a saved default or environment account.');
  const opts = {
    name, business, provider, origins: form.origins ?? form.origin ?? 'http://localhost:3000',
    output: path.join('.generated', outputFolder),
    ...(form.model ? { model: form.model } : {}),
    ...(form.fallbackEnabled === true ? { 'fallback-enabled':true, 'fallback-provider':form.fallbackProvider, 'fallback-model':form.fallbackModel } : {}),
    ...(form.fallbackOnRateLimit === true ? { 'fallback-on-rate-limit':true } : {}),
    // An explicit empty value suppresses normalizeConfig's CLI-only environment fallback.
    'account-id': accountId,
    ...(form.authProfile !== undefined ? { 'auth-profile': validateAuthProfile(form.authProfile) } : {}),
    ...(form.mockReply ? { 'mock-reply': form.mockReply } : {}),
    ...(form.rateLimit !== undefined && form.rateLimit !== '' ? { 'rate-limit': String(form.rateLimit) } : {}),
    ...(deployRequested ? { deploy: true } : {}),
  };
  if (form.knowledgeMode !== undefined) opts['knowledge-mode'] = form.knowledgeMode;
  const c = normalizeConfig(opts, root);
  if (!accountId) c.specified = c.specified.filter(key => key !== 'account-id');
  // Strictly validate both user input size and the requested storage tier.
  checkKnowledge(c.knowledgeMode,{faq:form.faq ?? '',instructions:form.instructions ?? ''});
  c.faq = form.faq ?? '';
  c.instructions = form.instructions ?? '';
  c.actions = normalizeClientActions(form.actions ?? []);
  if(form.examples!==undefined){c.examples=normalizeExamples(form.examples,c.actions);assertExampleBudget(c.knowledgeMode,c,c.examples);}
  c.historyEnabled = form.historyEnabled === true ? true : undefined;
  c.source = 'studio';
  c.specified = c.specified.filter(key => !['provider','origins'].includes(key));
  for (const key of ['provider','origins','actions','faq','instructions','observability','examples']) {
    if (form[key] !== undefined || (key === 'origins' && form.origin !== undefined)) c.specified.push(key);
  }
  for (const [formKey,flag] of [['fallbackEnabled','fallback-enabled'],['fallbackProvider','fallback-provider'],['fallbackModel','fallback-model'],['fallbackOnRateLimit','fallback-on-rate-limit']]) {
    if (form[formKey] !== undefined) c.specified.push(flag);
  }
  c.clearFaq = form.clearFaq === true;
  c.clearInstructions = form.clearInstructions === true;
  if ((c.clearFaq || c.clearInstructions) && (form.clearKnowledge !== 'CLEAR' || form.confirmName !== c.name || form.force !== true)) {
    throw new Error('Clearing knowledge requires confirming the Worker name and CLEAR.');
  }
  if ((c.clearFaq && c.faq.trim()) || (c.clearInstructions && c.instructions.trim())) throw new Error('Clear confirmations require empty input.');
  c.checkAction = form.checkAction === true;
  c.actionMessage = typeof form.actionMessage === 'string' ? form.actionMessage.trim() : '';
  if (c.checkAction) {
    if (c.provider === 'mock') throw new Error('Client Action proposal checks require a live AI provider.');
    buildActionTest(c.actions, c.actionMessage);
  }
  c.checkProvider = form.checkProvider === true;
  c.observability = form.observability === true;
  if (form.force === true) {
    if (form.confirmName !== c.name) throw new Error('To replace an existing Worker, type its exact name in the confirmation field.');
    c.force = true;
  } else c.force = false;
  return c;
}

function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin',
  });
  res.end(body);
}
async function receiveJson(req, maxBytes = 4_000_000) {
  const length = Number(req.headers['content-length'] ?? 0);
  const limitLabel = maxBytes === 4_000_000 ? '4 MB' : maxBytes >= 1000000 ? `${(maxBytes / 1000000).toFixed(1)} MB` : `${Math.round(maxBytes / 1000).toLocaleString()} KB`;
  if (length > maxBytes) { const e = new Error(`Request too large (${limitLabel} maximum).`); e.httpStatus = 413; throw e; }
  if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
    const e = new Error('Expected Content-Type: application/json.'); e.httpStatus = 415; throw e;
  }
  const chunks = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > maxBytes) { const e = new Error(`Request too large (${limitLabel} maximum).`); e.httpStatus = 413; throw e; }
    chunks.push(part);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { const e = new Error('Malformed JSON request.'); e.httpStatus = 400; throw e; }
}
async function readBoundedJsonResponse(response, maxBytes = 20000) {
  if (!response.body) throw new Error('Empty Copilot response.');
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > maxBytes) { await reader.cancel(); throw new Error('Copilot response exceeded its safe size limit.'); }
      chunks.push(Buffer.from(part.value));
    }
  } finally { reader.releaseLock(); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function safeCopilotText(value, max = 240) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
  return /(?:bearer\s+\S+|api[_ -]?key|secret|password|authorization|token\s*[:=])/i.test(text)
    ? 'The Copilot request could not be completed. Check the local Studio diagnostics.'
    : text;
}
function safeJob(job) {
  const { authProfile, accountId, id, status, mode, business, name, output, events, url, chatUrl, secretStatus, error, partial, verification, createdAt, backupId, operation, readiness, stagedVersion, drift } = job;
  return { authProfile, accountId, id, status, mode, business, name, output, events, url: url ?? null, chatUrl: chatUrl ?? null, secretStatus: secretStatus ?? null, error: error ?? null, partial: partial ?? false, verification: verification ?? null, createdAt, backupId: backupId ?? null, operation, readiness, stagedVersion, drift };
}
function sendZip(res, filename, bytes) {
  res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${filename}"`,
    'Content-Length': bytes.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(bytes);
}

function validWorkerUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && /^[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/i.test(u.hostname) && u.pathname === '/' && !u.username && !u.password && !u.search && !u.hash;
  } catch { return false; }
}
function emit(job, stage, message) {
  job.events.push({ stage, message, at: new Date().toISOString() });
  if (job.events.length > 60) job.events.shift();
}

export function createUiServer({ root = ROOT, port = 4317, runner = {}, host = '127.0.0.1', exitOnBrowserClose = false, protocolFetcher = null, copilotProtocolFetcher = null } = {}) {
  // Bind to loopback only; never expose Cloudflare credentials or the secret input on a LAN.
  if (host !== '127.0.0.1') throw new Error('Falco Studio must bind to 127.0.0.1 only.');
  const secretToken = randomBytes(32).toString('hex');
  const workspaceId = studioWorkspaceId(root);
  const jobs = new Map();
  const activeJobs = new Set();
  const runningOperations = new Set();
  let activeCloudMutation = false;
  const testLab = createTestLab({root, sessionReader:runner.session || getCloudflareSession,
    remoteReader:runner.remoteReader, preview:runner.preview || createPreviewAdapter({wrangler:runner.wrangler,get:runner.cloudflareGet}),
    fetcher:runner.previewFetch, env:runner.testLabEnv});
  let closePromise;
  const lifecycle = exitOnBrowserClose ? browserLifecycle({
    ...(typeof exitOnBrowserClose === 'object' ? exitOnBrowserClose : {}),
    isBusy: () => Boolean(activeJobs.size || activeCloudMutation || runningOperations.size || authWork || testLab.busy),
    onIdle: () => close().catch(() => { process.exitCode = 1; })
  }) : null;
  const generateProject = runner.generate || generate;
  const deployProject = runner.deploy || deploy;
  const publishKnowledge = runner.publishKv || publishKv;
  const migrateKnowledge = runner.migrateToKv || migrateToKv;
  const smokeProject = runner.smoke || smoke;
  const cloudWorkers = runner.cloudWorkers || discoverCloudflareWorkers;
  const autoLoadWorker = runner.autoLoadWorker || loadExistingFalco;
  const removeCloudflareWorker = runner.removeCloudflareWorker || deleteCloudflareFalco;
  const connections = runner.connections || createConnectionManager({ root });
  let authOperation = null;
  let authControl = null;
  let authWork = null;
  const profileFrom = input => { const authProfile = validateAuthProfile(input.authProfile ?? ''); return authProfile ? { authProfile } : {}; };
  const getWorkerFrontendEndpoint = runner.workerEndpoint || (async ({ accountId, name, authProfile }) => {
    const session = await getCloudflareSession({ accountId, authProfile });
    const response = await cfGet(session, '/workers/subdomain');
    const subdomain = response?.result?.subdomain;
    if (!response.found || !/^[a-z0-9-]+$/i.test(subdomain || '')) throw new Error('The account has no registered workers.dev subdomain. Set it up in Cloudflare first.');
    return `https://${name}.${subdomain}.workers.dev/chat`;
  });
  const remoteOrigins = runner.remoteOrigins || getDeployedOrigins;
  const remoteActions = runner.remoteActions || getDeployedClientActions;
  const sessionFor = runner.session || getCloudflareSession;
  const remoteOptions = runner.remoteReader ? { remoteReader: runner.remoteReader } : {};
  const inspectWorker = runner.inspectWorker || (input => inspectCloudflareWorker({ ...input, sessionProvider: sessionFor, cloudflareGet: cfGet, fetcher: runner.workerHealthFetch || fetch }));
  const inspectedReader = async project => {
    try {
      const live = await (runner.readDeployedProject || readDeployedProject)(project);
      if (!await testLab.scan(project,{actions:live.vars?.CLIENT_ACTIONS_JSON ?? live.actions,...live.knowledge,examples:live.examples})) {
        throw new Error('EMERGENCY MODE: Test Lab templates found in production.');
      }
      return live;
    } catch (error) {
      if (error.testLabFields) await testLab.emergency('Test Lab template marker found in production fields: ' + error.testLabFields.join(', '),{...project,workerName:project.name});
      throw error;
    }
  };
  const managedPreflight = runner.managedPreflight || (async (project, signal) => {
    if (!project.accountId) throw new Error('Save the Cloudflare account before managing this Worker.');
    const session = await sessionFor(project, { signal });
    return assertRemote(project, session, remoteOptions);
  });
  const providerTest = runner.testProvider || testProvider;
  const providerTokenCounter = runner.tokenCounter || countProviderTokens;
  const managedOperations = new Set(['update','restore','upgrade-runtime','enable-kv','publish-kv','kv-rollback',
    'settings','replace-secret','replace-fallback-secret','check-provider','stage','promote','rollback']);
  const mustConfirmName = new Set(['settings','replace-secret','replace-fallback-secret','kv-rollback','stage','promote','rollback']);
  const workspaceMutation = async (work, allowConcurrentJobs = false) => {
    if ((!allowConcurrentJobs && activeJobs.size) || activeCloudMutation || authWork) throw Object.assign(new Error('Finish the current Factory operation first.'), { httpStatus: 409 });
    activeCloudMutation = true;
    try { return await work(); } finally { activeCloudMutation = false; }
  };
  function startTrackedJob(job) {
    if (activeJobs.size >= 10) throw Object.assign(new Error('Wait for one of the ongoing project operations to finish.'), { httpStatus: 409 });
    for (const id of activeJobs) {
      const active = jobs.get(id);
      if (active.output === job.output || (active.name === job.name && active.accountId === job.accountId && active.authProfile === job.authProfile)) {
        throw Object.assign(new Error('This project or remote target already has an ongoing operation.'), { httpStatus: 409 });
      }
    }
    const control = new AbortController();
    cancellation.set(job.id, control);
    jobs.set(job.id, job);
    for (const [id] of jobs) { if (jobs.size <= 20) break; if (!activeJobs.has(id) && id !== job.id) jobs.delete(id); }
    activeJobs.add(job.id);
    return control.signal;
  }

  const cancellation = new Map();

  async function storeJob(job) {
    try { await recordOperation(root, job); }
    catch { emit(job, 'warning', 'Operation history could not be saved. Check permissions and free space.'); }
  }

  async function closeJob(job) {
    cancellation.delete(job.id);
    activeJobs.delete(job.id);
    await storeJob(job);
  }

  async function finishDeployment(job, c, result) {
    job.url = result.url && validWorkerUrl(result.url) ? result.url : null;
    job.chatUrl = job.url ? job.url + '/chat' : null;
    job.secretStatus = result.secret;
    if (result.urlError) emit(job, 'warning', result.urlError);
    if (result.remoteError) emit(job, 'warning', result.remoteError);
    if (result.secretError) emit(job, 'warning', 'Provider secret configuration is incomplete. ' + result.secretError);
    if (result.status !== 'deployed') {
      job.status = 'partial'; job.partial = true;
      job.error = result.remoteError || result.secretError || 'Cloudflare deployment could not be confirmed. Review Cloudflare before retrying.';
      emit(job, 'warning', job.error);
      return;
    }
    // deployProject returns status=deployed only after Wrangler succeeds and
    // Cloudflare confirms the expected version is active. A later smoke failure
    // must not relabel that confirmed deployment as a partial deployment.
    if (!job.url) {
      job.status = job.operation === 'restore' ? 'restored' : job.operation ? 'updated' : 'deployed';
      job.partial = false;
      job.readiness = 'verification incomplete';
      job.error = 'Deployment succeeded and the active version was recorded, but Studio could not resolve the Worker URL. ' +
        (result.urlError || 'Inspect the Worker in Cloudflare before running endpoint checks.');
      emit(job, 'warning', job.error);
      return;
    }
    const action = c.checkAction ? buildActionTest(c.actions, c.actionMessage) : undefined;
    const chat = c.provider === 'mock' || c.checkProvider || Boolean(action);
    const actionConfigured = Array.isArray(c.actions) && c.actions.length > 0;
    emit(job, 'verify', 'Checking health and CORS' + (chat ? (action ? ' and one Client Action proposal' : ' and one /chat request') : '. Provider checks not authorized; no AI request will be made.'));
    try {
      const checked = await smokeProject(job.url, { business:c.business,origins:c.origins,chat,action,actionConfigured,actionSupported:c.provider!=='mock',
        ...((['upgrade-runtime','enable-kv'].includes(job.operation)||job.operation===undefined||job.runtimeUpgradeApplied)?{expectedRuntime:RUNTIME_VERSION}:{}) });
      job.verification = checked.verification ?? { health: Boolean(checked.health), chat: checked.chat ? true : null, cors: null };
      job.readiness = job.verification.health && job.verification.cors && job.verification.chat &&
        job.verification.action !== false ? 'ready' : 'verification incomplete';
      if (job.readiness === 'ready' && !runner.deploy) {
        const project = { ...c, accountId: result.accountId ?? c.accountId };
        let session = await sessionFor(project);
        const state = await assertRemote(project, session, remoteOptions);
        await saveRemote(project, { detail: state.current, fingerprint: state.fingerprint }, { verified: true });
      }
      job.status = job.operation === 'restore' ? 'restored' : job.operation ? 'updated' : 'deployed';
      emit(job, 'done', job.readiness === 'ready'
        ? 'Health, CORS and authorized live checks passed.'
        : 'Cloudflare accepted the deployment. Review each verification status; some checks may be untested or unauthorized.');
    } catch (error) {
      // The deploy result already confirmed the active Cloudflare version.
      // Keep deployment status successful and report endpoint verification
      // independently, so users are not told a completed deploy failed.
      job.status = job.operation === 'restore' ? 'restored' : job.operation ? 'updated' : 'deployed';
      job.partial = false;
      job.verification = error.verification;
      job.readiness = 'verification incomplete';
      job.error = 'Deployment succeeded, but post-deployment verification is incomplete. ' + error.message;
      emit(job, 'warning', job.error);
    }
  }

  async function startManagedJob(job, payload, signal) {
    let changed = false;
    try {
      job.status = 'working';
      const current = await readProject(root, payload.folder);
      const operation = job.operation;
      if (payload.revision !== current.revision) throw new Error('This project changed since it was loaded. Reload it before saving.');
      if (['promote', 'rollback'].includes(operation)) {
        changed = true;
        const result = await publishVersion(current, { operation, versionId: payload.versionId, checkProvider: payload.checkProvider, signal });
        job.url = result.url; job.chatUrl = result.url + '/chat'; job.verification = result.verification;
        job.status = 'updated';
        emit(job, 'done', 'Cloudflare version active. KV data was managed independently.');
        return;
      }
      await withProjectLock(current.output, async () => {
        await assertNoPendingTransaction(current.output);
        const latest = await readProject(root, current.folder);
        if (latest.revision !== current.revision) throw new Error('Local files changed during preflight. Reload the project.');
        if (operation === 'check-provider') {
          const session = await sessionFor(current, { signal });
          const url = await actualWorkerUrl(current, session, '');
          const action = payload.checkAction === true ? buildActionTest(current.actions, payload.actionMessage) : undefined;
          const check = await smokeProject(url, { business: current.business, origins: current.origins,
            chat: payload.checkProvider === true || Boolean(action), action, actionConfigured: current.actions.length > 0, actionSupported: current.provider !== 'mock' });
          job.url = url; job.chatUrl = url + '/chat'; job.verification = check.verification; job.status = 'checked';
          if (check.verification?.health && check.verification?.cors && check.verification?.chat && check.verification?.action !== false) job.readiness = 'ready';
          const state = await inspectRemote(current, session, remoteOptions);
          if (state.status === 'clean' && check.verification?.chat && check.verification?.cors) {
            await saveRemote(current, { detail: state.current, fingerprint: state.fingerprint }, { verified: true });
          }
          return;
        }

        emit(job, 'preflight', 'Comparing Cloudflare deployment, bindings and settings with the saved baseline');
        await managedPreflight(current, signal);
        signal.throwIfAborted();
        const restore = operation === 'restore';
        const settings = operation === 'settings';
        let changes = {};
        let preview;
        if (restore) {
          const proposal = restoreProposal(current, await readVersion(current, payload.versionId), false);
          changes = proposal.changes; preview = proposal.diff;
        } else if (operation === 'update' || (operation === 'stage' && payload.faq !== undefined)) {
          changes = payload.sections !== undefined ? { ...payload, ...compileSections(payload.sections) } : payload;
          preview = previewChanges(current, changes);
          if (payload.sections !== undefined || current.sections) {
            const knowledgeChanged = preview.faq.changed || preview.instructions.changed;
            if (payload.sections !== undefined || knowledgeChanged) changes = { ...changes, sections: payload.sections === undefined ? null : changes.sections };
          }
        } else if (operation === 'settings') changes = settingsProposal(current, payload);
        if ((await readProject(root, current.folder)).revision !== current.revision) throw new Error('Local files changed during Cloudflare preflight.');
        const config = { ...asGenerateConfig(root, current, changes),
          checkProvider: payload.checkProvider === true,
          checkAction: payload.checkAction === true,
          actionMessage: typeof payload.actionMessage === 'string' ? payload.actionMessage.trim() : '' };
        const fallbackKey = typeof payload.fallbackApiKey === 'string' ? payload.fallbackApiKey.trim() : '';
        if (fallbackKey.length > 1024 || /[\r\n\0]/.test(fallbackKey)) throw new Error('Invalid fallback provider API key format.');
        if (operation === 'settings' && config.provider !== current.provider) {
          if (config.provider === 'mock') throw new Error('Mock is legacy-only and cannot be selected as a new provider.');
          if (typeof payload.apiKey !== 'string' || !payload.apiKey.trim()) throw new Error('A new provider API key is required when changing providers.');
          if (payload.precheck !== true) throw new Error('Authorize a direct provider compatibility check before switching providers.');
          config.checkProvider = true;
        }
        if (operation === 'settings' && config.model !== current.model && !config.checkProvider && !config.checkAction) {
          throw new Error('Authorize a provider chat check or Client Action check when changing the AI model.');
        }
        if (operation === 'settings') {
          const fallbackTargetChanged = config.fallbackProvider !== current.fallbackProvider || config.fallbackModel !== current.fallbackModel;
          if (config.fallbackEnabled && (!current.fallbackSecretConfigured || fallbackTargetChanged) && !fallbackKey) {
            throw new Error('Fallback is enabled or changed, but no saved fallback secret is available. Enter the fallback API key.');
          }
          if (fallbackKey && payload.fallbackPrecheck !== true) throw new Error('Authorize an independent fallback provider check before saving this credential.');
          config.fallbackSecretConfigured = Boolean(fallbackKey || current.fallbackSecretConfigured);
        }
        if (config.checkAction) {
          if (config.provider === 'mock') throw new Error('Client Action proposal checks require a live provider: OpenAI, Gemini or Anthropic.');
          buildActionTest(config.actions, config.actionMessage);
        }
        // Large KV values must never be published while a legacy runtime is live.
        const verifyExpandedRuntime = async () => assertExpandedRuntime(await getWorkerFrontendEndpoint(current),current,smokeProject);
        if (current.knowledgeMode === 'kv' && (preview?.faq.changed || preview?.instructions.changed || operation === 'publish-kv') && needsExpandedKvRuntime(config)) await verifyExpandedRuntime();
        const key = payload.apiKey;
        if (key && config.provider !== 'mock' && payload.precheck === true) {
          emit(job, 'verify', 'Checking the replacement credential and model with one direct provider request');
          await providerTest({ provider: config.provider, model: config.model, apiKey: key, actionMode: config.actions.length > 0 });
        }
        if (payload.fallbackPrecheck === true) {
          if (!config.fallbackEnabled) throw new Error('Enable fallback before validating its provider credential.');
          if (!fallbackKey) throw new Error('Enter the fallback API key to validate it independently.');
          emit(job, 'verify', 'Checking the fallback provider and model independently with one direct request');
          await providerTest({ provider:config.fallbackProvider, model:config.fallbackModel, apiKey:fallbackKey, actionMode:config.actions.length>0 });
        }
        if (operation === 'replace-secret') {
          changed = true;
          const result = await (runner.replaceSecret || replaceProviderSecret)(current, { apiKey: key, signal });
          await finishDeployment(job, config, result);
          return;
        }
        if (operation === 'replace-fallback-secret') {
          if (!current.fallbackEnabled) throw new Error('Enable fallback before replacing its credential.');
          if (!fallbackKey || payload.fallbackPrecheck !== true) throw new Error('A fallback key and independent provider preflight are required.');
          changed = true;
          const runtimePlan=await planRuntimeUpgrade(current);
          let result;
          if(runtimePlan.needed){
            emit(job,'runtime','Upgrading the Worker runtime before rotating the fallback credential');
            const recoveryId=randomUUID();
            await applyRuntimeUpgrade(current,runtimePlan,recoveryId);
            job.runtimeUpgradeApplied=true;
            result=await deployProject(config,{fallbackApiKey:fallbackKey,preserveSecret:true,preserveFallbackSecret:false,
              requireExisting:true,projectLocked:true,signal,logger:message=>emit(job,'cloudflare',String(message).slice(0,200))});
          } else {
            result=await (runner.replaceFallbackSecret||replaceFallbackSecret)(current,{apiKey:fallbackKey,signal});
          }
          const wranglerConfig = JSON.parse(await fs.readFile(path.join(current.output,'wrangler.json'),'utf8'));
          wranglerConfig.vars.FALCO_FALLBACK_SECRET_CONFIGURED='true';
          await atomicJson(path.join(current.output,'wrangler.json'),wranglerConfig);
          await finishDeployment(job,{...config,fallbackSecretConfigured:true},result);
          return;
        }
        if (operation === 'stage' && current.knowledgeMode === 'kv' && (preview?.faq.changed || preview?.instructions.changed)) {
          throw new Error('Stage code and configuration independently of KV. Use the KV revision workflow for knowledge changes.');
        }
        if (operation === 'restore' && !preview.changed) {
          job.status = 'restored';
          emit(job, 'done', 'Instructions, knowledge and actions already match the selected snapshot.');
          return;
        }
        const anthropicRuntimeMissing = config.provider === 'anthropic' && !(await fs.lstat(path.join(current.output, 'src/providers/anthropic.mjs'))
          .then(() => true, error => error.code === 'ENOENT' ? false : Promise.reject(error)));
        let runtimePlan = operation === 'upgrade-runtime' || (settings && config.budget) || (settings && anthropicRuntimeMissing) ||
          (settings && config.fallbackEnabled) ? await planRuntimeUpgrade(current) : null;
        const kvPlan = operation === 'enable-kv' ? await planKvMigration(current) : null;
        const updateSettingsNeeded = operation === 'settings';
        const actionUpgrade = preview?.actionsChanged ? await prepareActionUpgrade(current, preview.actions) : { upgrade: false };
        runtimePlan ??= actionUpgrade.runtimePlan;
        if(preview?.examplesChanged && !actionUpgrade.upgrade)runtimePlan ??= await planRuntimeUpgrade(current);
        if (preview?.actionsChanged && needsExpandedActionRuntime(preview.actions) && !actionUpgrade.upgrade) runtimePlan ??= await planRuntimeUpgrade(current);
        const plannedRuntimeSources = actionUpgrade.upgrade ? {
          'src/index.mjs': actionUpgrade.newSource,
          'src/client-actions.mjs': await fs.readFile(path.join(ROOT, 'templates/worker/src/client-actions.mjs'), 'utf8')
        } : {};
        // Normal knowledge/config updates also validate provider-module compatibility.
        // This repairs recognized legacy shared.mjs files left behind by the old
        // Client Actions upgrade path, without replacing customized source.
        const providerRepairPlan = runtimePlan?.needed || kvPlan?.runtimePlan?.needed || ['publish-kv', 'kv-rollback'].includes(operation)
          ? { needed: false }
          : await planProviderSharedRepair(current, { plannedSources: plannedRuntimeSources });
        const corsUpgrade = preview?.originsChanged && !actionUpgrade.upgrade ? await prepareCorsUpgrade(current) : { changed: false };
        const contentChanged = Boolean(preview?.faq.changed || preview?.instructions.changed || preview?.actionsChanged || preview?.examplesChanged ||
          (Object.hasOwn(changes, 'sections') && JSON.stringify(changes.sections) !== JSON.stringify(current.sections)) || operation === 'kv-rollback');
        const backup = contentChanged ? await makeSnapshot(current, 'before_' + operation.replaceAll('-', '_')) : null;
        const recoveryId = backup?.id ?? randomUUID();
        job.backupId = backup?.id ?? null;
        if (backup) emit(job, 'backup', 'Previous content saved to local history (' + backup.id.slice(0, 8) + ')');
        if (runtimePlan?.needed) {
          changed = true;
          await applyRuntimeUpgrade(current, runtimePlan, recoveryId);
          job.runtimeUpgradeApplied=true;
        }
        if (providerRepairPlan?.needed) {
          changed = true;
          const repair = await applyProviderSharedRepair(current, providerRepairPlan, recoveryId);
          emit(job, 'runtime', `Repaired ${repair.file}: added compatibility exports required by the current runtime`);
        }
        if (kvPlan) {
          changed = true;
          await migrateKnowledge(current, kvPlan, recoveryId, { signal, logger: message => emit(job, 'kv', message) });
          config.knowledgeMode = 'kv';
        }
        if (preview?.faq.changed || preview?.instructions.changed) {
          changed = true;
          await writeKnowledge(current, changes);
        }
        if (Object.hasOwn(changes, 'sections')) {
          changed = true;
          await saveSections(current, changes.sections);
        }
        if (preview?.actionsChanged) {
          changed = true;
          await applyClientActions(current, preview.actions, actionUpgrade, recoveryId);
        }
        if (preview?.examplesChanged) {
          changed=true;
          await writeExamples(current,preview.examples);
        }
        if (preview?.originsChanged) {
          changed = true;
          await applyOriginChanges(current, preview.origins, corsUpgrade, recoveryId);
        }
        if (updateSettingsNeeded) {
          changed = true;
          await updateSettings(current, config);
        }
        if (operation === 'stage') {
          const result = await stageDeployment(current, { config, signal, fallbackApiKey:fallbackKey || undefined, smokeCheck: smokeProject });
          job.stagedVersion = result.id; job.verification = result.verification; job.status = 'checked';
          emit(job, 'done', 'Version preview verified. Use Promote to send it live.');
          return;
        }
        const publishOnly = operation === 'kv-rollback' || (Boolean(preview) && !preview.originsChanged && !preview.actionsChanged && !preview.examplesChanged && !updateSettingsNeeded);
        const publish = current.knowledgeMode === 'kv' && (['publish-kv','kv-rollback'].includes(operation) || preview?.faq.changed || preview?.instructions.changed);
        if (publish) {
          await managedPreflight(current, signal);
          changed = true;
          const publication = await publishKnowledge({ ...current, faq: config.faq, instructions: config.instructions }, {
            signal, logger: message => emit(job, 'kv', message), verifyExpandedRuntime,
            ...(operation === 'kv-rollback' ? { revision: payload.versionId, expectedActive: payload.expectedActive } : {})
          });
          if (operation === 'kv-rollback' && publication?.knowledge) {
            await writeKnowledge(current, publication.knowledge);
            await saveSections(current, null);
          }
          if (publishOnly) {
            const endpoint = await getWorkerFrontendEndpoint(current);
            job.url = new URL(endpoint).origin; job.chatUrl = endpoint;
            job.status = restore ? 'restored' : 'updated';
            job.secretStatus = 'preserved';
            if (publication?.revision) {
              try {
                const action = config.checkAction ? buildActionTest(config.actions, config.actionMessage) : undefined;
                const check = await smokeProject(job.url, { business: config.business, origins: config.origins,
                  chat: config.checkProvider || config.provider === 'mock' || Boolean(action), action,
                  actionConfigured: (config.actions ?? []).length > 0, actionSupported: config.provider !== 'mock', knowledgeRevision: publication.revision });
                job.verification = check.verification;
                job.readiness = check.verification?.health && check.verification?.cors && check.verification?.chat &&
                  check.verification?.action !== false ? 'ready' : 'verification incomplete';
              } catch (error) {
                job.verification = error.verification;
                job.status = restore ? 'restored' : 'updated';
                job.partial = false;
                job.readiness = 'verification incomplete';
                job.error = 'KV knowledge publication succeeded and Cloudflare confirmed the revision, but post-publication verification is incomplete. ' + error.message;
                emit(job, 'warning', job.error);
                return;
              }
            }
            emit(job, 'done', 'KV knowledge published. Edge propagation may continue.');
            return;
          }
        }
        signal.throwIfAborted();
        changed = true;
        const result = await deployProject(config, { apiKey:key, preserveSecret:!key&&!process.env.FALCO_PROVIDER_API_KEY,
          fallbackApiKey:fallbackKey || undefined, preserveFallbackSecret:!fallbackKey,
          requireExisting:true, projectLocked:true, signal,
          logger: message => emit(job, 'cloudflare', String(message).slice(0, 200)) });
        await finishDeployment(job, config, result);
      });
    } catch (error) {
      job.status = signal.aborted ? 'cancelled' : changed ? 'partial' : 'failed';
      job.partial = changed;
      job.verification ??= error.verification;
      job.error = String(error.message || 'Unexpected failure') + (changed ? (job.backupId ? ' Check live Cloudflare state and the saved content snapshot before retrying.' : ' Check live Cloudflare state and the local project before retrying.') : '');
      emit(job, changed ? 'warning' : 'error', job.error);
    } finally { payload.apiKey=''; payload.fallbackApiKey=''; await closeJob(job); }
  }

  async function startJob(job, c, apiKey, fallbackApiKey, fallbackPrecheck, signal) {
    try {
      job.status = 'working';
      signal.throwIfAborted();
      emit(job, 'prepare', 'Validating configuration and local project directory');
      if (fallbackPrecheck && c.fallbackEnabled) {
        emit(job, 'verify', 'Validating the fallback provider independently with one authorized request');
        await providerTest({ provider:c.fallbackProvider, model:c.fallbackModel,
          apiKey:fallbackApiKey || process.env.FALCO_FALLBACK_API_KEY, actionMode:(c.actions??[]).length>0 });
      }
      if (job.mode === 'deploy') {
        if (!/^[a-f0-9]{32}$/i.test(c.accountId || '')) throw new Error('Deployment blocked: no explicit Cloudflare account was selected. Choose the target account in Create and retry.');
        const verifiedSession = await sessionFor(c, { signal });
        if (!verifiedSession?.accountId || verifiedSession.accountId.toLowerCase() !== c.accountId.toLowerCase()) {
          throw new Error('Cloudflare account verification mismatch. The selected account does not match the account resolved by Wrangler. Deployment was blocked before project generation.');
        }
        emit(job, 'preflight', `Verified the selected Cloudflare account ${c.accountId.slice(0,6)}…${c.accountId.slice(-4)}. Deployment target is pinned.`);
      } else if (c.authProfile) await sessionFor(c, { signal });
      const generated = await generateProject(c);
      c = generated.config ?? c;
      job.historyEnabled = c.historyEnabled === true;
      job.authProfile = c.authProfile || ''; job.accountId = c.accountId;
      job.backupId = generated.backupId ?? null;
      emit(job, 'generate', `Generated ${generated.files?.length ?? 12} managed project files`);
      if (job.mode === 'generate') {
        job.status = 'generated';
        emit(job, 'done', 'Files generated successfully. Cloudflare was not changed.');
        return;
      }
      emit(job, 'cloudflare', 'Checking Cloudflare authentication and remote name');
      signal.throwIfAborted();
      const result = await deployProject(c, {
        logger: message => emit(job, 'cloudflare', String(message).slice(0, 200)),
        apiKey, fallbackApiKey, signal, preserveSecret:Boolean(generated.exists)&&!apiKey&&!process.env.FALCO_PROVIDER_API_KEY,
        preserveFallbackSecret:Boolean(generated.exists)&&!fallbackApiKey&&!process.env.FALCO_FALLBACK_API_KEY,
      });
      await finishDeployment(job, c, result);
    } catch (err) {
      job.status = signal.aborted ? 'cancelled' : 'failed';
      job.error = err.message || 'Unexpected failure';
      emit(job, 'error', job.error);
    } finally {
      apiKey=''; fallbackApiKey='';
      await closeJob(job);
    }
  }

  let copilotProtocolPromise;
  async function getCopilotActionProtocol() {
    if (!copilotProtocolPromise) {
      const fetcher = copilotProtocolFetcher ?? runner.copilotProtocolFetcher;
      copilotProtocolPromise = fetcher ? detectActionProtocol(COPILOT_CHAT_ENDPOINT, { fetcher }) : Promise.resolve(2);
    }
    return copilotProtocolPromise;
  }

  const server = http.createServer(async (req, res) => {
    const authority = req.headers.host || '';
    const listenPort = server.address()?.port || port;
    if (authority !== `127.0.0.1:${listenPort}` && authority !== `localhost:${listenPort}`) {
      json(res, 403, { error: 'Host not allowed. Use the local Falco Studio address.' }); return;
    }
    const u = new URL(req.url, `http://127.0.0.1:${listenPort}`);
    const route = u.pathname;
    if (req.method === 'POST') {
      const validOrigin = !req.headers.origin || [`http://127.0.0.1:${listenPort}`, `http://localhost:${listenPort}`].includes(req.headers.origin);
      if (!validOrigin || req.headers['x-falco-local-token'] !== secretToken) {
        json(res, 403, { error: 'Local request rejected. Reload Falco Studio and retry.' }); return;
      }
    }
    try {
      await testLab.initialize();
      // The studio-wide guard also covers account changes, imports, cloning and legacy deploy routes.
      if (req.method === 'POST' && !route.startsWith('/api/test-lab/') && !['/api/studio/session','/api/studio/reopen'].includes(route) &&
          !/^\/api\/jobs\/[0-9a-f-]{36}\/cancel$/.test(route)) testLab.assertIdle();
      if (route === '/api/test-lab/status' && req.method === 'GET') {json(res,200,await testLab.status());return;}
      const labEligibility = route.match(/^\/api\/test-lab\/projects\/([a-z0-9-]+)\/eligibility$/);
      if (labEligibility && req.method === 'GET') {
        const project = await readProject(root,labEligibility[1]);
        try {
          testLab.assertIdle();
          if (activeJobs.size || activeCloudMutation || authWork) throw new Error('Finish the current operation.');
          if (!project.accountId || project.name === 'falco-test-lab') throw new Error('Select a verified managed Worker. The legacy falco-test-lab Worker is excluded.');
          const live = await inspectedReader(project);
          if (!live.remote?.fingerprint) throw new Error('Production identity could not be verified.');
          await prepareTestSource(project);
          await testLab.checkRouting(project);
          json(res,200,{eligible:true,revision:project.revision});
        } catch (error) {json(res,200,{eligible:false,reason:error.message});}
        return;
      }
      const labSession = route.match(/^\/api\/test-lab\/sessions\/([a-f0-9-]{36})(?:\/(chat|inspector|demo-api\/(?:records|tickets)(?:\/[a-zA-Z0-9_-]{1,40})?|end|cleanup))?$/);
      if ((route === '/api/test-lab/start' || (labSession && ['end','cleanup'].includes(labSession[2]))) && req.method === 'POST') {
        if (activeJobs.size || activeCloudMutation || authWork) throw Object.assign(new Error('Finish the current Factory operation.'),{httpStatus:409});
        const input = await receiveJson(req);
        if (activeJobs.size || activeCloudMutation || authWork) throw Object.assign(new Error('Finish the current Factory operation.'),{httpStatus:409});
        activeCloudMutation = true;
        try {
          let target;
          if (route === '/api/test-lab/start') {
            testLab.assertIdle();
            target = await readProject(root,input.folder);
            // Inspect live content again at launch; do not rely on an earlier browser eligibility result.
            await inspectedReader(target);
          } else {
            target = await testLab.state(labSession[1]);
            if (input.confirmation !== target.previewName) throw new Error('Confirm the exact session Preview name before cleanup.');
            target = {...target,name:target.workerName,output:path.join(root,'.generated',target.folder)};
          }
          const job = {id:randomUUID(),operation:route === '/api/test-lab/start' ? 'test-lab-start' : 'test-lab-end',
            mode:'test-lab',status:'queued',name:target.name,accountId:target.accountId,authProfile:target.authProfile,
            output:target.output,events:[],createdAt:new Date().toISOString()};
          const signal = startTrackedJob(job);
          const work = (async () => {
            try {
              const options = {signal,logger:(stage,message) => emit(job,stage,message)};
              if (job.operation === 'test-lab-start') await testLab.start(input,options);
              else await testLab.end(labSession[1],options);
              job.status='ready'; emit(job,'done','Test Lab operation verified.');
            } catch (error) {job.status='failed';job.error=error.message;emit(job,'error',error.message);}
            finally {input.apiKey='';await closeJob(job);}
          })();
          runningOperations.add(work); void work.finally(() => runningOperations.delete(work));
          json(res,202,{job:safeJob(job)});return;
        } finally {activeCloudMutation=false;}
      }
      if (labSession) {
        const [,id,tool] = labSession;
        if (req.method === 'GET' && !tool) {json(res,200,{session:await testLab.state(id)});return;}
        if (req.method === 'GET' && tool === 'inspector') {json(res,200,{records:await testLab.inspector(id)});return;}
        if (req.method === 'POST' && tool === 'chat') {json(res,200,await testLab.chat(id,await receiveJson(req)));return;}
        if (tool?.startsWith('demo-api/') && ['GET','POST','PATCH','DELETE'].includes(req.method)) {
          // Reads also carry the local token: this endpoint executes a registered action.
          if (req.headers['x-falco-local-token'] !== secretToken) {json(res,403,{error:'Local request rejected.'});return;}
          const [,resource,recordId] = tool.split('/');
          const payload = ['POST','PATCH'].includes(req.method) ? await receiveJson(req) : undefined;
          const response = await testLab.demoApi(id,{method:req.method,resource,recordId,query:Object.fromEntries(u.searchParams),payload,
            requestId:req.headers['x-falco-action-request-id'],actionId:req.headers['x-falco-action-id']});
          json(res,response.status,response.body);return;
        }
      }
      if (req.method === 'GET' && route === '/api/bootstrap') {
        json(res, 200, { studio:'falco-factory', workspaceId, token: secretToken, version: VERSION, port: listenPort, exitOnBrowserClose: Boolean(lifecycle) }); return;
      }
      if (req.method === 'POST' && route === '/api/copilot/chat') {
        const input = await receiveJson(req, 16_384);
        const allowedKeys = ['message','history','actionProtocol','turnstileToken','actionResult'];
        if (!isPlainCopilotObject(input) || Object.keys(input).some(key => !allowedKeys.includes(key)) ||
            typeof input.message !== 'string' || !input.message.trim() || input.message.length > 2000 ||
            ![2,3].includes(input.actionProtocol) ||
            (input.history !== undefined && (!Array.isArray(input.history) || input.history.length > 8 ||
              input.history.some(item => !isPlainCopilotObject(item) || Object.keys(item).some(key => !['role','content'].includes(key)) ||
                !['user','assistant'].includes(item.role) || typeof item.content !== 'string' || !item.content.trim() || item.content.length > 1000))) ||
            (input.turnstileToken !== undefined && (typeof input.turnstileToken !== 'string' || input.turnstileToken.length > 2048))) {
          json(res, 400, { error:'invalid_chat_payload', message:'Falco Studio received an invalid Copilot chat request.' }); return;
        }
        let actionResult;
        if (input.actionResult !== undefined) {
          actionResult = validateCopilotActionResult(input.actionResult, COPILOT_ACTIONS);
          if (!actionResult) { json(res, 400, { error:'invalid_action_result', message:'The reported Studio action result did not match the registered action.' }); return; }
        }
        const workerProtocol = await getCopilotActionProtocol();
        const actionProtocol = input.actionProtocol === 3 && workerProtocol === 3 ? 3 : 2;
        const payload = {
          message:input.message.trim(),
          history:(input.history || []).map(item => ({ role:item.role, content:item.content.trim() })),
          actionProtocol,
          ...(input.turnstileToken ? { turnstileToken:input.turnstileToken } : {}),
          ...(actionResult ? { actionResult } : {})
        };
        let upstream, body;
        try {
          // Fixed public endpoint; no model-supplied URL, headers, method or credentials.
          // No Origin header is sent: this is a server-to-server request, so browser CORS is not involved.
          upstream = await (runner.chatFetch || fetch)(COPILOT_CHAT_ENDPOINT, {
            method:'POST', headers:{ 'Content-Type':'application/json', Accept:'application/json' },
            body:JSON.stringify(payload), redirect:'error', signal:AbortSignal.timeout(28000)
          });
          body = await readBoundedJsonResponse(upstream);
        } catch {
          json(res, 502, { error:'copilot_unavailable', message:'Falco Studio could not reach the Copilot Worker. Check the connection and try again.' }); return;
        }
        if (!upstream.ok) {
          const code = typeof body?.error === 'string' && /^[a-z][a-z0-9_]{1,47}$/.test(body.error) ? body.error : 'copilot_error';
          const safe = {
            error:code,
            message:safeCopilotText(body?.message, 240) || 'Falco Studio Copilot could not complete the request.'
          };
          if (validCopilotRequestId(body?.requestId)) safe.requestId = body.requestId;
          if (Number.isInteger(body?.providerStatus) && body.providerStatus >= 100 && body.providerStatus <= 599) safe.providerStatus = body.providerStatus;
          if (typeof body?.retryable === 'boolean') safe.retryable = body.retryable;
          if (Number.isInteger(body?.retryAfterSeconds) && body.retryAfterSeconds >= 1 && body.retryAfterSeconds <= 120) safe.retryAfterSeconds = body.retryAfterSeconds;
          json(res, upstream.status >= 400 && upstream.status <= 599 ? upstream.status : 502, safe); return;
        }
        if (!isPlainCopilotObject(body) || typeof body.reply !== 'string' || !body.reply.trim() || body.reply.length > 4000) {
          json(res, 502, { error:'invalid_response', message:'Falco Studio Copilot returned an invalid response.' }); return;
        }
        const safe = { reply:body.reply.slice(0,4000) };
        if (body.action !== undefined) {
          const action = validateCopilotAction(body.action, COPILOT_ACTIONS);
          const spec = action && COPILOT_ACTIONS.find(item => item.id === action.id);
          let definition;
          try { definition = normalizeCopilotActions([body.actionDefinition])[0]; } catch { definition = null; }
          if (!action || !spec || !isInteractiveCopilotAction(spec) || !validCopilotRequestId(body.actionRequestId) ||
              JSON.stringify(definition) !== JSON.stringify(spec)) {
            json(res, 502, { error:'invalid_action_proposal', message:'The Copilot proposed an action that does not match the registered Studio action contract.' }); return;
          }
          safe.action = action;
          safe.actionRequestId = body.actionRequestId;
          safe.actionDefinition = spec;
        }
        json(res, 200, safe); return;
      }
      if (req.method === 'POST' && route === '/api/studio/reopen') {
        if (closePromise || lifecycle?.reopen() === false) { json(res, 503, { error:'Studio is shutting down.' }); return; }
        json(res, 200, { reopened:true }); return;
      }
      if (req.method === 'POST' && route === '/api/studio/session') {
        if (!lifecycle) { json(res, 409, { error: 'Browser-managed shutdown is disabled for this session.' }); return; }
        if (closePromise) { json(res, 409, { error: 'Studio is shutting down.' }); return; }
        lifecycle.connect(res); return;
      }
      if (req.method === 'GET' && route === '/api/connections/status') {
        const status = runner.connectionStatus ? await runner.connectionStatus() : await wranglerStatus(root);
        json(res, 200, { ...status, operation: authOperation }); return;
      }
      if (req.method === 'GET' && route === '/api/connections') {
        const projects = await listProjects(root);
        const items = await connections.list();
        json(res, 200, { connections: items.map(item => ({ ...item,
          projects: projects.filter(p => (p.authProfile ?? '') === item.authProfile).map(p => ({ name: p.name, folder: p.folder, accountId: p.accountId }))
        })), operation: authOperation }); return;
      }
      if (req.method === 'GET' && route === '/api/connections/operation') {
        json(res, 200, { operation: authOperation }); return;
      }
      if (req.method === 'POST' && route === '/api/connections/cancel') {
        authControl?.abort();
        json(res, 200, { cancelling: Boolean(authWork) }); return;
      }
      if (req.method === 'POST' && route === '/api/connections/verify') {
        const input = await receiveJson(req);
        const profile = validateAuthProfile(input.authProfile ?? '');
        if (input.accountId && !/^[a-f0-9]{32}$/i.test(input.accountId)) throw new Error('Invalid Account ID.');
        if (authWork) throw new Error('Wait for authentication to finish before verifying connections.');
        json(res, 200, await connections.verify(profile, input.accountId || '')); return;
      }
      if (req.method === 'POST' && route === '/api/connections/save') {
        const input = await receiveJson(req);
        await workspaceMutation(() => connections.save(input));
        json(res, 200, { saved: true }); return;
      }
      if (req.method === 'POST' && route === '/api/connections/authenticate') {
        const input = await receiveJson(req);
        const profile = validateAuthProfile(input.authProfile ?? '');
        if (authWork || activeJobs.size || activeCloudMutation) throw Object.assign(new Error('Finish the current operation before authenticating.'), { httpStatus: 409 });
        activeCloudMutation = true;
        try {
          if (input.newConnection && !profile.startsWith('falco-')) throw new Error('New Falco profiles must begin with falco-.');
          if (input.newConnection && (await connections.list()).some(c => c.authProfile.toLowerCase() === profile.toLowerCase())) throw new Error('This profile already exists. Use its Reauthenticate action or choose a different profile name.');
          authControl = new AbortController();
          const operation = authOperation = { id: randomUUID(), authProfile: profile, status: 'working',
            message: 'Approve Cloudflare authorization in your browser. If it did not open, cancel and retry after checking your default browser and localhost access.' };
          // Never stream raw OAuth output, callback URLs, credentials, or process errors to Studio.
          authWork = (async () => {
            try {
              const verified = await connections.authenticate({ authProfile: profile, name: input.name, signal: authControl.signal });
              const inaccessible = (await listProjects(root)).filter(p => (p.authProfile || '') === profile && p.accountId &&
                !verified.accounts.some(a => a.id.toLowerCase() === p.accountId.toLowerCase()));
              operation.status = 'connected'; operation.message = 'Connection verified with secure OS credential storage.';
              if (inaccessible.length) operation.message += ' Account access is missing for: ' + inaccessible.map(p => p.name).join(', ') + '. Assignments were retained. Reauthorize those accounts or explicitly change each project connection.';
            } catch (error) {
              operation.status = authControl.signal.aborted ? 'cancelled' : 'failed';
              operation.message = /^(Authentication|Secure storage|Environment credentials|Enter a connection name|This project is locked)/.test(error.message)
                ? error.message : 'Authentication failed. Check the browser, OS credential storage, and bundled Wrangler installation, then retry.';
            } finally { authWork = null; authControl = null; }
          })();
          json(res, 202, { operation });
        } finally { activeCloudMutation = false; }
        return;
      }
      if (req.method === 'GET' && route === '/api/cloudflare') {
        const requestedAccount = u.searchParams.get('accountId') || '';
        if (requestedAccount && !/^[a-f0-9]{32}$/i.test(requestedAccount)) {
          json(res, 400, { connected: false, error: 'Account ID must be 32 hexadecimal characters.', accounts: [] }); return;
        }
        const diagnostics = await (runner.authDiagnostics || getCloudflareAuthDiagnostics)({
          ...profileFrom({ authProfile: u.searchParams.get('authProfile') || '' }),
          accountId: requestedAccount || (!u.searchParams.get('authProfile') ? process.env.CLOUDFLARE_ACCOUNT_ID : '') || undefined
        });
        // The diagnostics object is explicitly allowlisted and never contains Wrangler's token or raw output.
        json(res, 200, diagnostics);
        return;
      }
      if (req.method === 'GET' && route === '/api/projects') {
        json(res, 200, { projects: await listProjects(root,{onIntegrityIssue:error => testLab.emergency(
          'Test Lab template marker found in production fields: ' + error.testLabFields.join(', '),
          {workerName:error.testLabWorker,accountId:error.testLabAccount})}) }); return;
      }
      if (req.method === 'GET' && route === '/api/cloudflare/workers/inspect') {
        const accountId = u.searchParams.get('accountId') || '';
        const name = u.searchParams.get('name') || '';
        const selectedProfile = profileFrom({ authProfile: u.searchParams.get('authProfile') || '' });
        if (!/^[a-f0-9]{32}$/i.test(accountId) || !/^falco-[a-z0-9](?:[a-z0-9-]{0,55}[a-z0-9])?$/.test(name)) {
          json(res, 400, { error: 'Select a valid Falco Worker and Cloudflare account.' }); return;
        }
        const details = await inspectWorker({ accountId, name, ...selectedProfile });
        if (!details || details.accountId?.toLowerCase() !== accountId.toLowerCase() || details.name !== name) {
          throw new Error('Cloudflare returned details for a different Worker or account.');
        }
        json(res, 200, details); return;
      }
      if (req.method === 'GET' && route === '/api/cloudflare/workers') {
        // Read-only Cloudflare discovery. Only public Worker metadata crosses to the UI.
        const accountId = u.searchParams.get('accountId') || '';
        if (accountId && !/^[a-f0-9]{32}$/i.test(accountId)) {
          json(res, 400, { error: 'Account ID must be 32 hexadecimal characters.' }); return;
        }
        const selectedProfile = profileFrom({ authProfile: u.searchParams.get('authProfile') || '' });
        const discovered = await cloudWorkers({ accountId, ...selectedProfile });
        if (!/^[a-f0-9]{32}$/i.test(discovered.accountId || '') || !Array.isArray(discovered.workers)) {
          throw new Error('Cloudflare Worker discovery returned invalid data.');
        }
        if (discovered.inventoryComplete === false) throw new Error('Cloudflare Worker inventory is incomplete. Local cleanup is disabled.');
        const local = await listProjects(root);
        json(res, 200, { accountId: discovered.accountId,
          workers: mergeRemoteWithLocal(discovered.workers, local, discovered.accountId, selectedProfile.authProfile || ''),
          staleLocalProjects: findStaleLocalFalcoProjects(discovered.workers, local, discovered.accountId),
          inventoryComplete: true,
          checkedAt: new Date().toISOString() });
        return;
      }
      if (req.method === 'POST' && route === '/api/cloudflare/workers/prune-local') {
        if (activeJobs.size || activeCloudMutation || authWork) { json(res, 409, { error: 'Finish the current Factory operation before removing local projects.' }); return; }
        const input = await receiveJson(req);
        if (!/^[a-f0-9]{32}$/i.test(input.accountId || '') || input.acknowledge !== 'DELETE LOCAL PROJECTS' ||
            !Array.isArray(input.projects) || input.projects.length < 1 || input.projects.length > 100) {
          json(res, 400, { error: 'Confirm local cleanup and provide the selected project list.' }); return;
        }
        const requested = input.projects.map(item => ({ folder: item?.folder, name: item?.name }));
        if (requested.some(item => typeof item.folder !== 'string' || !/^[a-z][a-z0-9-]{1,61}[a-z0-9]$/.test(item.folder) ||
            typeof item.name !== 'string' || !/^falco-[a-z0-9-]{1,62}$/.test(item.name)) ||
            new Set(requested.map(item => item.folder)).size !== requested.length) {
          json(res, 400, { error: 'The local project selection is invalid.' }); return;
        }
        activeCloudMutation = true;
        try {
          // Re-discover immediately before deletion. A stale UI list is never enough
          // to delete local data if the Worker has reappeared or discovery is partial.
          const inventory = await cloudWorkers({ accountId: input.accountId, ...profileFrom(input) });
          if (inventory.accountId?.toLowerCase() !== input.accountId.toLowerCase() || !Array.isArray(inventory.workers) || inventory.inventoryComplete === false) {
            throw Object.assign(new Error('Cloudflare inventory could not be verified completely. No local projects were deleted.'), { httpStatus: 409 });
          }
          const local = await listProjects(root);
          const stale = findStaleLocalFalcoProjects(inventory.workers, local, inventory.accountId);
          const staleByFolder = new Map(stale.map(item => [item.folder, item]));
          const confirmed = requested.map(item => staleByFolder.get(item.folder));
          if (confirmed.some((item, index) => !item || item.name !== requested[index].name)) {
            throw Object.assign(new Error('The local project list changed or a Worker is present again. Refresh the account; nothing was deleted.'), { httpStatus: 409 });
          }
          const operationRoot = path.join(root, '.falco-operations');
          const operationRootStat = await fs.lstat(operationRoot).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error));
          if (operationRootStat && (!operationRootStat.isDirectory() || operationRootStat.isSymbolicLink())) {
            throw new Error('Unsafe local operation-history directory. Nothing was deleted.');
          }
          const deleted = await deleteLocalFalcoProjects(root, confirmed.map(item => ({ folder: item.folder, name: item.name })), {
            expectedAccountId: inventory.accountId
          });
          const remaining = await listProjects(root);
          if (operationRootStat) {
            for (const name of new Set(deleted.map(item => item.name))) {
              if (!remaining.some(project => project.name === name)) await fs.rm(path.join(operationRoot, name), { recursive: true, force: true });
            }
          }
          json(res, 200, { deleted, accountId: inventory.accountId, remoteResourcesChanged: false });
        } finally { activeCloudMutation = false; }
        return;
      }
      if (req.method === 'POST' && route === '/api/cloudflare/workers/load') {
        if (activeJobs.size || activeCloudMutation) { json(res, 409, { error: 'Finish the ongoing Cloudflare operation first.' }); return; }
        const input = await receiveJson(req);
        if (!/^[a-f0-9]{32}$/i.test(input.accountId || '') || !/^falco-[a-z0-9-]{1,62}$/.test(input.name || '')) {
          json(res, 400, { error: 'Select a valid Falco Worker and Cloudflare account.' }); return;
        }
        const result = await autoLoadWorker({ root, accountId: input.accountId, name: input.name, ...profileFrom(input), discover: cloudWorkers });
        json(res, result.status === 'loaded' ? 200 : 409, result.status === 'loaded' ? result : { ...result, error: result.message });
        return;
      }
      if (req.method === 'POST' && route === '/api/frontend-kit/export') {
        // Export is read-only: no deployment, no secret access and no remote mutations.
        const input = await receiveJson(req);
        const accountId = input?.accountId;
        const name = input?.name;
        if (!/^[a-f0-9]{32}$/i.test(accountId || '') || !/^falco-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name || '') || name.length > 63) {
          json(res, 400, { error: 'Select a valid deployed Falco Worker and Cloudflare account.' }); return;
        }
        const found = await cloudWorkers({ accountId, ...profileFrom(input) });
        if (found.accountId?.toLowerCase() !== accountId.toLowerCase() || !found.workers?.some(w => w.name === name)) {
          json(res, 404, { error: 'Selected Worker is not present in that Cloudflare account. Refresh Workers.' }); return;
        }
        let endpoint;
        if (input.customDomain) {
          const session = await sessionFor({ accountId, ...profileFrom(input) });
          endpoint = await verifyCustomDomain({ name }, input.customDomain, session) + '/chat';
        } else endpoint = await getWorkerFrontendEndpoint({ accountId, name, ...profileFrom(input) });
        const allowedOrigins = await remoteOrigins({ accountId, name, ...profileFrom(input) });
        const actions = await remoteActions({ accountId, name, ...profileFrom(input) });
        if (input.siteOrigin || input.customDomain) {
          if (input.siteOrigin && !allowedOrigins.includes(input.siteOrigin)) throw new Error('The website origin is not in the deployed Worker allowlist.');
          await smokeProject(new URL(endpoint).origin, { origins: input.siteOrigin ? [input.siteOrigin] : allowedOrigins, chat: false });
        }
        const actionProtocol = protocolFetcher ? await detectActionProtocol(endpoint, { fetcher: protocolFetcher }) : 2;
        const kit = await createFrontendKit({ name, endpoint, allowedOrigins, actions, privacy: input.privacy, actionProtocol });
        res.writeHead(200, { 'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${kit.filename}"`,
          'Content-Length': kit.bytes.length, 'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin',
          'Referrer-Policy': 'no-referrer' });
        res.end(kit.bytes); return;
      }
      if (req.method === 'POST' && route === '/api/cloudflare/workers/delete') {
        if (activeJobs.size || activeCloudMutation) { json(res, 409, { error: 'Cannot delete a Worker during another operation.' }); return; }
        const input = await receiveJson(req);
        if (!/^[a-f0-9]{32}$/i.test(input.accountId || '') || !/^falco-[a-z0-9-]{1,62}$/.test(input.name || '')) {
          json(res, 400, { error: 'Select a valid Falco Worker and Cloudflare account.' }); return;
        }
        if (input.confirmation !== input.name || input.acknowledge !== 'DELETE') {
          json(res, 400, { error: 'Deletion requires typing the exact Worker name and confirming DELETE.' }); return;
        }
        // Lock before the async live preflight to prevent deployment/deletion races.
        activeCloudMutation = true;
        try {
          const inventory = await cloudWorkers({ accountId: input.accountId, ...profileFrom(input) });
          if (inventory.accountId?.toLowerCase() !== input.accountId.toLowerCase() ||
              !inventory.workers.some(w => w.name === input.name)) {
            json(res, 404, { error: 'Worker was not found in the selected account. Refresh the list; nothing was deleted.' }); return;
          }
          const result = await removeCloudflareWorker({ accountId: input.accountId, name: input.name, ...profileFrom(input) });
          json(res, 200, result);
        } finally { activeCloudMutation = false; }
        return;
      }
      if (req.method === 'POST' && route === '/api/projects/import') {
        if (activeJobs.size) { json(res, 409, { error: 'Finish the ongoing deployment before importing another project.' }); return; }
        const input = await receiveJson(req);
        const p = await importLocalProject(root, input.sourcePath, {
          expectedName: input.expectedWorker || '', expectedAccountId: input.expectedAccountId || '',
          ...(input.expectedWorker ? { expectedAuthProfile: validateAuthProfile(input.authProfile ?? '') } : {})
        });
        json(res, 201, { project: { name: p.name, folder: p.folder, business: p.business, provider: p.provider } }); return;
      }
      const projectDeleteLocal = route.match(/^\/api\/projects\/([a-z0-9-]+)\/delete-local$/);
      if (req.method === 'POST' && projectDeleteLocal) {
        const input = await receiveJson(req);
        if (input.acknowledge !== 'DELETE LOCAL COPY' || typeof input.name !== 'string' ||
            typeof input.confirmName !== 'string' || input.confirmName !== input.name ||
            typeof input.revision !== 'string' || !/^[a-f0-9]{64}$/.test(input.revision)) {
          json(res, 400, { error: 'Confirm the exact local project name before deletion.' }); return;
        }
        const result = await workspaceMutation(async () => {
          const current = await readProject(root, projectDeleteLocal[1]);
          if (current.name !== input.name || current.revision !== input.revision) {
            throw Object.assign(new Error('The local project changed since the confirmation was opened. Refresh the project list and try again; nothing was deleted.'), { httpStatus: 409 });
          }
          const operationRoot = path.join(root, '.falco-operations');
          const operationRootStat = await fs.lstat(operationRoot).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error));
          if (operationRootStat && (!operationRootStat.isDirectory() || operationRootStat.isSymbolicLink())) {
            throw new Error('Unsafe local operation-history directory. Nothing was deleted.');
          }
          const operationDir = path.join(operationRoot, current.name);
          const operationDirStat = operationRootStat
            ? await fs.lstat(operationDir).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error))
            : null;
          if (operationDirStat && (!operationDirStat.isDirectory() || operationDirStat.isSymbolicLink())) {
            throw new Error('Unsafe local operation-history entry. Nothing was deleted.');
          }
          const [deleted] = await deleteLocalFalcoProjects(root, [{ folder: current.folder, name: current.name }]);
          const remaining = await listProjects(root);
          let operationHistoryRemoved = false;
          let operationHistoryCleanupWarning = false;
          if (!remaining.some(project => project.name === current.name) && operationDirStat) {
            try {
              await fs.rm(operationDir, { recursive: true, force: false });
              operationHistoryRemoved = true;
            } catch { operationHistoryCleanupWarning = true; }
          }
          return { deleted, operationHistoryRemoved, operationHistoryCleanupWarning };
        });
        json(res, 200, { deleted: result.deleted, operationHistoryRemoved: result.operationHistoryRemoved,
          operationHistoryCleanupWarning: result.operationHistoryCleanupWarning,
          remoteResourcesChanged: false, cloudflareWorkerRetained: true });
        return;
      }
      const projectGet = route.match(/^\/api\/projects\/([a-z0-9-]+)$/);
      if (req.method === 'GET' && projectGet) {
        const p = await readProject(root, projectGet[1]);
        await testLab.scan(p);
        json(res, 200, { project: p }); return;
      }
      const projectRefresh = route.match(/^\/api\/projects\/([a-z0-9-]+)\/refresh$/);
      if (req.method === 'POST' && projectRefresh) {
        const project = await workspaceMutation(() => refreshProject(root, projectRefresh[1], {
          reader:inspectedReader
        }));
        json(res, 200, { project }); return;
      }
      const projectConnection = route.match(/^\/api\/projects\/([a-z0-9-]+)\/connection$/);
      if (req.method === 'POST' && projectConnection) {
        const input = await receiveJson(req);
        const project = await workspaceMutation(() => assignProjectConnection(root, projectConnection[1], input, {
          sessionProvider: sessionFor, ...remoteOptions
        }));
        json(res, 200, { project }); return;
      }
      const runtimeStatus = route.match(/^\/api\/projects\/([a-z0-9-]+)\/runtime-status$/);
      if (req.method === 'GET' && runtimeStatus) {
        const project = await readProject(root, runtimeStatus[1]);
        try {
          const plan = await planRuntimeUpgrade(project);
          json(res, 200, { state: plan.needed ? 'upgrade_available' : 'current', files:plan.changes.map(x=>x.file) });
        } catch {
          json(res, 200, { state:'manual_review', files:[], message:'Runtime source differs from the official v1.1 or v1.2 templates. Automatic upgrade disabled.' });
        }
        return;
      }
      const projectVersions = route.match(/^\/api\/projects\/([a-z0-9-]+)\/versions$/);
      if (req.method === 'GET' && projectVersions) {
        const p = await readProject(root, projectVersions[1]);
        json(res, 200, { enabled: p.historyEnabled === true, versions: await listVersions(p) }); return;
      }
      const projectHistory = route.match(/^\/api\/projects\/([a-z0-9-]+)\/history$/);
      if (req.method === 'POST' && projectHistory) {
        const data = await receiveJson(req);
        const current = await readProject(root, projectHistory[1]);
        if (data.revision !== current.revision) throw Object.assign(new Error('Project changed on disk. Reload before changing history settings.'), { httpStatus: 409 });
        const updated = await workspaceMutation(() => withProjectLock(current.output, () => setProjectHistoryEnabled(current, data.enabled)));
        if (data.enabled === false) await fs.rm(path.join(root, '.falco-operations', current.name), { recursive: true, force: true });
        json(res, 200, { project: updated }); return;
      }
      const projectPreview = route.match(/^\/api\/projects\/([a-z0-9-]+)\/preview-update$/);
      if (req.method === 'POST' && projectPreview) {
        const p = await readProject(root, projectPreview[1]);
        const data = await receiveJson(req);
        if (data.revision !== p.revision) { json(res, 409, { error: 'Project changed on disk. Reload before editing.' }); return; }
        json(res, 200, { diff: previewChanges(p, data.sections === undefined ? data : { ...data, ...compileSections(data.sections) }), revision: p.revision }); return;
      }
      const projectTool = route.match(/^\/api\/projects\/([a-z0-9-]+)\/(restore-preview|remote-state|remote-baseline|kv-revisions|architecture|backup|usage|clone|staged|live-endpoint)$/);
      if (projectTool) {
        const [, folder, tool] = projectTool;
        const project = await readProject(root, folder);
        if (tool === 'live-endpoint' && req.method === 'GET') {
          if (!project.accountId) throw new Error('Select the Cloudflare account before opening the deployed Worker.');
          const endpoint = await getWorkerFrontendEndpoint(project);
          if (!validWorkerUrl(new URL(endpoint).origin) || new URL(endpoint).pathname !== '/chat') throw new Error('Unable to verify the deployed Worker URL.');
          json(res, 200, { endpoint }); return;
        }
        if (tool === 'architecture' && req.method === 'GET') { json(res, 200, architecture(project)); return; }
        if (tool === 'backup' && req.method === 'GET') { sendZip(res, project.name + '-backup.zip', await exportProject(project)); return; }
        if (tool === 'staged' && req.method === 'GET') {
          const staged = await fs.readFile(path.join(project.output, '.falco-staged.json'), 'utf8').then(JSON.parse, error => {
            if (error.code !== 'ENOENT') throw error;
            return null;
          });
          json(res, 200, { staged }); return;
        }
        if (tool === 'restore-preview' && req.method === 'POST') {
          const data = await receiveJson(req);
          if (data.revision !== project.revision) throw new Error('Project changed. Reload before restoring.');
          const snapshot = await readVersion(project, data.versionId);
          const { diff } = restoreProposal(project, snapshot, data.full === true);
          json(res, 200, { diff, revision: project.revision }); return;
        }
        if (tool === 'remote-state' && req.method === 'GET') {
          if (!project.accountId) throw new Error('Project has no selected Cloudflare account.');
          json(res, 200, await inspectRemote(project, await sessionFor(project), remoteOptions)); return;
        }
        if (tool === 'remote-baseline' && req.method === 'POST') {
          const data = await receiveJson(req);
          if (data.confirmName !== project.name || data.acknowledge !== 'BASELINE') throw new Error('Confirm the exact Worker and BASELINE.');
          const state = await workspaceMutation(() => withProjectLock(project.output, async () => {
            if (!project.accountId || (await readProject(root, folder)).revision !== data.revision) throw new Error('Project changed. Reload and review the remote state again.');
            const remote = await inspectRemote(project, await sessionFor(project), remoteOptions);
            if (!remote.current || remote.fingerprint !== data.fingerprint) throw new Error('Cloudflare changed since review. Review the remote state again.');
            if (remote.current.versions.length !== 1 || remote.current.versions[0].percentage !== 100) {
              throw new Error('Finish the active Cloudflare traffic split before accepting a Factory baseline.');
            }
            if (remote.status !== 'clean') await saveRemote(project, { detail: remote.current, fingerprint: remote.fingerprint }, { fromFactory: false });
            return { status: 'clean', current: remote.current };
          }));
          json(res, 200, state); return;
        }
        if (tool === 'kv-revisions' && req.method === 'GET') {
          if (project.knowledgeMode !== 'kv') throw new Error('This Worker uses Embedded knowledge.');
          json(res, 200, await kvStatus(project)); return;
        }
        if (tool === 'usage' && req.method === 'POST') {
          const data = await receiveJson(req);
          if (typeof data.key !== 'string' || data.key.length < 32 || data.key.length > 1024 || /[\r\n]/.test(data.key)) throw new Error('Enter the Worker operations key.');
          const endpoint = await getWorkerFrontendEndpoint(project);
          const url = new URL(endpoint).origin;
          if (!validWorkerUrl(url)) throw new Error('Unable to verify Worker operations URL.');
          const response = await fetch(url + '/operations', { headers: { Authorization: 'Bearer ' + data.key },
            signal: AbortSignal.timeout(10000), redirect: 'error' });
          if (!response.ok) throw new Error('Worker usage unavailable (HTTP ' + response.status + '). Check the budget deployment and operations key.');
          json(res, 200, await response.json()); return;
        }
        if (tool === 'clone' && req.method === 'POST') {
          const data = await receiveJson(req);
          const cloneSuffix = typeof data.name === 'string' ? data.name.trim().replace(/^(?:falco-)+/i, '') : '';
          const cloneName = 'falco-' + cloneSuffix;
          if (cloneName === project.name) throw new Error('The clone must have a distinct Worker name.');
          const output = await workspaceMutation(async () => {
            const config = normalizeConfig({ name: cloneName, business: data.business, origins: data.origins ?? project.origins,
              provider: project.provider === 'mock' ? 'anthropic' : project.provider, model: project.provider === 'mock' ? undefined : project.model, 'knowledge-mode': project.knowledgeMode,
              'rate-limit': String(project.rateLimit), 'mock-reply': project.mockReply }, root);
            Object.assign(config, { accountId: null, faq: project.faq, instructions: project.instructions,
              actions: project.actions, examples:project.examples, budget: project.budget, observability: project.observability, sections: project.sections });
            return generateProject(config);
          });
          json(res, 201, { name: cloneName, output: output.config.output }); return;
        }
      }
      if (req.method === 'POST' && route === '/api/actions/validate') {
        const input = await receiveJson(req);
        const actions = normalizeClientActions(input.actions);
        let simulation = null;
        if (input.simulate && actions.length) {
          const action = { id: actions[0].id, params: sampleParameters(actions[0]) };
          const options = {requestId:randomUUID(),confirmed:true};
          const missingHandler = await createActionController(actions).dispatch(action,options);
          const withLocalHandler = await createActionController(actions, { [action.id]: () => ({ok:true}) }).dispatch(action,options);
          simulation = { action, missingHandler, withLocalHandler };
        }
        json(res, 200, { actions, simulation }); return;
      }
      if (req.method === 'GET' && route === '/api/verticals') { json(res, 200, { verticals }); return; }
      if (req.method === 'GET' && route === '/api/operations') {
        json(res, 200, { operations: await operations(root, u.searchParams.get('name')) }); return;
      }
      if (req.method === 'POST' && route === '/api/provider-models') {
        const data = await receiveJson(req);
        const apiKey = data.useTestLabKey === true ? process.env.FALCO_TEST_LAB_API_KEY : data.apiKey;
        if (data.useTestLabKey === true && !apiKey) throw new Error('No FALCO_TEST_LAB_API_KEY is configured for this Studio process.');
        let catalog;
        try { catalog = await listProviderModels({ provider: data.provider, apiKey }); }
        finally { data.apiKey = ''; }
        // The key is request-scoped only: it is never written to disk, returned, or logged.
        json(res, 200, catalog); return;
      }
      if (req.method === 'POST' && route === '/api/provider-token-count') {
        const data = await receiveJson(req, 4_000_000);
        let result;
        try { result = await providerTokenCounter(data); }
        finally { if (data && typeof data === 'object') { data.apiKey = ''; data.content = ''; data.actions = []; } }
        json(res, 200, result); return;
      }
      if (req.method === 'POST' && route === '/api/provider-check') {
        const data = await receiveJson(req);
        if (data.authorize !== true) throw new Error('Confirm one bounded provider request.');
        let checked;
        try { checked = await workspaceMutation(() => providerTest(data)); }
        finally { data.apiKey = ''; }
        json(res, 200, checked); return;
      }
      if (req.method === 'GET' && route === '/api/example/workspace') {
        const base = path.join(ROOT, 'examples/workspace-assistant');
        const [faq, instructions, actionsText] = await Promise.all([
          fs.readFile(path.join(base, 'faq.md'), 'utf8'),
          fs.readFile(path.join(base, 'instructions.md'), 'utf8'),
          fs.readFile(path.join(base, 'actions.json'), 'utf8')
        ]);
        const actions = normalizeClientActions(JSON.parse(actionsText));
        json(res, 200, { business: 'Example Workspace', name: 'falco-example-workspace', provider: 'anthropic', origin: 'http://localhost:3000', origins: ['http://localhost:3000'], knowledgeMode:'embedded', faq, instructions, actions });
        return;
      }
      if (req.method === 'POST' && route === '/api/preview') {
        const data = await receiveJson(req);
        const c = configFromForm(data, { root });
        if (data.sections !== undefined) Object.assign(c, compileSections(data.sections));
        const result = await generateProject({ ...c, dryRun: true, force: true });
        const effective = result.config ?? c;
        json(res, 200, { valid: true, name: c.name, business: c.business, output: c.output, files: result.files, localExists: Boolean(result.exists), forceRequired: Boolean(result.exists) && !c.force, provider: effective.provider, origin: effective.origin, origins: effective.origins, actions: effective.actions, knowledgeMode: effective.knowledgeMode, diff: result.diff });
        return;
      }
      if (req.method === 'POST' && route === '/api/jobs') {
        const data = await receiveJson(req);
        const selected = await workspaceMutation(async () => {
          if (managedOperations.has(data.mode)) {
            const project = await readProject(root, data.folder);
            if (data.revision !== project.revision) throw Object.assign(new Error('Project changed on disk. Reload before editing.'), { httpStatus: 409 });
            if (mustConfirmName.has(data.mode) && data.confirmName !== project.name) throw new Error('Type the exact Worker name to confirm.');
            if (data.mode === 'update') {
              const changes = data.sections === undefined ? data : { ...data, ...compileSections(data.sections) };
              const diff = previewChanges(project, changes);
              const sectionsChanged = data.sections !== undefined && JSON.stringify(changes.sections) !== JSON.stringify(project.sections);
              if (!diff.changed && !sectionsChanged) throw Object.assign(new Error('No changes found.'), { httpStatus: 409 });
            }
            if (data.mode === 'restore') restoreProposal(project, await readVersion(project, data.versionId), false);
            if (data.mode === 'upgrade-runtime') await planRuntimeUpgrade(project);
            if (data.mode === 'enable-kv') await planKvMigration(project);
            if (['publish-kv','kv-rollback'].includes(data.mode) && project.knowledgeMode !== 'kv') throw new Error('This Worker uses Embedded knowledge.');
            if (data.mode === 'kv-rollback' && !Object.hasOwn(data,'expectedActive')) throw new Error('Review the active KV revision before rollback.');
            if (data.checkAction === true) {
              const actionProvider = data.mode === 'settings' ? settingsProposal(project, data).provider : project.provider;
              if (actionProvider === 'mock') throw new Error('Client Action proposal checks require a live provider: OpenAI, Gemini or Anthropic.');
              buildActionTest(project.actions, data.actionMessage);
            }
            if (data.mode === 'check-provider' && data.checkProvider !== true && data.checkAction !== true && project.provider !== 'mock') {
              throw new Error('Authorize one real provider request before running a live check.');
            }
            if (data.mode === 'settings' || data.mode === 'replace-secret' || data.mode === 'replace-fallback-secret') {
              const changes = data.mode === 'settings' ? settingsProposal(project, data) : project;
              if (data.mode === 'replace-secret' && changes.provider === 'mock') throw new Error('The legacy Mock provider has no API secret to replace.');
              const fallbackKey = typeof data.fallbackApiKey === 'string' ? data.fallbackApiKey.trim() : '';
              if (fallbackKey.length > 1024 || /[\r\n\0]/.test(fallbackKey)) throw new Error('Invalid fallback provider API key format.');
              if (changes.provider !== 'mock' && (data.mode === 'replace-secret' || changes.provider !== project.provider || data.apiKey) && (!data.apiKey || data.precheck !== true)) {
                throw new Error('A replacement key and explicit provider preflight are required.');
              }
              if (changes.provider !== 'mock' && changes.model !== project.model && !data.apiKey && data.checkProvider !== true) {
                throw new Error('Changing the model with the saved credential requires authorizing one live provider request.');
              }
              if (data.mode === 'replace-fallback-secret' && (!project.fallbackEnabled || !fallbackKey || data.fallbackPrecheck !== true)) {
                throw new Error('Replacing the fallback secret requires enabled fallback, a new key and an independent provider preflight.');
              }
              if (data.mode === 'settings') {
                const fallbackTargetChanged = changes.fallbackProvider !== project.fallbackProvider || changes.fallbackModel !== project.fallbackModel;
                if (changes.fallbackEnabled && (!project.fallbackSecretConfigured || fallbackTargetChanged) && !fallbackKey) {
                  throw new Error('Fallback is enabled or changed, but no saved fallback secret is available. Enter the fallback API key.');
                }
                if (fallbackKey && data.fallbackPrecheck !== true) throw new Error('Authorize an independent fallback provider check before saving this credential.');
              }
            }
            if (data.apiKey && !['settings','replace-secret'].includes(data.mode)) throw new Error('A provider key is not accepted for this operation.');
            if (data.fallbackApiKey && !['settings','replace-fallback-secret'].includes(data.mode)) throw new Error('A fallback provider key is not accepted for this operation.');
            const job = { id: randomUUID(), operation: data.mode, mode: 'deploy', status: 'queued',
              name: project.name, authProfile: project.authProfile || '', accountId: project.accountId, business: project.business, output: project.output, historyEnabled: project.historyEnabled === true, events: [], createdAt: new Date().toISOString() };
            return { job, start: signal => startManagedJob(job, data, signal), signal: startTrackedJob(job) };
          }
          const mode = data.mode === 'deploy' ? 'deploy' : data.mode === 'generate' ? 'generate' : null;
          if (!mode) throw new Error('Choose generate or deploy.');
          const c = configFromForm(data, { root, deployRequested: mode === 'deploy' });
          if (data.sections !== undefined) Object.assign(c, compileSections(data.sections));
          const apiKey = typeof data.apiKey === 'string' ? data.apiKey.trim() : '';
          const fallbackApiKey = typeof data.fallbackApiKey === 'string' ? data.fallbackApiKey.trim() : '';
          if (mode === 'deploy' && c.provider !== 'mock' && !apiKey && !process.env.FALCO_PROVIDER_API_KEY) throw new Error('Enter the provider API key or set FALCO_PROVIDER_API_KEY.');
          if (apiKey.length > 1024 || /[\r\n\0]/.test(apiKey)) throw new Error('Invalid provider API key format.');
          if (fallbackApiKey.length > 1024 || /[\r\n\0]/.test(fallbackApiKey)) throw new Error('Invalid fallback provider API key format.');
          if (fallbackApiKey && !c.fallbackEnabled) throw new Error('Enable fallback before supplying a fallback provider key.');
          if (mode === 'deploy' && c.fallbackEnabled && !fallbackApiKey && !process.env.FALCO_FALLBACK_API_KEY) throw new Error('Fallback is enabled. Enter its API key or set FALCO_FALLBACK_API_KEY before deploying.');
          const fallbackPrecheck = data.fallbackPrecheck === true;
          if (fallbackPrecheck && !c.fallbackEnabled) throw new Error('Enable fallback before authorizing its provider check.');
          if (fallbackPrecheck && !fallbackApiKey && !process.env.FALCO_FALLBACK_API_KEY) throw new Error('Enter the fallback API key before authorizing its independent provider check.');
          if (fallbackApiKey && !fallbackPrecheck) throw new Error('Authorize an independent fallback provider check before deploying this credential.');
          if (fallbackApiKey && !['deploy','generate'].includes(mode)) throw new Error('Unexpected fallback provider key.');
          data.apiKey=''; data.fallbackApiKey='';
          const job = { id: randomUUID(), mode, status: 'queued', name: c.name, authProfile: c.authProfile || '', accountId: c.accountId, business: c.business, output: c.output, historyEnabled: c.historyEnabled === true, events: [], createdAt: new Date().toISOString() };
          return { job, start: signal => startJob(job, c, apiKey, fallbackApiKey, fallbackPrecheck, signal), signal: startTrackedJob(job) };
        }, true);
        await storeJob(selected.job);
        json(res, 202, { job: safeJob(selected.job) });
        const work = selected.start(selected.signal);
        runningOperations.add(work);
        void work.finally(() => runningOperations.delete(work));
        return;
      }
      const jobGet = route.match(/^\/api\/jobs\/([0-9a-f-]{36})$/);
      if (req.method === 'GET' && jobGet) {
        const job = jobs.get(jobGet[1]) ?? (await operations(root, u.searchParams.get('name'))).find(record => record.id === jobGet[1]);
        if (!job) { json(res, 404, { error: 'Operation not found.' }); return; }
        json(res, 200, { job: safeJob(job) }); return;
      }
      const jobCancel = route.match(/^\/api\/jobs\/([0-9a-f-]{36})\/cancel$/);
      if (req.method === 'POST' && jobCancel) {
        const active = cancellation.get(jobCancel[1]);
        if (!active) { json(res, 409, { error: 'This operation already finished.' }); return; }
        active.abort();
        json(res, 202, { cancellationRequested: true }); return;
      }
      const chatPost = route.match(/^\/api\/jobs\/([0-9a-f-]{36})\/chat$/);
      const workerChat = route === '/api/cloudflare/workers/chat';
      if (req.method === 'POST' && (chatPost || workerChat)) {
        const request = await receiveJson(req);
        if (typeof request.message !== 'string' || request.message.trim().length < 1 || request.message.length > 2000) throw new Error('Enter a chat message of 1–2,000 characters.');
        let endpoint;
        if (workerChat) {
          if (!/^[a-f0-9]{32}$/i.test(request.accountId || '') || !/^falco-[a-z0-9-]{1,62}$/.test(request.name || '')) throw new Error('Select a valid Falco Worker and Cloudflare account.');
          const inventory = await cloudWorkers({ accountId: request.accountId, ...profileFrom(request) });
          if (inventory.accountId.toLowerCase() !== request.accountId.toLowerCase() || !inventory.workers.some(worker => worker.name === request.name)) {
            json(res, 404, { error: 'Worker not found in the selected Cloudflare account. Refresh Workers.' }); return;
          }
          endpoint = await getWorkerFrontendEndpoint({ accountId: request.accountId, name: request.name, ...profileFrom(request) });
          if (!validWorkerUrl(new URL(endpoint).origin) || new URL(endpoint).pathname !== '/chat') throw new Error('Unable to verify the deployed Worker chat URL.');
        } else {
          const job = jobs.get(chatPost[1]);
          if (!job?.url || !validWorkerUrl(job.url)) { json(res, 404, { error: 'No deployed Worker URL available for this job.' }); return; }
          endpoint = `${job.url}/chat`;
        }
        const response = await (runner.chatFetch || fetch)(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: request.message, history: [], actionProtocol:2 }), redirect: 'error', signal: AbortSignal.timeout(28000) });
        const body = await response.json().catch(() => ({ error: 'invalid_response' }));
        if (!response.ok) {
          const code = typeof body.error === 'string' && /^[a-z_]{2,48}$/.test(body.error) ? body.error : 'worker_error';
          const diagnosticId = typeof body.requestId === 'string' && /^[0-9a-f-]{36}$/i.test(body.requestId) ? body.requestId : null;
          const providerStatus = Number.isInteger(body.providerStatus) ? body.providerStatus : null;
          const explanation = typeof body.message === 'string' && body.message.length < 200 ? body.message : 'Revisa los diagnósticos del Worker.';
          json(res, response.status, { error: `${explanation} (código: ${code}; HTTP ${response.status}${providerStatus ? '; proveedor HTTP '+providerStatus : ''}${diagnosticId ? '; diagnóstico: '+diagnosticId : ''})`, code, requestId:diagnosticId, providerStatus }); return;
        }
        json(res, 200, { reply: String(body.reply || '').slice(0, 4000), ...(body.action ? { action: body.action } : {}) }); return;
      }
      if (['GET', 'HEAD'].includes(req.method) && STUDIO_ASSETS.has(route)) {
        const [file, type] = STUDIO_ASSETS.get(route);
        const content = await fs.readFile(path.join(UI_DIR, file));
        const headers = { 'Content-Type': type,
          'Content-Length': content.byteLength, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': CONTENT_SECURITY_POLICY, 'Referrer-Policy': 'no-referrer' };
        let start = 0, end = content.byteLength - 1, status = 200;
        if (type === 'video/mp4') {
          headers['Accept-Ranges'] = 'bytes';
          if (req.headers.range) {
            const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
            if (match && (match[1] || match[2])) {
              if (match[1]) { start = Number(match[1]); end = match[2] ? Math.min(Number(match[2]), end) : end; }
              else start = Math.max(0, content.byteLength - Number(match[2]));
            }
            if (!match || (!match[1] && !match[2]) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= content.byteLength) {
              res.writeHead(416, { ...headers, 'Content-Length': 0, 'Content-Range': `bytes */${content.byteLength}` }); res.end(); return;
            }
            status = 206;
            headers['Content-Range'] = `bytes ${start}-${end}/${content.byteLength}`;
            headers['Content-Length'] = end - start + 1;
          }
        }
        res.writeHead(status, headers);
        res.end(req.method === 'HEAD' ? undefined : content.subarray(start, end + 1)); return;
      }
      json(res, 404, { error: 'Not found' });
    } catch (err) {
      if (err.testLabFields) await testLab.emergency('Test Lab template marker found in production fields: ' + err.testLabFields.join(', '),
        {workerName:err.testLabWorker,accountId:err.testLabAccount});
      json(res, err.httpStatus || 400, { error: String(err.message || 'Unexpected error').slice(0, 700) });
    }
  });
  function close() {
    if (closePromise) return closePromise;
    lifecycle?.dispose();
    authControl?.abort();
    for (const control of cancellation.values()) control.abort();
    closePromise = Promise.all([...runningOperations, authWork, new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))]);
    return closePromise;
  }
  return { server, jobs, listen: () => new Promise((resolve, reject) => {
    const failed = error => { server.removeListener('listening', listening); reject(error); };
    const listening = () => { server.removeListener('error', failed); lifecycle?.start(); resolve(`http://${host}:${server.address().port}`); };
    server.once('error', failed);
    server.once('listening', listening);
    try { server.listen(port, host); }
    catch (error) { server.removeListener('error', failed); failed(error); }
  }), close };
}
