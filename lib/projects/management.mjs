import {candidateHash,assertQualifiedPromotion} from './qualification.mjs';
import {applyTelemetry,normalizeTelemetry,updateTelemetryFingerprint} from './observability.mjs';
import { emptyExamples, assertExamplesRuntime } from '../runtime/examples.mjs';
import { exampleUsage } from '../../templates/worker/src/examples.mjs';
import { contentUsage, needsExpandedKvRuntime } from '../../templates/worker/src/action-contract.mjs';
import { verifyBundle } from '../runtime/bundle-preflight.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DEFAULT_MODELS } from '../shared/args.mjs';
import { budgetConfig } from '../../templates/worker/src/operations.mjs';
import { asGenerateConfig, previewChanges } from './projects.mjs';
import { configureBudget } from './generate.mjs';
import { atomicJson, optionalStat, withProjectLock } from './project-files.mjs';
import { validateOrigin } from '../runtime/origins.mjs';
import { runWrangler, getCloudflareSession, actualWorkerUrl, withDeploymentSecret, cfGet } from '../cloudflare/deploy.mjs';
import { assertRemote, deploymentLedger, saveRemote, trackExpectedDeployment, uuidPattern, readRemote } from '../cloudflare/remote-state.mjs';
import { smoke } from '../shared/smoke.mjs';
import { zipFiles } from '../shared/zip.mjs';
import { providerKeyName } from '../providers/provider-keys.mjs';
import { normalizeFallbackChain } from '../shared/fallback-chain.mjs';

const managedSettings = ['business','provider','model','rateLimit','mockReply','observability','budget',
  'fallbackEnabled','fallbackProvider','fallbackModel','fallbackOnRateLimit'];

export function restoreProposal(project, snapshot, full = false) {
  if (full) throw new Error('Local history stores previous content only. Restore provider, origins and other settings separately.');
  const saved = snapshot.content ?? snapshot.config;
  if (!saved || typeof saved.faq !== 'string' || typeof saved.instructions !== 'string') throw new Error('This history entry does not contain restorable knowledge.');
  const changes = { faq: saved.faq, instructions: saved.instructions, actions: saved.actions ?? [], examples: saved.examples ?? emptyExamples(), sections: null };
  const diff = previewChanges(project, changes);
  diff.settings = managedSettings.filter(key => Object.hasOwn(changes, key) && JSON.stringify(changes[key]) !== JSON.stringify(project[key]))
    .map(key => ({ field: key, before: project[key], after: changes[key] }));
  diff.changed ||= diff.settings.length > 0 || JSON.stringify(project.sections ?? null) !== JSON.stringify(changes.sections);
  return { changes, diff };
}

export function settingsProposal(project, raw) {
  const provider = raw.provider ?? project.provider;
  if (!Object.hasOwn(DEFAULT_MODELS, provider) || (provider === 'mock' && project.provider !== 'mock')) throw new Error('Choose OpenAI, Gemini or Anthropic. Mock is retained only for existing legacy projects.');
  const model = raw.model ?? (provider === project.provider ? project.model : DEFAULT_MODELS[provider]);
  if (typeof model !== 'string' || !/^[\w.:-]{2,100}$/.test(model)) throw new Error('Invalid AI model identifier.');
  const telemetry = raw.telemetry === undefined ? undefined : normalizeTelemetry(raw.telemetry);
  const observability = telemetry ? telemetry.profile!=='off' : raw.observability ?? project.observability;
  if (typeof observability !== 'boolean') throw new Error('Invalid observability setting.');
  const budget = Object.hasOwn(raw, 'budget') ? budgetConfig(raw.budget) : project.budget;
  const fallbackEnabled = raw.fallbackEnabled ?? project.fallbackEnabled ?? false;
  if (typeof fallbackEnabled !== 'boolean') throw new Error('Invalid fallback policy.');
  // When the ordered chain is explicitly supplied it is authoritative. The legacy
  // provider/model selectors must not silently erase a newly edited chain.
  let fallbackChain = normalizeFallbackChain(
    Object.hasOwn(raw, 'fallbackChain') ? raw.fallbackChain : (project.fallbackChain ?? []));
  if (!Object.hasOwn(raw, 'fallbackChain') &&
      ((Object.hasOwn(raw, 'fallbackProvider') && raw.fallbackProvider !== project.fallbackProvider) ||
       (Object.hasOwn(raw, 'fallbackModel') && raw.fallbackModel !== project.fallbackModel))) {
    fallbackChain = [];
  }
  const fallbackProviders = new Set(['openai','gemini','anthropic']);
  const fallbackProvider = fallbackChain[0]?.provider ||
    (fallbackEnabled ? (raw.fallbackProvider ?? project.fallbackProvider ?? 'gemini') : (project.fallbackProvider ?? 'gemini'));
  const fallbackModel = fallbackChain[0]?.model ||
    (fallbackEnabled ? (raw.fallbackModel ?? project.fallbackModel ?? '') : (project.fallbackModel ?? ''));
  const fallbackOnRateLimit = fallbackChain.length ? false :
    (fallbackEnabled ? (raw.fallbackOnRateLimit ?? project.fallbackOnRateLimit ?? false) : false);
  if (typeof fallbackOnRateLimit !== 'boolean') throw new Error('Invalid fallback policy.');
  if (fallbackEnabled && !fallbackChain.length &&
      (!fallbackProviders.has(fallbackProvider) || typeof fallbackModel !== 'string' || !/^[\w.:-]{2,100}$/.test(fallbackModel))) {
    throw new Error('Choose a supported fallback provider and a valid model identifier.');
  }
  return { provider, model, observability, ...(telemetry?{telemetry}:{}), budget, fallbackEnabled, fallbackProvider, fallbackModel, fallbackOnRateLimit,
    fallbackChain, fallbackSecretConfigured: project.fallbackSecretConfigured === true };
}

