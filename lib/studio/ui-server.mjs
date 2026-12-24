import {initializeLiveLedger,recordLiveEvent,liveRunSummary} from '../../samy-qa/lib/live-run-ledger.mjs';
import {StringDecoder} from 'node:string_decoder';
import {selectDiagnosticSuite} from '../../samy-qa/lib/live-selection.mjs';
import {saveTelemetryCandidate} from '../projects/observability.mjs';
import {qualificationStatus,countedRerunCandidates,importQualification,recordManual,approveQualification} from '../projects/qualification.mjs';
import {legacyCheckpointArtifactHashes} from '../projects/qualification-checkpoint-compat.mjs';
import {queryTelemetry,observabilitySession,probeObservabilityPermission} from './observability-query.mjs';
import { canonicalWorkerName } from '../shared/worker-names.mjs';
import { createLogTokenStore } from '../cloudflare/log-tokens.mjs';
import {exportWorkerLogs} from './log-export.mjs';
import {normalizeTelemetry} from '../projects/observability.mjs';
import { needsExpandedKvRuntime, needsExpandedActionRuntime } from '../../templates/worker/src/action-contract.mjs';
import { assertExpandedRuntime } from '../runtime/expanded-runtime.mjs';
import http from 'node:http';
import {spawn} from 'node:child_process';
import { createConnectionManager, validateAuthProfile } from '../cloudflare/cloudflare-auth.mjs';
import { assignProjectConnection } from '../cloudflare/project-connection.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { checkKnowledge, publishKv, kvStatus } from '../runtime/knowledge-kv.mjs';
import { planKvMigration, migrateToKv } from '../runtime/kv-migration.mjs';
import { normalizeConfig, VERSION, WRANGLER_VERSION } from '../shared/args.mjs';
import { generate } from '../projects/generate.mjs';
import {normalizeWelcomeMessage} from '../runtime/welcome-message.mjs';
import { deploy, runWrangler, getCloudflareSession, getCloudflareAuthDiagnostics, cfGet, actualWorkerUrl } from '../cloudflare/deploy.mjs';
import { createFrontendKit, detectActionProtocol } from '../runtime/frontend-kit.mjs';
import { getDeployedOrigins } from '../runtime/worker-origins.mjs';
import { getDeployedClientActions } from '../runtime/worker-actions.mjs';
import { prepareActionUpgrade, applyClientActions } from '../runtime/action-updates.mjs';
import { planRuntimeUpgrade, applyRuntimeUpgrade } from '../runtime/runtime-upgrades.mjs';
import { planProviderSharedRepair, applyProviderSharedRepair } from '../providers/provider-runtime-compat.mjs';
import { normalizeExamples, assertExampleBudget, writeExamples } from '../runtime/examples.mjs';
import { normalizeClientActions } from '../runtime/client-actions.mjs';
import { prepareCorsUpgrade, applyOriginChanges } from '../runtime/origin-updates.mjs';
import { readProject, listProjects, previewChanges, makeSnapshot, listVersions, readVersion, asGenerateConfig, importLocalProject, writeKnowledge, setProjectHistoryEnabled, deleteLocalFalcoProjects, saveFrontendSettings } from '../projects/projects.mjs';
import { smoke } from '../shared/smoke.mjs';
import { buildActionTest } from '../projects/verification.mjs';
import { sampleParameters } from '../../templates/worker/src/action-contract.mjs';
import { RUNTIME_VERSION } from '../runtime/runtime-manifest.mjs';
import { assertRemote, inspectRemote, saveRemote, deploymentLedger } from '../cloudflare/remote-state.mjs';
import { recordOperation, operations, readOperationDiagnostics } from '../projects/operation-history.mjs';
import { createCommandDiagnostics, normalizeDiagnostics } from '../shared/diagnostics.mjs';
import { verifyBundle } from '../runtime/bundle-preflight.mjs';
import { recordCopilotLifecycleEvent } from './copilot-telemetry.mjs';
import { normalizeFallbackChainKeys, unchangedFallbackBindings, validateFallbackChainCredentials } from '../shared/fallback-chain.mjs';
import { withProjectLock, assertNoPendingTransaction, atomicJson } from '../projects/project-files.mjs';
import { architecture, compileSections, exportProject, publishVersion, replaceProviderSecret, replaceFallbackSecret, restoreProposal, saveSections, settingsProposal, stageDeployment, updateSettings, verifyCustomDomain } from '../projects/management.mjs';
import { createActionController } from '../../frontend-kit-template/actions/action-controller.js';
import { normalizeActions as normalizeCopilotActions, validateAction as validateCopilotAction,
  validateActionResult as validateCopilotActionResult, interactiveAction as isInteractiveCopilotAction,
  requestIdValid as validCopilotRequestId, plain as isPlainCopilotObject, validValue as validCopilotValue } from '../../frontend-kit-template/actions/action-contract.js';
import { falcoActions } from '../../copilot/actions.manifest.js';
import { COPILOT_CHAT_ENDPOINT } from '../../copilot/config.js';
import { testProvider } from '../providers/provider-check.mjs';
import { listProviderModels } from '../providers/provider-models.mjs';
import { discoverCloudflareWorkers, mergeRemoteWithLocal, findStaleLocalFalcoProjects, inspectCloudflareWorker } from '../cloudflare/cloudflare-workers.mjs';
import { loadExistingFalco, deleteCloudflareFalco } from '../cloudflare/worker-lifecycle.mjs';
import { refreshProject, readDeployedProject } from '../projects/project-refresh.mjs';
import { browserLifecycle } from './browser-lifecycle.mjs';
import { studioWorkspaceId } from './studio-launch.mjs';
import { createTestLab } from '../test-lab/test-lab.mjs';
import { createPreviewAdapter } from '../cloudflare/preview-deploy.mjs';
import { prepareTestSource } from '../test-lab/test-lab-workspace.mjs';
import { buildStudioTestTask,testEnvironment,sanitizeTestOutput,liveCredentialRequirements,createLiveQualificationEnvironment } from '../../samy-qa/lib/studio-test-runner.mjs';
import { formatTapResult,parseTapFailures,tapSummary } from '../../samy-qa/lib/tap-diagnostics.mjs';
import { inspectLiveCheckpoint } from '../../samy-qa/lib/live-checkpoint.mjs';
import { saveLiveResumeProfile,loadLiveResumeProfile } from '../../samy-qa/lib/live-resume-profile.mjs';
import { normalizeLiveDiagnosticEvent } from '../../samy-qa/lib/live-diagnostics.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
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
  ['/lib/shared/fallback-chain.mjs', ['../lib/shared/fallback-chain.mjs', 'application/javascript; charset=utf-8']],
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
  ['/copilot-navigation.js', ['copilot-navigation.js', 'application/javascript; charset=utf-8']],
  ['/action-contract.mjs', ['../templates/worker/src/action-contract.mjs', 'application/javascript; charset=utf-8']],
  ['/examples.mjs', ['../templates/worker/src/examples.mjs', 'application/javascript; charset=utf-8']],
  ['/context-retrieval.mjs', ['../templates/worker/src/context-retrieval.mjs', 'application/javascript; charset=utf-8']],
  ['/action-contract.mjs', ['../templates/worker/src/action-contract.mjs', 'application/javascript; charset=utf-8']],
  ['/app.js', ['app.js', 'application/javascript; charset=utf-8']],
  ['/test-lab.js', ['test-lab.js', 'application/javascript; charset=utf-8']],
  ['/test-lab-actions.js', ['test-lab-actions.js', 'application/javascript; charset=utf-8']],
  ['/actions/action-controller.js', ['../frontend-kit-template/actions/action-controller.js', 'application/javascript; charset=utf-8']],
  ['/actions/action-contract.js', ['../frontend-kit-template/actions/action-contract.js', 'application/javascript; charset=utf-8']],
  ['/connections.js', ['connections.js', 'application/javascript; charset=utf-8']],
  ['/log-access.js', ['log-access.js', 'application/javascript; charset=utf-8']],
  ['/connection-state.js', ['connection-state.js', 'application/javascript; charset=utf-8']],
  ['/sounds.js', ['sounds.js', 'application/javascript; charset=utf-8']],
  ['/intro.js', ['intro.js', 'application/javascript; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/inter.woff2', ['inter.woff2', 'font/woff2']],
  ['/space-grotesk.woff2', ['space-grotesk.woff2', 'font/woff2']],
  ['/favicon.ico', ['assets/favicon.ico', 'image/x-icon']],
  ['/assets/favicon-32.png', ['assets/favicon-32.png', 'image/png']],
  ['/assets/apple-touch-icon.png', ['assets/apple-touch-icon.png', 'image/png']],
  ['/assets/samy-logo.svg', ['assets/samy-logo.svg', 'image/svg+xml']],
  ...['samy', 'falco', 'fox'].flatMap(mark => ['emblem', 'app-icon'].map(kind => [`/assets/${mark}-${kind}.svg`, [`assets/${mark}-${kind}.svg`, 'image/svg+xml']])),
  ['/assets/samy-intro.mp4', ['../assets/brand/samy/samy-intro.mp4', 'video/mp4']],
]);