export async function updateSettings(project, config) {
  const file = path.join(project.output, 'wrangler.json');
  const wrangler = JSON.parse(await fs.readFile(file, 'utf8'));
  if (wrangler.name !== project.name || wrangler.account_id !== project.accountId) throw new Error('Worker target changed before saving settings.');
  Object.assign(wrangler.vars, { BUSINESS_NAME: config.business, PROVIDER: config.provider, MODEL: config.model,
    MOCK_REPLY: config.mockReply, FALCO_TELEMETRY: String(config.observability),
    FALCO_FALLBACK_ENABLED:String(config.fallbackEnabled===true),
    FALCO_FALLBACK_PROVIDER:config.fallbackProvider || '',
    FALCO_FALLBACK_MODEL:config.fallbackModel || '',
    FALCO_FALLBACK_ON_RATE_LIMIT:String(config.fallbackEnabled===true&&config.fallbackOnRateLimit===true),
    FALCO_FALLBACK_SECRET_CONFIGURED:String(config.fallbackSecretConfigured===true) });
  if(config.fallbackChain?.length) wrangler.vars.FALCO_FALLBACK_CHAIN_JSON=JSON.stringify(config.fallbackChain);
  else delete wrangler.vars.FALCO_FALLBACK_CHAIN_JSON;
  const rate = wrangler.ratelimits?.find(binding => binding.name === 'CHAT_RATE_LIMITER');
  if (rate) rate.simple.limit = config.rateLimit;
  if(config.telemetry && JSON.stringify(config.telemetry)!==JSON.stringify(project.telemetry)) {
    if(config.telemetry.profile!=='off' && !(await optionalStat(path.join(project.output,'src/telemetry.mjs')))) throw Error('Upgrade runtime before enabling new observability profiles.');
    applyTelemetry(wrangler,config.telemetry);
  }
  else if(config.observability!==project.observability) applyTelemetry(wrangler,{profile:config.observability?'basic':'off',samplingRate:0.1});
  updateTelemetryFingerprint(wrangler);
  configureBudget(wrangler, config.budget);
  await atomicJson(file, wrangler);
}

export function normalizeSections(sections) {
  if (!Array.isArray(sections) || sections.length > 20) throw new Error('Use up to 20 knowledge sections.');
  const titles = new Set();
  return sections.map(section => {
    const { title, type, text } = section ?? {};
    if (typeof title !== 'string' || !title.trim() || title.length > 100 || /[\u0000-\u001f]/.test(title) || titles.has(title.trim()) ||
        !['faq','instructions'].includes(type) || typeof text !== 'string' || text.includes('\0')) throw new Error('Each section needs a unique title, type, and valid text.');
    titles.add(title.trim());
    return { title: title.trim(), type, text };
  });
}

export function compileSections(raw) {
  const sections = normalizeSections(raw);
  const join = type => sections.filter(section => section.type === type).map(({ title, text }) => '## ' + title + '\n\n' + text.trim()).join('\n\n');
  return { sections, faq: join('faq'), instructions: join('instructions') };
}

export async function saveSections(project, value) {
  await atomicJson(path.join(project.output, '.falco-sections.json'), value === null ? null : normalizeSections(value));
}

export function architecture(project) {
  const usage = contentUsage(project.knowledgeMode,project);
  const embedded = contentUsage('embedded',project);
  return {...usage, examples:exampleUsage(project.knowledgeMode,project,project.examples??emptyExamples()), approximateContextTokens:usage.approximateTokens,
    kvReadsPerChat:project.knowledgeMode === 'kv' ? 1 : 0,
    recommendation: embedded.used > embedded.limit ? 'Content exceeds the shared Embedded budget. Keep KV or reduce content.'
      : embedded.contentWarning ? 'Content is at least 80% of the shared Embedded budget.' : 'Embedded fits this content. Consider KV for independent knowledge publication.' };
}

export async function verifyCustomDomain(project, url, session) {
  const origin = validateOrigin(url);
  if (!origin.startsWith('https://')) throw new Error('Use a registered HTTPS Worker custom domain.');
  const lookup = await cfGet(session, '/workers/domains?hostname=' + encodeURIComponent(new URL(origin).hostname));
  if (!lookup.found || !lookup.result?.some(domain => domain.hostname === new URL(origin).hostname && domain.service === project.name && ['production', undefined].includes(domain.environment))) {
    throw new Error('This HTTPS domain is not registered to the selected Worker in Cloudflare.');
  }
  return origin;
}

const allowedExport = [
  'wrangler.json','package.json','package-lock.json','README.md','.gitignore','.falco-generated.json','.falco-runtime.json',
  '.falco-sections.json','.falco-knowledge.json','src/entry.mjs','src/operations.mjs','src/budget-object.mjs','src/index.mjs',
  'src/business-context.mjs','src/telemetry.mjs','src/examples.mjs','src/examples-data.mjs','src/action-contract.mjs','src/knowledge-store.mjs','src/client-actions.mjs','src/providers/index.mjs','src/providers/orchestrator.mjs','src/providers/mock.mjs',
  'src/providers/openai.mjs','src/providers/gemini.mjs','src/providers/anthropic.mjs','src/providers/shared.mjs'
];
export async function exportProject(project) {
  const entries = new Map();
  for (const file of allowedExport) {
    const target = path.join(project.output, file);
    const stat = await optionalStat(target);
    if (!stat) continue;
    if (!stat.isFile()) throw new Error('Backup contains a non-regular managed file.');
    if (file === 'wrangler.json') {
      const config = JSON.parse(await fs.readFile(target, 'utf8'));
      const fields = ['BUSINESS_NAME','PROVIDER','MODEL','MOCK_REPLY','KNOWLEDGE_MODE','ALLOWED_ORIGIN','ALLOWED_ORIGINS','CLIENT_ACTIONS_JSON','FALCO_TELEMETRY','FALCO_BUDGET','FALCO_EXAMPLES_SHA',
        'FALCO_FALLBACK_ENABLED','FALCO_FALLBACK_PROVIDER','FALCO_FALLBACK_MODEL','FALCO_FALLBACK_ON_RATE_LIMIT',
        'FALCO_FALLBACK_CHAIN_JSON','FALCO_TELEMETRY_CONFIG','FALCO_WORKER_NAME','FALCO_CONFIG_SHA'];
      config.vars = Object.fromEntries(Object.entries(config.vars ?? {}).filter(([key]) => fields.includes(key)));
      delete config.env;
      entries.set(file, JSON.stringify(config, null, 2));
    } else entries.set(file, await fs.readFile(target));
  }
  return zipFiles(entries);
}