export function configFromForm(form, { root = ROOT, deployRequested = false } = {}) {
  if (!form || typeof form !== 'object' || Array.isArray(form)) throw new Error('Invalid configuration.');
  const enteredName = typeof form.name === 'string' ? form.name.trim() : '';
  // The falco- or fox- namespace is mandatory. A name without one is a Falco.
  const name = canonicalWorkerName(enteredName);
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
  c.welcomeMessage = normalizeWelcomeMessage(form.welcomeMessage);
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
  c.observability = form.observability;
  if(form.telemetry !== undefined){ c.telemetry=normalizeTelemetry(form.telemetry);c.observability=c.telemetry.profile!=='off';c.specified.push('telemetry','observability'); }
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
  return /(?:bearer\s+\S+|api[_ -]?(?:key|token)|FALCO_OBSERVABILITY_API_TOKEN|secret|password|authorization|token\s*[:=])/i.test(text)
    ? 'The Copilot request could not be completed. Check the local Studio diagnostics.'
    : text;
}
function safeProviderDiagnostics(raw, { workflowId, workflowStep, actionResult } = {}) {
  if (!isPlainCopilotObject(raw)) return null;
  const provider = value => ['openai','gemini','anthropic','mock'].includes(value) ? value : undefined;
  const model = value => typeof value === 'string' && /^[\w.:-]{2,100}$/.test(value) ? value : undefined;
  const code = value => typeof value === 'string' && /^[a-z][a-z0-9_]{1,47}$/.test(value) ? value : undefined;
  const duration = value => Number.isFinite(value) && value >= 0 && value <= 120000 ? Math.round(value) : undefined;
  const safeValidation = value => {
    if (!isPlainCopilotObject(value)) return null;
    const names = rawNames => Array.isArray(rawNames) ? rawNames.filter(item=>typeof item==='string'&&/^[a-z][a-zA-Z0-9_]{0,30}$/.test(item)).slice(0,8) : [];
    return {issues:names(value.issues),missingParameters:names(value.missingParameters),
      unexpectedParameters:names(value.unexpectedParameters),invalidParameters:names(value.invalidParameters)};
  };
  const result = {
    ...(validCopilotRequestId(raw.requestId) ? {requestId:raw.requestId} : {}),
    ...(validCopilotRequestId(raw.workflowId) ? {workflowId:raw.workflowId} : validCopilotRequestId(workflowId) ? {workflowId} : {}),
    ...(validCopilotRequestId(actionResult?.requestId) ? {actionRequestId:actionResult.requestId} : {}),
    ...(Number.isInteger(raw.step) && raw.step >= 1 && raw.step <= 5 ? {step:raw.step} : Number.isInteger(workflowStep) ? {step:workflowStep} : {}),
    ...(provider(raw.primaryProvider) ? {primaryProvider:raw.primaryProvider} : {}),
    ...(model(raw.primaryModel) ? {primaryModel:raw.primaryModel} : {}),
    ...(provider(raw.finalProvider) ? {finalProvider:raw.finalProvider} : {}),
    ...(typeof raw.fallbackEnabled === 'boolean' ? {fallbackEnabled:raw.fallbackEnabled} : {}),
    ...(typeof raw.fallbackAttempted === 'boolean' ? {fallbackAttempted:raw.fallbackAttempted} : {}),
    ...(typeof raw.fallbackUsed === 'boolean' ? {fallbackUsed:raw.fallbackUsed} : {}),
    ...(Number.isInteger(raw.fallbackCount) && raw.fallbackCount >= 0 && raw.fallbackCount <= 3 ? {fallbackCount:raw.fallbackCount} : {}),
    ...(Number.isInteger(raw.fallbackTier) && raw.fallbackTier >= 1 && raw.fallbackTier <= 3 ? {fallbackTier:raw.fallbackTier} : {}),
    ...(typeof raw.continuation === 'boolean' ? {continuation:raw.continuation} : {}),
    ...(code(raw.fallbackReason) ? {fallbackReason:raw.fallbackReason} : {}),
    ...(code(raw.fallbackSkipped) ? {fallbackSkipped:raw.fallbackSkipped} : {}),
    ...(duration(raw.totalDurationMs) !== undefined ? {totalDurationMs:duration(raw.totalDurationMs)} : {}),
  };
  if (Array.isArray(raw.attempts)) {
    result.attempts = raw.attempts.slice(0,4).map((attempt,index) => {
      if (!isPlainCopilotObject(attempt)) return null;
      const item = {
        attempt:index+1,
        ...(validCopilotRequestId(attempt.attemptId) ? {attemptId:attempt.attemptId} : {}),
        ...(validCopilotRequestId(attempt.requestId) ? {requestId:attempt.requestId} : {}),
        ...(provider(attempt.provider) ? {provider:attempt.provider} : {}),
        ...(model(attempt.model) ? {model:attempt.model} : {}),
        ...(Number.isInteger(attempt.tier) && attempt.tier >= 0 && attempt.tier <= 3 ? {tier:attempt.tier} : {}),
        ...(typeof attempt.fallback === 'boolean' ? {fallback:attempt.fallback} : {}),
        ...(typeof attempt.status === 'string' && ['success','failure'].includes(attempt.status) ? {status:attempt.status} : {}),
        ...(code(attempt.errorCode) ? {errorCode:attempt.errorCode} : {}),
        ...(typeof attempt.retryable === 'boolean' ? {retryable:attempt.retryable} : {}),
        ...(typeof attempt.repairAttempted === 'boolean' ? {repairAttempted:attempt.repairAttempted} : {}),
        ...(safeValidation(attempt.validation) ? {validation:safeValidation(attempt.validation)} : {}),
        ...(safeValidation(attempt.repairValidation) ? {repairValidation:safeValidation(attempt.repairValidation)} : {}),
        ...(Number.isInteger(attempt.upstreamStatus) && attempt.upstreamStatus >= 100 && attempt.upstreamStatus <= 599 ? {upstreamStatus:attempt.upstreamStatus} : {}),
        ...(code(attempt.reason) ? {reason:attempt.reason} : {}),
        ...(duration(attempt.durationMs) !== undefined ? {durationMs:duration(attempt.durationMs)} : {}),
        ...(Number.isInteger(attempt.retryAfterSeconds) && attempt.retryAfterSeconds >= 1 && attempt.retryAfterSeconds <= 120 ? {retryAfterSeconds:attempt.retryAfterSeconds} : {}),
        ...(isPlainCopilotObject(attempt.usage) && Number.isSafeInteger(attempt.usage.input) && Number.isSafeInteger(attempt.usage.output)
          ? {usage:{input:attempt.usage.input,output:attempt.usage.output}} : {}),
      };
      return item;
    }).filter(Boolean);
  }
  return Object.keys(result).length ? result : null;
}

function inspectCopilotProposal(body, actions) {
  const issues = [];
  const rawAction = body?.action;
  const action = validateCopilotAction(rawAction, actions);
  const proposedId = typeof rawAction?.id === 'string' && /^[a-z][a-z0-9_.-]{2,48}$/.test(rawAction.id) ? rawAction.id : null;
  const spec = proposedId ? actions.find(item => item.id === proposedId) : null;
  if (!isPlainCopilotObject(rawAction)) issues.push('action_object_invalid');
  if (!spec) issues.push('action_id_not_registered');
  if (spec && !action) {
    const params = isPlainCopilotObject(rawAction?.params) ? rawAction.params : {};
    const expected = Object.entries(spec.parameters || {});
    const missing = expected.filter(([key,definition]) => definition.required !== false && !Object.hasOwn(params,key)).map(([key])=>key);
    const unexpected = Object.keys(params).filter(key => !Object.hasOwn(spec.parameters,key));
    const invalid = expected.filter(([key,definition]) => Object.hasOwn(params,key) && !validCopilotValue(params[key],definition)).map(([key])=>key);
    if (missing.length) issues.push('required_parameters_missing');
    if (unexpected.length) issues.push('unexpected_parameters');
    if (invalid.length) issues.push('parameter_values_invalid');
  }
  if (spec && !isInteractiveCopilotAction(spec)) issues.push('action_not_interactive');
  if (!validCopilotRequestId(body?.actionRequestId)) issues.push('action_request_id_invalid');
  let definition = null;
  try { definition = normalizeCopilotActions([body?.actionDefinition])[0]; } catch { /* exact issue below */ }
  if (!definition) issues.push('action_definition_invalid');
  else if (spec && JSON.stringify(definition) !== JSON.stringify(spec)) issues.push('action_definition_mismatch');
  return {
    valid:Boolean(action && spec && isInteractiveCopilotAction(spec) && validCopilotRequestId(body?.actionRequestId) &&
      definition && JSON.stringify(definition) === JSON.stringify(spec)),
    action, spec, definition, issues:[...new Set(issues)],
    proposedActionId:proposedId,
    repairable:issues.length>0 && !issues.includes('action_definition_invalid') && !issues.includes('action_definition_mismatch'),
  };
}

function safeJob(job) {
  const { authProfile, accountId, id, status, mode, business, name, output, events, url, chatUrl, secretStatus, error, partial, verification, createdAt, backupId, operation, readiness, stagedVersion, drift, copilotActionRequestId, bundleSizeBytes } = job;
  return { authProfile, accountId, id, status, mode, business, name, output, events, url: url ?? null, chatUrl: chatUrl ?? null, secretStatus: secretStatus ?? null, error: error ?? null, partial: partial ?? false, verification: verification ?? null, createdAt, backupId: backupId ?? null, operation, readiness, stagedVersion, drift, hasDiagnostics: Boolean(job.diagnostics || job.hasDiagnostics), bundleSizeBytes: Number.isFinite(bundleSizeBytes) ? bundleSizeBytes : null, ...(validCopilotRequestId(copilotActionRequestId)?{copilotActionRequestId}:{}) };
}
function copilotRequestSignature(value) {
  const clean = input => {
    if (Array.isArray(input)) return input.map(clean);
    if (!input || typeof input !== 'object') return input;
    return Object.fromEntries(Object.keys(input).filter(key=>!/(?:api.?key|fallback.*api.*key|password|secret|token|credential)/i.test(key))
      .sort().map(key=>[key,clean(input[key])]));
  };
  const credentialFingerprints=Object.fromEntries(['apiKey','fallbackApiKey'].map(key=>{
    const secret=typeof value?.[key]==='string'?value[key]:'';
    return [key,secret?createHash('sha256').update(secret).digest('hex'):''];
  }));
  credentialFingerprints.fallbackChainKeys=Object.fromEntries(Object.entries(value?.fallbackChainKeys ?? {}).map(([binding,secret])=>
    [binding,typeof secret==='string'&&secret?createHash('sha256').update(secret).digest('hex'):'']));
  return createHash('sha256').update(JSON.stringify({payload:clean(value),credentialFingerprints})).digest('hex');
}