export async function stageDeployment(project, { session, signal, smokeCheck = smoke, wrangler = runWrangler, apiKey, fallbackApiKey, fallbackChainKeys = {}, preserveFallbackBindings = null, config = project, sessionProvider = getCloudflareSession, remoteReader = readRemote, cloudflareGet = cfGet } = {}) {
  session ??= await sessionProvider(project, { signal, wrangler });
  if (!config.checkProvider && config.provider !== 'mock') throw new Error('Authorize one live provider call to verify a staged version.');
  const remote = await assertRemote(project, session, { remoteReader });
  const state = await cloudflareGet(session, '/workers/scripts/' + encodeURIComponent(project.name) + '/subdomain');
  if (!state.result?.previews_enabled) throw new Error('Enable Cloudflare version URLs for this Worker and review the updated remote baseline first.');
  await assertExamplesRuntime(config,JSON.parse(await fs.readFile(path.join(project.output,'wrangler.json'),'utf8')));
  if (wrangler === runWrangler) await verifyBundle(project,{wrangler,signal});
  const chain=Array.isArray(config.fallbackChain)?config.fallbackChain:[];
  const preserved=new Set(Array.isArray(preserveFallbackBindings)?preserveFallbackBindings:
    config.fallbackSecretConfigured===true?chain.map(entry=>entry.secretBinding):[]);
  const chainReady=chain.length>0&&chain.every(entry=>(typeof fallbackChainKeys[entry.secretBinding]==='string'&&fallbackChainKeys[entry.secretBinding].length>0)||
    (config.fallbackSecretConfigured===true&&preserved.has(entry.secretBinding)));
  if(config.fallbackEnabled&&chain.length&&!chainReady)throw new Error('The ordered fallback chain is missing one or more configured secret bindings.');
  if(config.fallbackEnabled&&!chain.length&&!fallbackApiKey&&config.fallbackSecretConfigured!==true)throw new Error('Fallback is enabled but its secret is not configured. Enter the fallback API key before staging.');
  const artifactHash=await candidateHash(project);
  const result = await withDeploymentSecret(config,apiKey,flags=>wrangler(['versions','upload','--config','wrangler.json',...flags],
    {cwd:project.output,accountId:project.accountId,authProfile:project.authProfile,signal}),fallbackApiKey,chainReady?fallbackChainKeys:{});
  if (result.code !== 0) throw new Error('Version upload failed. First-time bindings or structural migrations may require a regular guarded deployment.');
  const id = result.stdout.match(/Worker Version ID:\s*([a-f0-9-]{36})/i)?.[1];
  const url = result.stdout.match(/Version Preview URL:\s*(https:\/\/[a-z0-9.-]+\.workers\.dev)\b/i)?.[1];
  if (!uuidPattern.test(id ?? '') || !url || !new URL(url).hostname.startsWith(id.slice(0, 8) + '-' + project.name + '.')) {
    throw new Error('Wrangler did not report a verifiable preview URL. No version was promoted.');
  }
  const checked = await smokeCheck(url, { business: config.business, origins: config.origins, chat: true, actionConfigured: (config.actions ?? []).length > 0, actionSupported: config.provider !== 'mock' });
  await assertRemote(project, session, { remoteReader });
  if(await candidateHash(project)!==artifactHash)throw Error('Local candidate changed during staging; no version was promoted.');
  await atomicJson(path.join(project.output, '.falco-staged.json'), { id, url, fingerprint: remote.fingerprint, artifactHash,
    name: project.name, accountId: project.accountId, authProfile: project.authProfile || '', createdAt: new Date().toISOString() });
  return { id, url, verification: checked.verification };
}

export async function publishVersion(project, { operation, versionId, checkProvider, signal, wrangler = runWrangler, sessionProvider = getCloudflareSession, remoteReader = readRemote, smokeCheck = smoke } = {}) {
  if (!uuidPattern.test(versionId ?? '')) throw new Error('Invalid Cloudflare version ID.');
  if (operation === 'rollback' && project.knowledgeMode === 'kv' && needsExpandedKvRuntime(project)) throw Error('Expanded KV content may be incompatible with older deployment versions. Roll back or reduce KV knowledge before rolling back the Worker runtime.');
  return withProjectLock(project.output, async () => {
    const session = await sessionProvider(project, { signal, wrangler });
    const remote = await assertRemote(project, session, { remoteReader });
    if (operation === 'promote') {
      const staged = JSON.parse(await fs.readFile(path.join(project.output, '.falco-staged.json'), 'utf8'));
      if (!staged || (staged.authProfile || '') !== (project.authProfile || '') || staged.id !== versionId || staged.name !== project.name || staged.accountId !== project.accountId || staged.fingerprint !== remote.fingerprint) {
        throw new Error('The staged version does not match the current remote baseline. Stage and check it again.');
      }
      await assertQualifiedPromotion(project,staged);
    } else if (!(await deploymentLedger(project))?.verified?.some(entry => entry.id === versionId)) {
      throw new Error('Rollback is limited to previously verified versions for this Worker.');
    }
    const marker = 'Falco Factory ' + operation + ' ' + randomUUID();
    const args = operation === 'promote' ? ['versions','deploy',versionId+'@100%','--yes'] : ['rollback',versionId];
    const result = await wrangler([...args,'--message',marker,'--config','wrangler.json'], { cwd:project.output, accountId:project.accountId, authProfile:project.authProfile, signal });
    if (result.code !== 0) throw new Error('Cloudflare rejected the operation. Inspect compatibility of the version, bindings and provider secrets.');
    await trackExpectedDeployment(project, session, state => state.detail.versions.length === 1 &&
      state.detail.versions[0].id === versionId && state.detail.versions[0].percentage === 100 && state.message === marker, { remoteReader });
    const url = await actualWorkerUrl(project, session, result.stdout);
    const checked = await smokeCheck(url, { chat: project.provider === 'mock' || checkProvider, actionConfigured: (project.actions ?? []).length > 0, actionSupported: project.provider !== 'mock', ...(operation === 'promote' ? { origins: project.origins } : {}) });
    if (operation === 'promote') await fs.rm(path.join(project.output, '.falco-staged.json'), { force: true });
    if (checked.chat) await saveRemote(project, await assertCurrentVersion(project, session, versionId, remoteReader), { verified: true });
    return { id: versionId, url, verification: checked.verification };
  });
}

async function assertCurrentVersion(project, session, versionId, remoteReader = readRemote) {
  const result = await assertRemote(project, session, { remoteReader });
  if (result.current.versions.length !== 1 || result.current.versions[0].id !== versionId) throw new Error('Version changed while checking its live behavior.');
  return { detail: result.current, fingerprint: result.fingerprint };
}

export async function replaceProviderSecret(project, options = {}) {
  return replaceWorkerSecret(project, { ...options, secretName:providerKeyName(project.provider) });
}

export async function replaceFallbackSecret(project, options = {}) {
  return replaceWorkerSecret(project, { ...options, secretName:'FALLBACK_API_KEY' });
}

async function replaceWorkerSecret(project, { apiKey, secretName, signal, wrangler = runWrangler, sessionProvider = getCloudflareSession, remoteReader = readRemote, cloudflareGet = cfGet } = {}) {
  if (!['OPENAI_API_KEY','GEMINI_API_KEY','ANTHROPIC_API_KEY','FALLBACK_API_KEY'].includes(secretName)) throw new Error('Unsupported Worker secret name.');
  if (typeof apiKey !== 'string' || !apiKey || apiKey.length > 1024 || /[\r\n\0]/.test(apiKey)) throw new Error('Invalid provider API key format.');
  const session = await sessionProvider(project, { signal, wrangler });
  const remote = await assertRemote(project, session, { remoteReader });
  const [live] = remote.current.versions;
  if (remote.current.versions.length !== 1 || live.percentage !== 100) throw new Error('Finish the Cloudflare traffic split before replacing a secret.');
  const versions = await cloudflareGet(session, '/workers/scripts/' + encodeURIComponent(project.name) + '/versions');
  if (!versions.found || versions.result?.items?.[0]?.id !== live.id) {
    throw new Error('The most recent uploaded Worker version is not active. Review unpublished versions in Cloudflare before rotating the key.');
  }
  const marker = 'Falco Factory secret rotation ' + randomUUID();
  const context = { cwd: project.output, accountId: project.accountId, authProfile: project.authProfile, signal };
  const created = await wrangler(['versions','secret','put',secretName,'--message',marker,'--config','wrangler.json'], { ...context, input: apiKey });
  const id = created.stdout.match(/Created version\s+([a-f0-9-]{36})\s+with secret/i)?.[1];
  if (created.code !== 0 || !uuidPattern.test(id ?? '')) throw new Error('Cloudflare did not confirm a new version with the replacement key.');
  await assertRemote(project, session, { remoteReader });
  const result = await wrangler(['versions','deploy',id+'@100%','--yes','--message',marker,'--config','wrangler.json'], context);
  if (result.code !== 0) throw new Error('Secret version uploaded but activation failed. Review the deployment in Cloudflare.');
  await trackExpectedDeployment(project, session, state => state.message === marker && state.detail.versions.length === 1 &&
    state.detail.versions[0].id === id && state.detail.versions[0].percentage === 100, { remoteReader });
  return { status: 'deployed', accountId: project.accountId, url: await actualWorkerUrl(project, session, result.stdout), secret: 'configured' };
}