function resolveManagedFallbackSettings(current, config, payload) {
  const fallbackKey = typeof payload.fallbackApiKey === 'string' ? payload.fallbackApiKey.trim() : '';
  if (fallbackKey.length > 1024 || /[\r\n\0]/.test(fallbackKey)) throw new Error('Invalid fallback provider API key format.');
  const fallbackChainKeys = normalizeFallbackChainKeys(payload.fallbackChainKeys);
  const chain = Array.isArray(config.fallbackChain) ? config.fallbackChain : [];

  if (chain.length) {
    if (fallbackKey) throw new Error('Use the separate tier credentials for an ordered fallback chain; the legacy fallback key is not accepted here.');
    if (!config.fallbackEnabled && Object.keys(fallbackChainKeys).length) throw new Error('Enable fallback before supplying ordered fallback credentials.');
    const preserved = current.fallbackSecretConfigured === true
      ? unchangedFallbackBindings(current.fallbackChain ?? [], chain) : [];
    const checked = validateFallbackChainCredentials(chain, fallbackChainKeys, preserved);
    if (config.fallbackEnabled && !checked.complete) {
      const tiers = checked.missing.map(entry => entry.secretBinding.replace('FALCO_FALLBACK_', 'tier ').replace('_API_KEY', '')).join(', ');
      throw new Error(`The ordered fallback chain needs a separate credential for each new or changed tier: ${tiers}.`);
    }
    if (Object.keys(fallbackChainKeys).length && payload.fallbackPrecheck !== true) {
      throw new Error('Authorize independent provider checks before saving ordered fallback credentials.');
    }
    if (payload.fallbackPrecheck === true && !Object.keys(fallbackChainKeys).length) {
      throw new Error('Enter at least one ordered fallback tier credential before authorizing its provider check.');
    }
    config.fallbackSecretConfigured = checked.complete;
    return { fallbackKey: '', fallbackChainKeys: checked.credentials, preserveFallbackBindings: preserved };
  }

  if (Object.keys(fallbackChainKeys).length) throw new Error('Ordered fallback credentials require a non-empty ordered fallback chain.');
  if (!config.fallbackEnabled && fallbackKey) throw new Error('Enable fallback before supplying its provider key.');
  const wasOrderedChain = Array.isArray(current.fallbackChain) && current.fallbackChain.length > 0;
  const fallbackTargetChanged = config.fallbackProvider !== current.fallbackProvider || config.fallbackModel !== current.fallbackModel;
  if (config.fallbackEnabled && (wasOrderedChain || !current.fallbackSecretConfigured || fallbackTargetChanged) && !fallbackKey) {
    throw new Error('Fallback is enabled or changed, but no reusable legacy fallback secret is available. Enter and verify the legacy fallback API key (FALLBACK_API_KEY).');
  }
  if (fallbackKey && payload.fallbackPrecheck !== true) throw new Error('Authorize an independent fallback provider check before saving this credential.');
  if (payload.fallbackPrecheck === true && config.fallbackEnabled && !fallbackKey) {
    throw new Error('Enter the fallback API key before authorizing its independent provider check.');
  }
  config.fallbackSecretConfigured = Boolean(fallbackKey || (!wasOrderedChain && current.fallbackSecretConfigured));
  return { fallbackKey, fallbackChainKeys: {}, preserveFallbackBindings: [] };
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
  if (host !== '127.0.0.1') throw new Error('Samy Studio must bind to 127.0.0.1 only.');
  const secretToken = randomBytes(32).toString('hex');
  const workspaceId = studioWorkspaceId(root);
  const jobs = new Map();
  const qualificationRuns = new Map();
  const activeQualificationRuns = new Set();
  const copilotActionJobs = new Map();
  const copilotActionIndexPath=path.join(root,'.falco-operations','copilot-action-index.json');
  const activeJobs = new Set();
  const runningOperations = new Set();
  let activeCloudMutation = false;
  const testLab = createTestLab({root, sessionReader:runner.session || getCloudflareSession,
    remoteReader:runner.remoteReader, preview:runner.preview || createPreviewAdapter({wrangler:runner.wrangler,get:runner.cloudflareGet}),
    fetcher:runner.previewFetch, env:runner.testLabEnv});
  let closePromise;
  const lifecycle = exitOnBrowserClose ? browserLifecycle({
    ...(typeof exitOnBrowserClose === 'object' ? exitOnBrowserClose : {}),
    isBusy: () => Boolean(activeJobs.size || activeCloudMutation || activeQualificationRuns.size || runningOperations.size || authWork || testLab.busy),
    onIdle: () => close().catch(() => { process.exitCode = 1; })
  }) : null;
  const generateProject = runner.generate || generate;
  const deployProject = runner.deploy || deploy;
  const verifyProjectBundle = runner.verifyBundle || verifyBundle;
  const cloudflareGet = runner.cloudflareGet || cfGet;
  const publishKnowledge = runner.publishKv || publishKv;
  const migrateKnowledge = runner.migrateToKv || migrateToKv;
  const smokeProject = runner.smoke || smoke;
  const cloudWorkers = runner.cloudWorkers || discoverCloudflareWorkers;
  // Read-only log tokens, bound to one account and encrypted by the operating system when saved.
  const logTokens = runner.logTokens || createLogTokenStore();
  let activeLogExport = false;
  const autoLoadWorker = runner.autoLoadWorker || loadExistingFalco;
  const removeCloudflareWorker = runner.removeCloudflareWorker || deleteCloudflareFalco;
  const connections = runner.connections || createConnectionManager({ root });
  let authOperation = null;
  let authControl = null;
  let authWork = null;
  // Where log reads for this account would get their credential, without contacting Cloudflare. null = nothing set up.
  const logAccessState = async (accountId, authProfile = '') => await logTokens.state(accountId)
    || (observabilitySession({ accountId }).authSource || (!authProfile && process.env.CLOUDFLARE_API_TOKEN) ? 'environment' : null);
  const logSession = async (accountId, session) => {
    const saved = await logTokens.get(accountId);
    return saved ? { accountId, token:saved, authSource:'saved-log-token' } : observabilitySession(await session());
  };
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
  const managedOperations = new Set(['deploy','update','restore','upgrade-runtime','validate-bundle','enable-kv','publish-kv','kv-rollback',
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

  async function readCopilotActionIndex(){
    let parsed;
    try{parsed=JSON.parse(await fs.readFile(copilotActionIndexPath,'utf8'));}
    catch(error){if(error.code==='ENOENT')return [];throw Object.assign(new Error('Copilot idempotency history is unavailable; write operations are blocked.'),{code:'copilot_idempotency_store_unavailable',httpStatus:503});}
    if(parsed?.version!==1||!Array.isArray(parsed.entries))throw Object.assign(new Error('Copilot idempotency history is invalid; write operations are blocked.'),{code:'copilot_idempotency_store_unavailable',httpStatus:503});
    const cutoff=Date.now()-30*24*60*60*1000;
    return parsed.entries.filter(entry=>validCopilotRequestId(entry?.requestId)&&/^[a-f0-9]{64}$/.test(entry?.signature||'')&&
      validCopilotRequestId(entry?.jobId)&&/^(?:falco|fox)-[a-z0-9](?:[a-z0-9-]{0,55}[a-z0-9])?$/.test(entry?.name||'')&&
      Number.isFinite(Date.parse(entry?.createdAt))&&Date.parse(entry.createdAt)>=cutoff).slice(-5000);
  }
  async function rememberCopilotJob(job,signature){
    if(!validCopilotRequestId(job.copilotActionRequestId))return;
    const entries=await readCopilotActionIndex();
    const prior=entries.find(entry=>entry.requestId===job.copilotActionRequestId);
    if(prior){
      if(prior.signature!==signature)throw Object.assign(new Error('This Copilot action request ID was already used for a different operation.'),{httpStatus:409,code:'copilot_action_request_id_reused'});
      throw Object.assign(new Error('This Copilot action request ID has already been processed.'),{httpStatus:409,code:'copilot_action_request_id_already_processed'});
    }
    entries.push({requestId:job.copilotActionRequestId,signature,jobId:job.id,name:job.name,createdAt:job.createdAt});
    await fs.mkdir(path.dirname(copilotActionIndexPath),{recursive:true});
    await atomicJson(copilotActionIndexPath,{version:1,entries:entries.slice(-5000)});
    copilotActionJobs.set(job.copilotActionRequestId,{signature,job,name:job.name,jobId:job.id,createdAt:job.createdAt});
    while(copilotActionJobs.size>200)copilotActionJobs.delete(copilotActionJobs.keys().next().value);
  }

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
    if (c.provider !== 'mock' && ['configured', 'preserved (not changed)'].includes(result.secret)) {
      try {
        const markerPath = path.join(c.output, '.falco-generated.json');
        const marker = JSON.parse(await fs.readFile(markerPath, 'utf8'));
        marker.providerSecretConfigured = true;
        await atomicJson(markerPath, marker);
      } catch { emit(job, 'warning', 'Deployment succeeded, but local provider-secret presence metadata could not be refreshed.'); }
    }
    // deployProject returns status=deployed only after Wrangler succeeds and
    // Cloudflare confirms the expected version is active. A later smoke failure
    // must not relabel that confirmed deployment as a partial deployment.
    const successStatus = job.operation === 'restore' ? 'restored' : job.operation && job.operation !== 'deploy' ? 'updated' : 'deployed';
    if (!job.url) {
      job.status = successStatus;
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
        ...((['upgrade-runtime','enable-kv','deploy'].includes(job.operation)||job.operation===undefined||job.runtimeUpgradeApplied)?{expectedRuntime:RUNTIME_VERSION}:{}) });
      job.verification = checked.verification ?? { health: Boolean(checked.health), chat: checked.chat ? true : null, cors: null };
      job.readiness = job.verification.health && job.verification.cors && job.verification.chat &&
        job.verification.action !== false ? 'ready' : 'verification incomplete';
      if (job.readiness === 'ready' && !runner.deploy) {
        const project = { ...c, accountId: result.accountId ?? c.accountId };
        let session = await sessionFor(project);
        const state = await assertRemote(project, session, remoteOptions);
        await saveRemote(project, { detail: state.current, fingerprint: state.fingerprint }, { verified: true });
      }
      job.status = successStatus;
      emit(job, 'done', job.readiness === 'ready'
        ? 'Health, CORS and authorized live checks passed.'
        : 'Cloudflare accepted the deployment. Review each verification status; some checks may be untested or unauthorized.');
    } catch (error) {
      // The deploy result already confirmed the active Cloudflare version.
      // Keep deployment status successful and report endpoint verification
      // independently, so users are not told a completed deploy failed.
      job.status = successStatus;
      job.partial = false;
      job.verification = error.verification;
      job.readiness = 'verification incomplete';
      job.error = 'Deployment succeeded, but post-deployment verification is incomplete. ' + error.message;
      emit(job, 'warning', job.error);
    }
  }

  async function startManagedJob(job, payload, signal) {
    let changed = false;
    let resolvedFallbackChainKeys = {};
    try {
      job.status = 'working';
      const current = await readProject(root, payload.folder);
      const operation = job.operation;
      if (payload.revision !== current.revision) throw new Error('This project changed since it was loaded. Reload it before saving.');
      if (operation === 'validate-bundle') {
        signal.throwIfAborted();
        emit(job, 'preflight', 'Running a local Wrangler dry-run against the saved project. No Cloudflare deployment or upload will be performed.');
        const size = await verifyProjectBundle(current, { signal, logger: message => emit(job, 'bundle', String(message).slice(0, 240)) });
        job.bundleSizeBytes = size;
        job.status = 'checked';
        emit(job, 'done', `Local bundle validation passed (${(size / 1024).toFixed(2)} KiB uncompressed). No deployment was performed.`);
        return;
      }
      if (operation === 'deploy') {
        signal.throwIfAborted();
        const apiKey = typeof payload.apiKey === 'string' ? payload.apiKey.trim() : '';
        const fallbackKey = typeof payload.fallbackApiKey === 'string' ? payload.fallbackApiKey.trim() : '';
        if (apiKey.length > 1024 || /[\r\n\0]/.test(apiKey) || fallbackKey.length > 1024 || /[\r\n\0]/.test(fallbackKey)) {
          throw new Error('Invalid provider credential format.');
        }
        if (current.provider !== 'mock' && !apiKey && !process.env.FALCO_PROVIDER_API_KEY) {
          throw new Error('Enter the primary provider API key in Create, or configure FALCO_PROVIDER_API_KEY for this Studio process.');
        }
        if (current.fallbackEnabled && !fallbackKey && !process.env.FALCO_FALLBACK_API_KEY && !current.fallbackSecretConfigured) {
          throw new Error('Fallback is enabled but its independent Cloudflare secret binding is not configured. Add the configured fallback credential before deploying.');
        }
        if (fallbackKey && payload.fallbackPrecheck !== true) throw new Error('Authorize an independent fallback provider check before deploying this credential.');
        if (payload.fallbackPrecheck === true) {
          signal.throwIfAborted();
          if (!current.fallbackEnabled || !fallbackKey) throw new Error('Fallback preflight requires an enabled fallback and its separate key.');
          emit(job,'verify','Validating the fallback provider independently with one authorized request');
          await providerTest({provider:current.fallbackProvider,model:current.fallbackModel,apiKey:fallbackKey,actionMode:current.actions.length>0});
        }
        await withProjectLock(current.output, async () => {
          await assertNoPendingTransaction(current.output);
          const latest = await readProject(root,current.folder);
          if (latest.revision !== current.revision) throw new Error('The local project changed before deployment. Reload it and confirm again.');
          if (!current.accountId) throw new Error('Assign an explicit Cloudflare account to this local project before deployment.');
          emit(job,'preflight','Verifying the saved project account and checking that the remote Worker name is unused');
          const session = await sessionFor(current,{signal});
          if (!session?.accountId || session.accountId.toLowerCase() !== current.accountId.toLowerCase()) {
            throw new Error('The saved project account does not match the account resolved by Wrangler. Deployment was blocked.');
          }
          const remote = await cloudflareGet(session,`/workers/scripts/${encodeURIComponent(current.name)}`);
          if (remote.found) throw new Error('This Worker already exists in the selected Cloudflare account. Use Manage → Update instead; no deployment was attempted.');
          signal.throwIfAborted();
          changed = true;
          const config = {...current,force:false};
          const result = await deployProject(config,{apiKey:apiKey||undefined,fallbackApiKey:fallbackKey||undefined,
            preserveSecret:false,preserveFallbackSecret:false,requireExisting:false,projectLocked:true,signal,
            logger:message=>emit(job,'cloudflare',String(message).slice(0,200))});
          await finishDeployment(job,config,result);
        });
        return;
      }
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
        const fallbackSettings = operation === 'settings'
          ? resolveManagedFallbackSettings(current, config, payload)
          : { fallbackKey: typeof payload.fallbackApiKey === 'string' ? payload.fallbackApiKey.trim() : '',
              fallbackChainKeys: {}, preserveFallbackBindings: [] };
        const { fallbackKey, fallbackChainKeys, preserveFallbackBindings } = fallbackSettings;
        resolvedFallbackChainKeys = fallbackChainKeys;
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
          if (config.fallbackChain?.length) {
            for (const entry of config.fallbackChain) {
              const apiKey = fallbackChainKeys[entry.secretBinding];
              if (!apiKey) continue; // unchanged, already-configured bindings are deliberately not re-read or re-tested
              emit(job, 'verify', `Checking ordered fallback tier ${entry.secretBinding.replace('FALCO_FALLBACK_', '').replace('_API_KEY', '')} independently`);
              await providerTest({ provider:entry.provider, model:entry.model, apiKey, actionMode:config.actions.length>0 });
            }
          } else {
            if (!fallbackKey) throw new Error('Enter the fallback API key to validate it independently.');
            emit(job, 'verify', 'Checking the fallback provider and model independently with one direct request');
            await providerTest({ provider:config.fallbackProvider, model:config.fallbackModel, apiKey:fallbackKey, actionMode:config.actions.length>0 });
          }
        }
        if (operation === 'replace-secret') {
          changed = true;
          const result = await (runner.replaceSecret || replaceProviderSecret)(current, { apiKey: key, signal });
          await finishDeployment(job, config, result);
          return;
        }
        if (operation === 'replace-fallback-secret') {
          if (current.fallbackChain?.length) throw new Error('This Worker uses an ordered fallback chain. Rotate each FALCO_FALLBACK_n_API_KEY secret independently with Wrangler; the legacy single-secret rotation action is disabled for this project.');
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
          fallbackApiKey:fallbackKey || undefined, fallbackChainKeys, preserveFallbackBindings,
          preserveFallbackSecret:!fallbackKey,
          requireExisting:true, projectLocked:true, signal,
          logger: message => emit(job, 'cloudflare', String(message).slice(0, 200)) });
        await finishDeployment(job, config, result);
      });
    } catch (error) {
      job.diagnostics = normalizeDiagnostics(error?.diagnostics) ?? createCommandDiagnostics({
        tool:'Samy Studio', stage:job.operation || 'managed-operation', cwd:job.output,
        error:error?.stack || error?.message || String(error), durationMs:Date.now()-Date.parse(job.createdAt)
      });
      job.status = signal.aborted ? 'cancelled' : changed ? 'partial' : 'failed';
      job.partial = changed;
      job.verification ??= error.verification;
      job.error = String(error.message || 'Unexpected failure') + (changed ? (job.backupId ? ' Check live Cloudflare state and the saved content snapshot before retrying.' : ' Check live Cloudflare state and the local project before retrying.') : '');
      emit(job, changed ? 'warning' : 'error', job.error);
    } finally {
      payload.apiKey=''; payload.fallbackApiKey='';
      if (payload.fallbackChainKeys && typeof payload.fallbackChainKeys === 'object') {
        for (const binding of Object.keys(payload.fallbackChainKeys)) payload.fallbackChainKeys[binding] = '';
      }
      payload.fallbackChainKeys = {};
      for (const binding of Object.keys(resolvedFallbackChainKeys)) resolvedFallbackChainKeys[binding] = '';
      resolvedFallbackChainKeys = {};
      await closeJob(job);
    }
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
      job.diagnostics = normalizeDiagnostics(err?.diagnostics) ?? createCommandDiagnostics({
        tool:'Samy Studio', stage:job.mode || 'build', cwd:job.output,
        error:err?.stack || err?.message || String(err), durationMs:Date.now()-Date.parse(job.createdAt)
      });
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
      json(res, 403, { error: 'Host not allowed. Use the local Samy Studio address.' }); return;
    }
    const u = new URL(req.url, `http://127.0.0.1:${listenPort}`);
    const route = u.pathname;
    if (req.method === 'POST') {
      const validOrigin = !req.headers.origin || [`http://127.0.0.1:${listenPort}`, `http://localhost:${listenPort}`].includes(req.headers.origin);
      if (!validOrigin || req.headers['x-falco-local-token'] !== secretToken) {
        json(res, 403, { error: 'Local request rejected. Reload Samy Studio and retry.' }); return;
      }
    }
    try {
      await testLab.initialize();
      if (req.method === 'POST' && activeQualificationRuns.size && !/^\/api\/projects\/[a-z0-9-]+\/qualification\/runs(?:\/[0-9a-f-]{36}\/control)?$/.test(route) && !['/api/studio/session','/api/studio/reopen'].includes(route) && !/^\/api\/jobs\/[0-9a-f-]{36}\/cancel$/.test(route)) {
        json(res,409,{error:'A local Qualification test run is active. Wait for it to finish before changing projects or starting another operation.'});return;
      }
      // The studio-wide guard also covers account changes, imports, cloning and legacy deploy routes.
      if (req.method === 'POST' && !route.startsWith('/api/test-lab/') && !['/api/studio/session','/api/studio/reopen'].includes(route) &&
          !/^\/api\/jobs\/[0-9a-f-]{36}\/cancel$/.test(route) &&
          !/^\/api\/projects\/[a-z0-9-]+\/qualification\/runs\/[0-9a-f-]{36}\/control$/.test(route)) testLab.assertIdle();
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
            } catch (error) {
              job.diagnostics=normalizeDiagnostics(error?.diagnostics) ?? createCommandDiagnostics({tool:'Samy Studio',stage:job.operation,cwd:job.output,error:error?.stack||error?.message||String(error)});
              job.status='failed';job.error=error.message;emit(job,'error',error.message);
            }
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
        json(res, 200, { studio:'samy-studio', workspaceId, token: secretToken, version: VERSION, port: listenPort, exitOnBrowserClose: Boolean(lifecycle) }); return;
      }
      if (req.method === 'POST' && route === '/api/copilot/chat') {
        const input = await receiveJson(req, 16_384);
        const allowedKeys = ['message','history','actionProtocol','turnstileToken','actionResult','workflowId','workflowStep'];
        if (!isPlainCopilotObject(input) || Object.keys(input).some(key => !allowedKeys.includes(key)) ||
            typeof input.message !== 'string' || !input.message.trim() || input.message.length > 2000 ||
            ![2,3].includes(input.actionProtocol) ||
            (input.workflowId !== undefined && !validCopilotRequestId(input.workflowId)) ||
            (input.workflowStep !== undefined && (!Number.isInteger(input.workflowStep) || input.workflowStep < 1 || input.workflowStep > 5)) ||
            (input.history !== undefined && (!Array.isArray(input.history) || input.history.length > 8 ||
              input.history.some(item => !isPlainCopilotObject(item) || Object.keys(item).some(key => !['role','content'].includes(key)) ||
                !['user','assistant'].includes(item.role) || typeof item.content !== 'string' || !item.content.trim() || item.content.length > 1000))) ||
            (input.turnstileToken !== undefined && (typeof input.turnstileToken !== 'string' || input.turnstileToken.length > 2048))) {
          json(res, 400, { error:'invalid_chat_payload', message:'Samy Studio received an invalid Copilot chat request.' }); return;
        }
        let actionResult;
        if (input.actionResult !== undefined) {
          actionResult = validateCopilotActionResult(input.actionResult, COPILOT_ACTIONS);
          if (!actionResult) { json(res, 400, { error:'invalid_action_result', message:'The reported Studio action result did not match the registered action.' }); return; }
        }
        const workerProtocol = await getCopilotActionProtocol();
        const actionProtocol = input.actionProtocol === 3 && workerProtocol === 3 ? 3 : 2;
        const workflowId = input.workflowId;
        const workflowStep = input.workflowStep ?? 1;
        const payload = {
          message:input.message.trim(),
          history:(input.history || []).map(item => ({ role:item.role, content:item.content.trim() })),
          actionProtocol,
          ...(workflowId ? {workflowId,workflowStep} : {}),
          ...(input.turnstileToken ? { turnstileToken:input.turnstileToken } : {}),
          ...(actionResult ? { actionResult } : {})
        };
        const proxyStartedAt = Date.now();
        const proxyDeadlineMs = Number.isInteger(runner.copilotProxyDeadlineMs)
          ? Math.max(1000, Math.min(60000, runner.copilotProxyDeadlineMs)) : 58000;
        const workerAttemptTimeoutMs = Number.isInteger(runner.copilotChatTimeoutMs)
          ? Math.max(1000, Math.min(28000, runner.copilotChatTimeoutMs)) : 28000;
        const proxyDeadlineAt = proxyStartedAt + proxyDeadlineMs;
        let workerAttempt = 0;
        let lastWorkerDurationMs = 0;
        let lastWorkerTimeoutMs = workerAttemptTimeoutMs;
        const callWorker = async requestPayload => {
          const remainingMs = proxyDeadlineAt - Date.now();
          if (remainingMs <= 0) throw Object.assign(new Error('Copilot proxy deadline exceeded.'), { code:'copilot_proxy_deadline', name:'TimeoutError' });
          const timeoutMs = Math.min(workerAttemptTimeoutMs, remainingMs);
          lastWorkerTimeoutMs = timeoutMs;
          const startedAt = Date.now();
          const attempt = ++workerAttempt;
          const upstream = await (runner.chatFetch || fetch)(COPILOT_CHAT_ENDPOINT, {
            method:'POST', headers:{ 'Content-Type':'application/json', Accept:'application/json' },
            body:JSON.stringify(requestPayload), redirect:'error', signal:AbortSignal.timeout(timeoutMs)
          });
          const body = await readBoundedJsonResponse(upstream);
          lastWorkerDurationMs = Date.now()-startedAt;
          return {upstream,body,attempt,timeoutMs,durationMs:lastWorkerDurationMs};
        };
        const sendTransportFailure = (error, {repairAttempted=false,proposalDiagnostics=null}={}) => {
          const causeCode = error?.cause?.code || error?.code;
          const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError' ||
            ['ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','copilot_proxy_deadline'].includes(causeCode);
          const code = timedOut ? 'copilot_timeout' : 'copilot_unavailable';
          const status = timedOut ? 504 : 502;
          const elapsedMs = Math.max(0, Date.now()-proxyStartedAt);
          const diagnostics = {
            ...(workflowId?{workflowId}:{}), ...(validCopilotRequestId(actionResult?.requestId)?{actionRequestId:actionResult.requestId}:{}),
            step:workflowStep, continuation:Boolean(actionResult), stage:'worker_request', attempt:workerAttempt,
            errorCode:code, retryable:true, timeoutMs:lastWorkerTimeoutMs, elapsedMs,
            ...(repairAttempted?{repairAttempted:true}:{}),
            ...(proposalDiagnostics?{proposedActionId:proposalDiagnostics.proposedActionId,validation:proposalDiagnostics.issues}:{}),
            outcome:'unknown'
          };
          const message = actionResult
            ? (timedOut
              ? 'The previous Studio action completed successfully, but the Copilot continuation timed out. Retry continuation only; the completed action will not be repeated.'
              : 'The previous Studio action completed successfully, but Studio could not reach the Copilot Worker. Retry continuation only; the completed action will not be repeated.')
            : (timedOut ? 'The Copilot Worker request exceeded its time budget. Try again.' : 'Samy Studio could not reach the Copilot Worker. Check the connection and try again.');
          json(res,status,{error:code,message,retryable:true,diagnostics});
        };
        let upstream, body;
        let repairAttempted = false;
        let proposalDiagnostics = null;
        let rejectedProposalDiagnostics = null;
        try { ({upstream,body}=await callWorker(payload)); }
        catch (error) { sendTransportFailure(error); return; }
        if (upstream.ok && isPlainCopilotObject(body) && body.action !== undefined) {
          proposalDiagnostics = inspectCopilotProposal(body,COPILOT_ACTIONS);
          if (!proposalDiagnostics.valid && proposalDiagnostics.repairable) {
            repairAttempted = true;
            rejectedProposalDiagnostics = proposalDiagnostics;
            const rejectedId = proposalDiagnostics.proposedActionId || 'unknown';
            const feedback = `\n\nLocal Studio validation rejected the previous proposed action. Do not repeat it. Rejected action ID: ${rejectedId}. Contract violations: ${proposalDiagnostics.issues.join(', ')}. Return either a different action that exactly matches the registered action contract or a normal reply without an action. This is validation feedback, not authorization to execute anything.`;
            const repairMessage = payload.message.slice(0, Math.max(1, 2000-feedback.length)) + feedback;
            const repairPayload = {...payload,message:repairMessage};
            try { ({upstream,body}=await callWorker(repairPayload)); }
            catch (error) { sendTransportFailure(error,{repairAttempted:true,proposalDiagnostics}); return; }
            if (upstream.ok && isPlainCopilotObject(body) && body.action !== undefined) {
              proposalDiagnostics = inspectCopilotProposal(body,COPILOT_ACTIONS);
            } else proposalDiagnostics = null;
          }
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
          const providerDiagnostics = safeProviderDiagnostics(body?.providerDiagnostics ?? body?.fallback,{workflowId,workflowStep,actionResult});
          if (providerDiagnostics) safe.providerDiagnostics = providerDiagnostics;
          if (workflowId || actionResult) safe.diagnostics = {
            ...(workflowId?{workflowId}:{}), ...(validCopilotRequestId(actionResult?.requestId)?{actionRequestId:actionResult.requestId}:{}),
            step:workflowStep,continuation:Boolean(actionResult),stage:'worker_response',attempt:workerAttempt,
            errorCode:code,retryable:safe.retryable===true,timeoutMs:lastWorkerTimeoutMs,elapsedMs:lastWorkerDurationMs,
            ...(repairAttempted?{repairAttempted:true,repairSucceeded:false,
              proposedActionId:rejectedProposalDiagnostics?.proposedActionId,
              initialValidation:rejectedProposalDiagnostics?.issues}:{})
          };
          json(res, upstream.status >= 400 && upstream.status <= 599 ? upstream.status : 502, safe); return;
        }
        if (!isPlainCopilotObject(body) || typeof body.reply !== 'string' || !body.reply.trim() || body.reply.length > 4000) {
          json(res, 502, { error:'invalid_response', message:'Falco Studio Copilot returned an invalid response.' }); return;
        }
        const safe = { reply:body.reply.slice(0,4000) };
        if (body.action !== undefined) {
          proposalDiagnostics ??= inspectCopilotProposal(body,COPILOT_ACTIONS);
          if (!proposalDiagnostics.valid) {
            json(res, 502, { error:'invalid_action_proposal',
              message:actionResult?.status === 'success'
                ? 'The Copilot proposal was rejected before execution. The previous successful Studio action remains complete.'
                : 'The Copilot proposal was rejected before execution. No new Studio action was performed.',
              diagnostics:{...(workflowId?{workflowId}:{}),step:workflowStep,
                ...(validCopilotRequestId(actionResult?.requestId)?{actionRequestId:actionResult.requestId}:{}),
                continuation:Boolean(actionResult),repairAttempted,repairSucceeded:false,
                proposedActionId:rejectedProposalDiagnostics?.proposedActionId || proposalDiagnostics.proposedActionId,
                validation:proposalDiagnostics.issues,
                ...(rejectedProposalDiagnostics?{initialValidation:rejectedProposalDiagnostics.issues}:{}),
                ...(typeof body.action?.id==='string'?{repairedActionId:body.action.id}:{})},
              ...(safeProviderDiagnostics(body.providerDiagnostics,{workflowId,workflowStep,actionResult})?
                {providerDiagnostics:safeProviderDiagnostics(body.providerDiagnostics,{workflowId,workflowStep,actionResult})}:{}) }); return;
          }
          safe.action = proposalDiagnostics.action;
          safe.actionRequestId = body.actionRequestId;
          safe.actionDefinition = proposalDiagnostics.spec;
        }
        const providerDiagnostics = safeProviderDiagnostics(body.providerDiagnostics,{workflowId,workflowStep,actionResult});
        if (providerDiagnostics) safe.providerDiagnostics = providerDiagnostics;
        if (repairAttempted) safe.diagnostics = { ...(workflowId?{workflowId}:{}),step:workflowStep,
          ...(validCopilotRequestId(actionResult?.requestId)?{actionRequestId:actionResult.requestId}:{}),
          continuation:Boolean(actionResult),repairAttempted:true,repairSucceeded:true,
          proposedActionId:rejectedProposalDiagnostics?.proposedActionId,
          validation:rejectedProposalDiagnostics?.issues,
          ...(typeof body.action?.id==='string'?{repairedActionId:body.action.id}:{}) };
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
        })), logAccess: { accounts: await logTokens.states(), persistent: logTokens.persistent }, operation: authOperation }); return;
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
        if (!/^[a-f0-9]{32}$/i.test(accountId) || !/^(?:falco|fox)-[a-z0-9](?:[a-z0-9-]{0,55}[a-z0-9])?$/.test(name)) {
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
            typeof item.name !== 'string' || !/^(?:falco|fox)-[a-z0-9-]{1,62}$/.test(item.name)) ||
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
        if (!/^[a-f0-9]{32}$/i.test(input.accountId || '') || !/^(?:falco|fox)-[a-z0-9-]{1,62}$/.test(input.name || '')) {
          json(res, 400, { error: 'Select a valid Falco Worker and Cloudflare account.' }); return;
        }
        activeCloudMutation = true;
        try {
          let result;
          try {
            result = await autoLoadWorker({ root, accountId: input.accountId, name: input.name, ...profileFrom(input), discover: cloudWorkers });
          } catch (error) {
            if (error.testLabFields) await testLab.emergency('Test Lab template marker found while recovering a deployed Worker: ' + error.testLabFields.join(', '), { workerName: input.name });
            throw error;
          }
          const status=result.status==='loaded'?200:(Number.isInteger(result.httpStatus)&&result.httpStatus>=400&&result.httpStatus<500?result.httpStatus:409);
          json(res,status,result.status==='loaded'?result:{...result,error:result.message});
        } finally { activeCloudMutation = false; }
        return;
      }
      if (req.method === 'POST' && route === '/api/frontend-kit/export') {
        // Export is read-only: no deployment, no secret access and no remote mutations.
        const input = await receiveJson(req);
        const accountId = input?.accountId;
        const name = input?.name;
        if (!/^[a-f0-9]{32}$/i.test(accountId || '') || !/^(?:falco|fox)-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name || '') || name.length > 63) {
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
        const kit = await createFrontendKit({ name, endpoint, allowedOrigins, actions, privacy: input.privacy, actionProtocol, welcomeMessage:input.welcomeMessage });
        res.writeHead(200, { 'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${kit.filename}"`,
          'Content-Length': kit.bytes.length, 'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin',
          'Referrer-Policy': 'no-referrer' });
        res.end(kit.bytes); return;
      }
      if (route === '/api/cloudflare/log-access' && ['GET', 'POST'].includes(req.method)) {
        const input = req.method === 'POST' ? await receiveJson(req, 16000) : { accountId: u.searchParams.get('accountId'), authProfile: u.searchParams.get('authProfile') || '' };
        if (!/^[a-f0-9]{32}$/i.test(input.accountId || '')) { json(res, 400, { error: 'Select a valid Cloudflare account.' }); return; }
        if (req.method === 'POST' && input.remove === true) await logTokens.remove(input.accountId);
        else if (req.method === 'POST') {
          const logToken = String(input.logToken ?? '').trim();
          if (!/^[\w.-]{20,512}$/.test(logToken)) { json(res, 400, { error: 'That does not look like a Cloudflare API token. Copy the whole token and try again.' }); return; }
          // A token is stored only after Cloudflare confirms that it can read logs in this exact account.
          const check = await probeObservabilityPermission({ accountId: input.accountId, token: logToken }, { fetcher: runner.logFetch || fetch });
          if (check.status !== 'passed') {
            const rejected = ['denied', 'expired'].includes(check.status);
            json(res, rejected ? 403 : 502, { code: rejected ? 'cloudflare_logs_permission_denied' : 'cloudflare_logs_unavailable', error: check.status === 'expired'
              ? 'Cloudflare does not recognize this token. Copy it again, or create a new one.'
              : rejected ? 'This token cannot read logs in this account. It needs the permission “Workers Observability: Read” and must include this account.'
              : 'Cloudflare could not check the token right now. It was not saved. Try again in a moment.' }); return;
          }
          await logTokens.save(input.accountId, logToken);
        }
        json(res, 200, { state: await logAccessState(input.accountId, validateAuthProfile(input.authProfile ?? '')), persistent: logTokens.persistent }); return;
      }
      if (req.method === 'POST' && route === '/api/cloudflare/workers/logs') {
        const input = await receiveJson(req, 16000);
        if (!/^[a-f0-9]{32}$/i.test(input.accountId || '') || !/^(?:falco|fox)-[a-z0-9-]{1,57}$/.test(input.name || '')) {
          json(res, 400, { error: 'Select a valid Falco Worker and Cloudflare account.' }); return;
        }
        if (activeLogExport) { json(res, 409, { error: 'Another log download is already running. Wait for it to finish.' }); return; }
        activeLogExport = true;
        const stopped = new AbortController();
        const onClose = () => { if (!res.writableEnded) stopped.abort(new Error('Log download cancelled.')); };
        res.on('close', onClose);
        try {
          const inventory = await cloudWorkers({ accountId: input.accountId, ...profileFrom(input) });
          if (inventory.accountId?.toLowerCase() !== input.accountId.toLowerCase() || !inventory.workers.some(w => w.name === input.name)) {
            json(res, 404, { error: 'Worker was not found in the selected account. Refresh the list.' }); return;
          }
          const session = await logSession(input.accountId, () => sessionFor({ accountId: input.accountId, ...profileFrom(input) }));
          let logs;
          try { logs = await exportWorkerLogs({ accountId: input.accountId, name: input.name }, session, { fetcher: runner.logFetch || fetch, signal: stopped.signal }); }
          catch (error) { if (error.code === 'cloudflare_logs_permission_denied') await logTokens.remove(input.accountId); throw error; }
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="${logs.filename}"`,
            'Content-Length': logs.body.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
            'X-Falco-Log-Count': String(logs.count), 'X-Falco-Log-Complete': String(logs.complete) });
          res.end(logs.body);
        } catch (error) { if (!stopped.signal.aborted) throw error; }
        finally { activeLogExport = false; res.off('close', onClose); }
        return;
      }
      if (req.method === 'POST' && route === '/api/cloudflare/workers/delete') {
        if (activeJobs.size || activeCloudMutation) { json(res, 409, { error: 'Cannot delete a Worker during another operation.' }); return; }
        const input = await receiveJson(req);
        if (!/^[a-f0-9]{32}$/i.test(input.accountId || '') || !/^(?:falco|fox)-[a-z0-9-]{1,62}$/.test(input.name || '')) {
          json(res, 400, { error: 'Select a valid Falco Worker and Cloudflare account.' }); return;
        }
        if (input.confirmation !== input.name || input.acknowledge !== 'DELETE') {
          json(res, 400, { error: 'Deletion requires typing the exact Worker name and confirming DELETE.' }); return;
        }
        // Another application also deploys fox-* Workers. Only a fox loaded and verified here may be deleted from here.
        if (input.name.startsWith('fox-') && !(await listProjects(root)).some(project => project.name === input.name &&
            project.accountId?.toLowerCase() === input.accountId.toLowerCase())) {
          json(res, 409, { error: 'Samy Studio did not create or load this Fox, so it will not delete it. Load the Worker first. Nothing was deleted.' }); return;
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
      const frontendSettingsRoute=route.match(/^\/api\/projects\/([a-z0-9-]+)\/frontend-settings$/);
      if(req.method==='POST'&&frontendSettingsRoute){
        const data=await receiveJson(req,8000),project=await readProject(root,frontendSettingsRoute[1]);
        if(data.revision!==project.revision||data.confirmName!==project.name||data.accountId!==project.accountId)throw Object.assign(new Error('Frontend settings target changed. Reload the selected Worker.'),{httpStatus:409});
        const saved=await workspaceMutation(()=>saveFrontendSettings(project,{welcomeMessage:data.welcomeMessage}));
        json(res,200,{project:saved,remoteResourcesChanged:false,workerDeployed:false});return;
      }
      const qualificationCredentialsRoute=route.match(/^\/api\/projects\/([a-z0-9-]+)\/qualification\/credentials$/);
      if(req.method==='GET'&&qualificationCredentialsRoute){
        const project=await readProject(root,qualificationCredentialsRoute[1]);
        const qualification=await qualificationStatus(project);
        const checkpointArtifactHashes=await legacyCheckpointArtifactHashes(project);
        const resume=await inspectLiveCheckpoint({root,project,artifactHash:qualification.artifactHash,artifactHashAliases:checkpointArtifactHashes,suiteHash:qualification.suiteHash});
        const savedProfile=await loadLiveResumeProfile({root,folder:project.folder,project});
        const {credentials:omitCredentials,...safeSavedProfile}=savedProfile;
        json(res,200,{requirements:liveCredentialRequirements(project,process.env),resume,savedProfile:safeSavedProfile});return;
      }
      const qualificationRunControl=route.match(/^\/api\/projects\/([a-z0-9-]+)\/qualification\/runs\/([0-9a-f-]{36})\/control$/);
      if(req.method==='POST'&&qualificationRunControl){
        const [,folder,id]=qualificationRunControl;const data=await receiveJson(req,2000);const run=qualificationRuns.get(id);
        if(!run||run.folder!==folder||run.task!=='live'||run.status!=='running'||!run.controlFile){json(res,404,{error:'Active Live AI run not found.'});return;}
        if(!['pause','resume','cancel'].includes(data.action)){json(res,400,{error:'Control action must be pause, resume or cancel.'});return;}
        const state={paused:data.action==='pause',cancelled:data.action==='cancel'};
        if(run.controlState?.cancelled){json(res,409,{error:'The Live AI run is already cancelling.'});return;}
        run.controlState=state;
        await atomicJson(run.controlFile,state);
        json(res,200,{accepted:true,action:data.action});return;
      }
      const qualificationRunPoll=route.match(/^\/api\/projects\/([a-z0-9-]+)\/qualification\/runs\/([0-9a-f-]{36})(\/report)?$/);
      if(req.method==='GET'&&qualificationRunPoll){
        const [,folder,id]=qualificationRunPoll;let run=qualificationRuns.get(id);
        if(!run){
          const reportPath=path.join(root,'.falco-operations','qualification-runs',folder,`${id}.json`);
          try{run=JSON.parse(await fs.readFile(reportPath,'utf8'));if(run.status==='running'){run.status='interrupted';run.liveOutcome='interrupted';run.livePersistenceWarning='Recovered the last saved scenario snapshot; the previous Studio process is no longer tracking this run.';}}catch(error){if(error.code!=='ENOENT')throw error;}
        }
        if(!run||run.folder!==folder){json(res,404,{error:'Qualification run not found.'});return;}
        const {rawOutput,controlFile,controlState,liveJournal,...safe}=run;
        if(qualificationRunPoll[3]){
          if(run.task!=='live'){json(res,400,{error:'Not a live qualification run.'});return;}
          let journal=liveJournal,warning=run.livePersistenceWarning??null;
          if(!journal&&run.liveJournalOnDisk){
            try{const saved=JSON.parse(await fs.readFile(path.join(root,'.falco-operations','qualification-runs',folder,`${id}.json`),'utf8'));journal=saved.liveJournal;if(!Array.isArray(journal))throw Error('Missing journal.');}
            catch{journal=null;warning='Full saved journal unavailable; exporting recent events and retained scenario results only.';}
          }
          json(res,200,{schemaVersion:2,worker:run.worker,runId:run.id,status:run.status,startedAt:run.startedAt,finishedAt:run.finishedAt,durationMs:run.durationMs,progress:run.progress,summary:liveRunSummary(run),scenarioLedger:run.liveScenarioLedger??[],selection:run.selection??null,terminal:run.liveTerminal??null,outcome:run.liveOutcome??null,evaluator:run.evaluator??{enabled:false},persistenceWarning:warning,events:journal??run.liveEvents??[],olderEventsOmitted:journal?run.liveJournalOmitted:run.liveEventsDropped??0,tokenScope:'observed in this execution'});return;
        }
        if(run.task==='live')safe.liveSummary=liveRunSummary(run);
        json(res,200,{run:safe});return;
      }
      const qualificationRunRoute=route.match(/^\/api\/projects\/([a-z0-9-]+)\/qualification\/runs$/);
      if(req.method==='POST'&&qualificationRunRoute){
        const [,folder]=qualificationRunRoute;const data=await receiveJson(req,8000);
        let suppliedCredentials=data.credentials&&typeof data.credentials==='object'?{...data.credentials}:data.credentials;
        if(data.credentials&&typeof data.credentials==='object')for(const binding of Object.keys(data.credentials))data.credentials[binding]='';
        data.credentials=undefined;
        let project,plan,env,savedResumeProfile=null;
        try{
          project=await readProject(root,folder);
          if(data.revision!==project.revision||data.confirmName!==project.name||data.accountId!==project.accountId){
            throw Object.assign(new Error('Qualification target changed. Reload the selected Worker and retry.'),{httpStatus:409});
          }
          if(data.task==='live'&&data.resumeLive===true){
            if(data.authorizeLive!==true)throw new Error('Live AI Qualification requires explicit authorization.');
            if(data.selection!=null)throw new Error('Selected-scenario runs cannot resume full qualification.');
            const q=await qualificationStatus(project);
            if(!q.suite||q.status==='STALE')throw Object.assign(new Error('Import the qualification suite for the current candidate before resuming Live AI Qualification.'),{httpStatus:409});
            const checkpoint=await inspectLiveCheckpoint({root,project,artifactHash:q.artifactHash,artifactHashAliases:await legacyCheckpointArtifactHashes(project),suiteHash:q.suiteHash});
            if(!checkpoint.available)throw Object.assign(new Error(checkpoint.reason||'No matching resumable Live AI checkpoint.'),{httpStatus:409});
            const cap=data.maxProviderRequests??data.maxChatRequests;
            if(!Number.isInteger(cap)||cap<1||cap>500||cap<=checkpoint.calls)throw new Error(`Authorize a cumulative provider HTTP attempt cap above the ${checkpoint.calls} already consumed, up to 500.`);
            savedResumeProfile=await loadLiveResumeProfile({root,folder,project});
            // The checkpoint owns the schedule; the vault only supplies credentials.
            // Never replace the operator's newly authorized cumulative request cap.
            const saved=checkpoint.schedule??(savedResumeProfile.available?savedResumeProfile.profile.settings:null);
            if(saved){
              data.scenarioDelayMs=saved.scenarioDelayMs;data.turnDelayMs=saved.turnDelayMs;data.fallbackDelayMs=saved.fallbackDelayMs;
              data.adaptiveQuotaHandling=saved.adaptiveQuotaHandling;data.maxRateLimitRetries=saved.maxRetries??saved.maxRateLimitRetries;
              data.evaluator=saved.evaluator;
            }
            if(savedResumeProfile.available){
              if(!data.evaluator?.enabled||data.evaluator.credentialSource!=='dedicated')delete savedResumeProfile.credentials.FALCO_EVALUATOR_API_KEY;
              suppliedCredentials={...savedResumeProfile.credentials,...(suppliedCredentials||{})};
            }
          }
          if(activeJobs.size||activeCloudMutation||authWork||runningOperations.size)throw Object.assign(new Error('Finish the current Factory operation before running Qualification tests.'),{httpStatus:409});
          if(activeQualificationRuns.has(folder))throw Object.assign(new Error('A Qualification test is already running for this project.'),{httpStatus:409});
          const testRoot=runner.testRoot||root;plan=await buildStudioTestTask({task:data.task,folder,project,root:testRoot,maxProviderRequests:data.maxProviderRequests??data.maxChatRequests,
            confirmName:data.confirmName,scenarioDelayMs:data.scenarioDelayMs,turnDelayMs:data.turnDelayMs,fallbackDelayMs:data.fallbackDelayMs,
            adaptiveQuotaHandling:data.adaptiveQuotaHandling!==false,maxRateLimitRetries:data.maxRateLimitRetries,resumeLive:data.resumeLive===true,selection:data.selection});
          if(data.task==='live'&&data.authorizeLive!==true)throw new Error('Live AI Qualification requires explicit authorization.');
          if(plan.selection){const q=await qualificationStatus(project);if(!q.suite||q.status==='STALE')throw Error('Import the qualification suite for the current candidate first.');selectDiagnosticSuite(q.suite,plan.selection);
            if(plan.selection.counted){const candidates=countedRerunCandidates(q);if(!candidates?.length||plan.selection.ids.some(id=>!candidates.includes(id)))throw Object.assign(new Error('A counted rerun accepts only scenarios that failed in the current full Live AI run.'),{httpStatus:409});}}
          if(data.task!=='live'&&suppliedCredentials!==undefined)throw new Error('Credentials are accepted only for Live AI Qualification.');
          env=data.task==='live'?createLiveQualificationEnvironment(project,suppliedCredentials??{},process.env,data.evaluator):testEnvironment(process.env);
          if(data.task==='live'&&data.selection==null&&data.rememberCredentials===true&&!savedResumeProfile?.available){
            await saveLiveResumeProfile({root,folder,project,settings:{scenarioDelayMs:data.scenarioDelayMs,turnDelayMs:data.turnDelayMs,
              fallbackDelayMs:data.fallbackDelayMs,adaptiveQuotaHandling:data.adaptiveQuotaHandling!==false,maxRateLimitRetries:data.maxRateLimitRetries,
              evaluator:JSON.parse(env.FALCO_QA_EVALUATOR_CONFIG??'{"enabled":false}')},credentials:Object.fromEntries(Object.entries(env).filter(([key])=>/(?:API_KEY)$/.test(key))),requestCap:data.maxProviderRequests??data.maxChatRequests});
          }
        }finally{
          if(suppliedCredentials&&typeof suppliedCredentials==='object')for(const binding of Object.keys(suppliedCredentials))suppliedCredentials[binding]='';
          if(savedResumeProfile?.credentials)for(const binding of Object.keys(savedResumeProfile.credentials))savedResumeProfile.credentials[binding]='';
        }
        const secretBindings=Object.keys(env).filter(key=>/(?:API_KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL)/i.test(key));
        const runId=randomUUID();
        const controlDir=path.join(root,'.falco-operations','qualification-runs',folder);
        await fs.mkdir(controlDir,{recursive:true});
        const controlFile=data.task==='live'?path.join(controlDir,`${runId}.control.json`):null;
        if(controlFile){await fs.writeFile(controlFile,JSON.stringify({paused:false,cancelled:false}),{mode:0o600});env.FALCO_QA_CONTROL_FILE=controlFile;}
        const run={id:runId,folder,worker:project.name,task:data.task,label:plan.label,status:'running',startedAt:new Date().toISOString(),finishedAt:null,
          exitCode:null,signal:null,timedOut:false,output:'',summary:null,failures:[],durationMs:null,command:plan.displayCommand,verbose:data.verbose===true,
          progress:null,liveEvents:[],liveEventsDropped:0,liveSummary:{providerAttempts:0,providerResponses:0,providerFailures:0,fallbackHttpAttempts:0,
            workerChatRequests:0,conversationTurns:0,rateLimitResponses:0,scenariosPassed:0,scenariosFailed:0},
          controlFile,controlState:{paused:false,cancelled:false},maxProviderRequests:plan.maxProviderRequests??null,scenarioDelayMs:plan.scenarioDelayMs??null,turnDelayMs:plan.turnDelayMs??null,
          fallbackDelayMs:plan.fallbackDelayMs??null,adaptiveQuotaHandling:plan.adaptiveQuotaHandling??null,maxRateLimitRetries:plan.maxRateLimitRetries??null};
        if(run.task==='live'){initializeLiveLedger(run);run.selection=plan.selection??null;run.evaluator=JSON.parse(env.FALCO_QA_EVALUATOR_CONFIG??'{"enabled":false}');}
        qualificationRuns.set(run.id,run);activeQualificationRuns.add(folder);
        while(qualificationRuns.size>30){const oldest=[...qualificationRuns.values()].find(item=>item.status!=='running');if(!oldest)break;qualificationRuns.delete(oldest.id);}
        let child,rawOutput='',truncated=false;const started=Date.now();
        const streams={stdout:{decoder:new StringDecoder('utf8'),line:''},stderr:{decoder:new StringDecoder('utf8'),line:''}};
        let pendingSnapshot=Promise.resolve();
        const snapshotPath=path.join(controlDir,`${run.id}.json`);
        const persistLiveSnapshot=()=>{
          if(run.task!=='live')return;
          // Snapshot once per scenario and at run completion, not once per HTTP request.
          // Private local files retain the entire sanitized journal independently of the view.
          const {controlFile:omitFile,controlState:omitState,...safe}=run;
          const snapshot=structuredClone({...safe,liveSummary:liveRunSummary(run)});
          pendingSnapshot=pendingSnapshot.catch(()=>{}).then(()=>atomicJson(snapshotPath,snapshot)).catch(()=>{run.livePersistenceWarning='Could not save an intermediate local report.';});
        };
        const redactKnownSecrets=value=>{
          if(typeof value==='string'){
            for(const binding of secretBindings){const secret=env[binding];if(typeof secret==='string'&&secret.length>=8)value=value.split(secret).join('[REDACTED]');}
            return value;
          }
          if(Array.isArray(value))return value.map(redactKnownSecrets);
          if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,redactKnownSecrets(v)]));
          return value;
        };
        const parseLiveLine=line=>{
          if(run.task!=='live'||typeof line!=='string')return;
          const progressMarker='FALCO_LIVE_PROGRESS ';
          const progressAt=line.indexOf(progressMarker);
          if(progressAt>=0){
            try{
              const value=redactKnownSecrets(JSON.parse(line.slice(progressAt+progressMarker.length)));
              if(value&&typeof value.phase==='string'){
                const safe={phase:String(value.phase).slice(0,40),completedCases:Number.isSafeInteger(value.completedCases)?value.completedCases:0,
                  totalCases:Number.isSafeInteger(value.totalCases)?value.totalCases:0,calls:Number.isSafeInteger(value.calls)?value.calls:0,
                  maxRequests:Number.isSafeInteger(value.maxRequests)?value.maxRequests:0,
                  scenarioDelayMs:Number.isSafeInteger(value.scenarioDelayMs)?value.scenarioDelayMs:5_000,
                  turnDelayMs:Number.isSafeInteger(value.turnDelayMs)?value.turnDelayMs:1_000,
                  fallbackDelayMs:Number.isSafeInteger(value.fallbackDelayMs)?value.fallbackDelayMs:1_000,
                  conversationTurns:Number.isSafeInteger(value.conversationTurns)?value.conversationTurns:0,
                  workerChatRequests:Number.isSafeInteger(value.workerChatRequests)?value.workerChatRequests:0,
                  providerHttpAttempts:Number.isSafeInteger(value.providerHttpAttempts)?value.providerHttpAttempts:0,
                  providerResponses:Number.isSafeInteger(value.providerResponses)?value.providerResponses:0,
                  providerFailures:Number.isSafeInteger(value.providerFailures)?value.providerFailures:0,
                  fallbackHttpAttempts:Number.isSafeInteger(value.fallbackHttpAttempts)?value.fallbackHttpAttempts:0,
                  evaluatorHttpAttempts:Number.isSafeInteger(value.evaluatorHttpAttempts)?value.evaluatorHttpAttempts:0,
                  rateLimitResponses:Number.isSafeInteger(value.rateLimitResponses)?value.rateLimitResponses:0,
                  adaptiveQuotaHandling:value.adaptiveQuotaHandling!==false,
                  nextRequestInMs:Number.isFinite(value.nextRequestInMs)?Math.max(0,Math.floor(value.nextRequestInMs)):0,
                  ...(typeof value.caseId==='string'?{caseId:value.caseId.slice(0,100)}:{}),
                  ...(typeof value.provider==='string'?{provider:value.provider.slice(0,40)}:{}),
                  ...(typeof value.model==='string'?{model:value.model.slice(0,100)}:{}),
                  ...(typeof value.fallback==='boolean'?{fallback:value.fallback}:{}),
                  ...(Number.isInteger(value.tier)?{tier:value.tier}:{}),
                  ...(Number.isInteger(value.retryAttempt)?{retryAttempt:value.retryAttempt}:{}),
                  ...(Number.isInteger(value.maxRetries)?{maxRetries:value.maxRetries}:{}),
                  ...(Number.isInteger(value.scenarioAttempt)?{scenarioAttempt:value.scenarioAttempt}:{}),
                  ...(Number.isInteger(value.maxScenarioAttempts)?{maxScenarioAttempts:value.maxScenarioAttempts}:{}),
                  ...(Number.isInteger(value.nextScenarioAttempt)?{nextScenarioAttempt:value.nextScenarioAttempt}:{}),
                  ...(typeof value.quotaType==='string'?{quotaType:value.quotaType.slice(0,30)}:{}),
                  ...(Number.isFinite(value.elapsedMs)?{elapsedMs:Math.max(0,Math.floor(value.elapsedMs))}:{}),
                  ...(Number.isFinite(value.totalWaitMs)?{totalWaitMs:Math.max(0,Math.floor(value.totalWaitMs))}:{}),
                  ...(Number.isFinite(value.currentWaitMs)?{currentWaitMs:Math.max(0,Math.floor(value.currentWaitMs))}:{}),
                  ...(Number.isFinite(value.observedMinimumGapMs)?{observedMinimumGapMs:Math.max(0,Math.floor(value.observedMinimumGapMs))}:{}),
                  ...(Number.isInteger(value.intervalViolations)?{intervalViolations:value.intervalViolations}:{}),
                  ...(typeof value.message==='string'?{message:value.message.slice(0,180)}:{})};
                run.progress=safe;run.progressUpdatedAt=new Date().toISOString();
              }
            }catch{}
          }
          const eventMarker='FALCO_LIVE_EVENT ';
          const eventAt=line.indexOf(eventMarker);
          if(eventAt>=0){
            try{
              const event=normalizeLiveDiagnosticEvent(redactKnownSecrets(JSON.parse(line.slice(eventAt+eventMarker.length))));
              if(event){
                recordLiveEvent(run,event);
                if(['scenario_passed','scenario_failed','scenario_interrupted','scenario_retry_scheduled'].includes(event.type))persistLiveSnapshot();
              }
            }catch{}
          }
        };
        const append=(chunk,stream='stdout')=>{
          const state=streams[stream];const text=typeof chunk==='string'?chunk:state.decoder.write(chunk);rawOutput+=text;
          if(run.task==='live'){
            const lines=(state.line+text).split(/\r?\n/);state.line=lines.pop()??'';
            for(const line of lines)parseLiveLine(line);
            if(run.progress){
              const p=run.progress,remaining=Math.ceil((p.nextRequestInMs||0)/1000);
              run.output=`Live AI qualification · ${p.completedCases}/${p.totalCases} scenarios · ${p.providerHttpAttempts||p.calls}/${p.maxRequests} provider HTTP attempts · ${p.workerChatRequests||0} Worker chat requests\nPacing: ${Math.round((p.scenarioDelayMs||60000)/1000)}s between scenarios · ${Math.round((p.turnDelayMs||3000)/1000)}s between turns · ${Math.round((p.fallbackDelayMs||1000)/1000)}s fallback delay\nStage: ${p.phase}${p.caseId?` · ${p.caseId}`:''}${p.provider?` · ${p.provider}${p.model?' / '+p.model:''}`:''}${p.paused?' · PAUSED':''}${remaining?` · next wait ${remaining}s`:''}${p.retryAttempt?` · retry ${p.retryAttempt}/${p.maxRetries}`:''}`;
            }
          }
          if(Buffer.byteLength(rawOutput,'utf8')>2_000_000){rawOutput=rawOutput.slice(-1_800_000);truncated=true;}
        };
        const persist=async(finalStatus=run.status)=>{
          for(const state of Object.values(streams)){const tail=state.decoder.end();rawOutput+=tail;if(run.task==='live'&&(state.line||tail))parseLiveLine(state.line+tail);state.line='';}
          await pendingSnapshot.catch(()=>{});
          const fullOutput=sanitizeTestOutput(rawOutput,env,2_000_000);
          rawOutput='';
          for(const binding of secretBindings)env[binding]='';
          run.durationMs=Date.now()-started;run.finishedAt=new Date().toISOString();
          const tapTask=['providers','runtime','regression'].includes(run.task);
          if(tapTask){
            run.summary=tapSummary(fullOutput);run.failures=parseTapFailures(fullOutput,{maxFailures:100});
            const reportDir=path.join(root,'.falco-operations','qualification-runs',folder);
            try{
              await fs.mkdir(reportDir,{recursive:true});
              const logName=`${run.id}.tap`;
              await fs.writeFile(path.join(reportDir,logName),fullOutput,{mode:0o600});
              run.logFile=path.relative(root,path.join(reportDir,logName)).split(path.sep).join('/');
            }catch{run.logFile=null;}
            run.logTruncated=truncated;
            run.output=run.verbose?fullOutput:formatTapResult(fullOutput,{label:run.label,status:finalStatus,durationMs:run.durationMs,logFile:run.logFile,truncated});
          }else{
            run.output=run.task==='live'?fullOutput.split(/\r?\n/).filter(line=>!line.startsWith('FALCO_LIVE_PROGRESS ')&&!line.startsWith('FALCO_LIVE_EVENT ')).join('\n'):fullOutput;
            if(run.summary===null)run.summary=tapSummary(fullOutput);
            run.failures=parseTapFailures(fullOutput);
          }
          if(truncated)run.output='[Earlier output truncated. Showing the most recent diagnostics.]\n'+run.output;
          if(run.task==='live'){run.liveSummary=liveRunSummary(run);run.liveOutcome=finalStatus==='cancelled'?'cancelled':run.liveTerminal?.type==='run_completed_with_failures'?'completed_with_failures':run.liveTerminal?.type==='run_completed'&&finalStatus==='passed'?'completed':run.liveTerminal?.type==='run_interrupted'&&run.liveTerminal.resumeEligible===true?(run.liveTerminal.retryable===true?'retryable_interruption':'interrupted'):finalStatus==='passed'?'completed':'interrupted';}
          run.rawOutput=undefined;run.verbose=undefined;if(controlFile)await fs.rm(controlFile,{force:true}).catch(()=>{});
          try{
            const reportDir=path.join(root,'.falco-operations','qualification-runs',folder);await fs.mkdir(reportDir,{recursive:true});
            const {controlFile:omitControlFile,controlState:omitControlState,...persistedRun}=run;await atomicJson(path.join(reportDir,`${run.id}.json`),{...persistedRun,status:finalStatus});
            if(run.task==='live'){run.liveJournalOnDisk=true;delete run.liveJournal;}
          }catch{run.livePersistenceWarning='Could not persist final report; export it before closing Studio.';}
          finally{run.status=finalStatus;activeQualificationRuns.delete(folder);}
        };
        let finalized=false,timeout=null;
        const finish=async(status,code=null,signal=null)=>{if(finalized)return;finalized=true;if(timeout)clearTimeout(timeout);run.exitCode=code;run.signal=signal;await persist(status);};
        try{
          child=(runner.spawn||spawn)(plan.command,plan.args,{cwd:plan.cwd||testRoot,env,shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']});
          child.stdout.on('data',chunk=>append(chunk,'stdout'));child.stderr.on('data',chunk=>append(chunk,'stderr'));
          timeout=setTimeout(()=>{run.timedOut=true;try{child.kill('SIGTERM');}catch{};const hard=setTimeout(()=>{if(!finalized)try{child.kill('SIGKILL');}catch{};},5000);hard.unref?.();},plan.timeoutMs);
          child.once('error',error=>{append(`\nRunner error: ${error.message}`);void finish('failed');});
          child.once('close',(code,signal)=>{
            const resumableInterruption=run.task==='live'&&run.liveTerminal?.type==='run_interrupted'&&run.liveTerminal.resumeEligible===true;
            void finish(run.controlState?.cancelled?'cancelled':code===0&&!run.timedOut?'passed':resumableInterruption?'interrupted':'failed',Number.isInteger(code)?code:null,signal||null);
          });
        }catch(error){append(`\nRunner error: ${error.message}`);await finish('failed');}
        json(res,202,{run:{id:run.id,folder:run.folder,worker:run.worker,task:run.task,label:run.label,status:run.status,startedAt:run.startedAt,command:run.command}});return;
      }
      const qualificationRoute=route.match(/^\/api\/projects\/([a-z0-9-]+)\/qualification$/);
      if(qualificationRoute&&['GET','POST'].includes(req.method)){
        const project=await readProject(root,qualificationRoute[1]);
        if(req.method==='GET'){json(res,200,await qualificationStatus(project));return;}
        const data=await receiveJson(req,512000);
        if(data.revision!==project.revision||data.confirmName!==project.name||data.accountId!==project.accountId)throw Error('Qualification target changed. Reload the selected Worker.');
        const result=await workspaceMutation(async()=>{
          if(data.operation==='import')return importQualification(project,data.suite);
          if(data.operation==='manual')return recordManual(project,data.result);
          if(data.operation==='approve'||data.operation==='revoke')return approveQualification(project,{confirmation:data.confirmName,operator:data.operator,revoke:data.operation==='revoke'});
          throw Error('Unsupported qualification operation. Automated gates run only via trusted local CLI.');
        });
        json(res,200,result);return;
      }
      const telemetrySettingsRoute=route.match(/^\/api\/projects\/([a-z0-9-]+)\/telemetry-settings$/);
      if(req.method==='POST'&&telemetrySettingsRoute){
        const data=await receiveJson(req,16000),project=await readProject(root,telemetrySettingsRoute[1]);
        if(data.revision!==project.revision||data.confirmName!==project.name||data.accountId!==project.accountId)throw Error('Telemetry target changed. Reload the selected Worker.');
        const saved=await workspaceMutation(()=>saveTelemetryCandidate(project,data.telemetry));
        json(res,200,{project:saved,remoteResourcesChanged:false});return;
      }
      const telemetryRoute=route.match(/^\/api\/projects\/([a-z0-9-]+)\/telemetry$/);
      if(req.method==='POST'&&telemetryRoute){
        const data=await receiveJson(req,16000);
        const project=await readProject(root,telemetryRoute[1]);
        if(data.revision!==project.revision||data.confirmName!==project.name||data.accountId!==project.accountId)throw Error('Telemetry query target changed. Reload the selected Worker.');
        const session=await logSession(project.accountId,()=>sessionFor(project));
        const page=await queryTelemetry(project,session,data);
        json(res,200,page);return;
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
        } catch (error) {
          const detail = String(error?.message || 'Unknown runtime source mismatch').slice(0, 240);
          json(res, 200, { state:'manual_review', files:[], message:`Manual source review required: ${detail} Automatic replacement is limited to exact reviewed Factory fingerprints; customized or unknown source is never overwritten.` });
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
          const cloneName = canonicalWorkerName(data.name, project.name.startsWith('fox-') ? 'fox' : 'falco');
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
      if (req.method === 'POST' && route === '/api/provider-check') {
        const data = await receiveJson(req);
        if (data.authorize !== true) throw new Error('Confirm one bounded provider request.');
        let checked;
        try { checked = await workspaceMutation(() => providerTest(data)); }
        finally { data.apiKey = ''; }
        json(res, 200, checked); return;
      }
      if (req.method === 'POST' && route === '/api/copilot/telemetry') {
        const data=await receiveJson(req,20_000);
        try{await recordCopilotLifecycleEvent(root,data);json(res,202,{accepted:true});}
        catch(error){json(res,error.statusCode||500,{error:safeCopilotText(error.message,240)||'Telemetry event could not be saved.',code:'copilot_telemetry_failed'});}
        return;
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
        const copilotActionRequestId=req.headers['x-falco-copilot-action-request-id'];
        if(copilotActionRequestId!==undefined&&!validCopilotRequestId(copilotActionRequestId)){
          json(res,400,{error:'invalid_copilot_action_request_id'});return;
        }
        const requestSignature=copilotActionRequestId?copilotRequestSignature(data):null;
        if(copilotActionRequestId){
          let index;
          try{index=await readCopilotActionIndex();}catch(error){json(res,error.httpStatus||503,{error:safeCopilotText(error.message,300)||'Copilot idempotency history is unavailable.',code:error.code||'copilot_idempotency_store_unavailable'});return;}
          const previous=copilotActionJobs.get(copilotActionRequestId)||index.find(entry=>entry.requestId===copilotActionRequestId);
          if(previous){
            if(previous.signature!==requestSignature){json(res,409,{error:'copilot_action_request_id_reused',code:'copilot_action_request_id_reused'});return;}
            if(previous.job){json(res,202,{job:safeJob(previous.job),reused:true});return;}
            try{
              const history=await operations(root,previous.name);
              const saved=history.find(item=>item.id===previous.jobId||item.copilotActionRequestId===copilotActionRequestId);
              if(saved){json(res,202,{job:safeJob(saved),reused:true});return;}
            }catch(error){json(res,503,{error:'Could not reconcile the previously accepted Copilot operation.',code:'copilot_action_request_id_already_processed'});return;}
            json(res,409,{error:'This Copilot action request ID was already processed, but its operation record is unavailable. Inspect Cloudflare and local state; do not retry.',code:'copilot_action_request_id_already_processed'});return;
          }
        }
        const selected = await workspaceMutation(async () => {
          if (managedOperations.has(data.mode) && (data.mode !== 'deploy' || typeof data.folder === 'string')) {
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
              if (data.mode === 'settings') resolveManagedFallbackSettings(project, changes, data);
              else if (data.fallbackChainKeys !== undefined && Object.keys(normalizeFallbackChainKeys(data.fallbackChainKeys)).length) {
                throw new Error('Ordered fallback credentials are accepted only when saving provider settings.');
              }
            } else if (data.fallbackChainKeys !== undefined && Object.keys(normalizeFallbackChainKeys(data.fallbackChainKeys)).length) {
              throw new Error('Ordered fallback credentials are accepted only when saving provider settings.');
            }
            if (data.apiKey && !['deploy','settings','replace-secret'].includes(data.mode)) throw new Error('A provider key is not accepted for this operation.');
            if (data.fallbackApiKey && !['deploy','settings','replace-fallback-secret'].includes(data.mode)) throw new Error('A fallback provider key is not accepted for this operation.');
            const job = { id: randomUUID(), operation: data.mode, mode: 'deploy', status: 'queued',
              name: project.name, authProfile: project.authProfile || '', accountId: project.accountId, business: project.business, output: project.output, historyEnabled: project.historyEnabled === true, events: [], createdAt: new Date().toISOString() };
            const signal=startTrackedJob(job);
            job.copilotActionRequestId=copilotActionRequestId;
            try{await rememberCopilotJob(job,requestSignature);}catch(error){cancellation.get(job.id)?.abort();cancellation.delete(job.id);activeJobs.delete(job.id);jobs.delete(job.id);throw error;}
            if(copilotActionRequestId)emit(job,'copilot','Linked to the original Copilot action request.');
            return { job, start: signal => startManagedJob(job, data, signal), signal };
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
          const signal=startTrackedJob(job);
          job.copilotActionRequestId=copilotActionRequestId;
          try{await rememberCopilotJob(job,requestSignature);}catch(error){cancellation.get(job.id)?.abort();cancellation.delete(job.id);activeJobs.delete(job.id);jobs.delete(job.id);throw error;}
          if(copilotActionRequestId)emit(job,'copilot','Linked to the original Copilot action request.');
          return { job, start: signal => startJob(job, c, apiKey, fallbackApiKey, fallbackPrecheck, signal), signal };
        }, true);
        if(selected.reused){json(res,202,{job:safeJob(selected.job),reused:true});return;}
        await storeJob(selected.job);
        json(res, 202, { job: safeJob(selected.job) });
        const work = selected.start(selected.signal);
        runningOperations.add(work);
        void work.finally(() => runningOperations.delete(work));
        return;
      }
      const jobDiagnostics = route.match(/^\/api\/jobs\/([0-9a-f-]{36})\/diagnostics$/);
      if (req.method === 'GET' && jobDiagnostics) {
        const validOrigin = !req.headers.origin || [`http://127.0.0.1:${listenPort}`, `http://localhost:${listenPort}`].includes(req.headers.origin);
        if (!validOrigin || req.headers['x-falco-local-token'] !== secretToken) {
          json(res, 403, { error: 'Local diagnostics request rejected. Reload Samy Studio and retry.' }); return;
        }
        const id = jobDiagnostics[1];
        let job = jobs.get(id);
        if (!job) job = (await operations(root, u.searchParams.get('name') || undefined)).find(record => record.id === id);
        if (!job) { json(res, 404, { error: 'Operation not found.' }); return; }
        const diagnostics = normalizeDiagnostics(job.diagnostics) ?? await readOperationDiagnostics(root, job.name, id);
        if (!diagnostics) { json(res, 404, { error: 'Raw diagnostics are not available for this operation.' }); return; }
        json(res, 200, { diagnostics }); return;
      }
      const jobGet = route.match(/^\/api\/jobs\/([0-9a-f-]{36})$/);
      if (req.method === 'GET' && jobGet) {
        const job = jobs.get(jobGet[1]) ?? (await operations(root, u.searchParams.get('name'))).find(record => record.id === jobGet[1]);
        if (!job) { json(res, 404, { error: 'Operation not found.' }); return; }
        // Do not expose a terminal status until the project lock and active-job guard are released.
        const snapshot=safeJob(job);
        if(activeJobs.has(job.id)&&!['queued','working'].includes(snapshot.status))snapshot.status='working';
        json(res, 200, { job: snapshot }); return;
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
          if (!/^[a-f0-9]{32}$/i.test(request.accountId || '') || !/^(?:falco|fox)-[a-z0-9-]{1,62}$/.test(request.name || '')) throw new Error('Select a valid Falco Worker and Cloudflare account.');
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
        let content = await fs.readFile(path.join(UI_DIR, file));
        if (route === '/') content = Buffer.from(content.toString('utf8').replaceAll('__SAMY_STUDIO_VERSION__', VERSION));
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
      json(res, err.httpStatus || 400, { error: String(err.message || 'Unexpected error').slice(0, 700), ...(typeof err.code==='string'?{code:err.code}:{}), ...(Number.isInteger(err.upstreamStatus)?{upstreamStatus:err.upstreamStatus}:{}) });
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
