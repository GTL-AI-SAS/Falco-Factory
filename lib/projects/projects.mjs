import { isStudioWorkerName } from '../shared/worker-names.mjs';
import {optionalStat,atomicJson,withProjectLock,assertNoPendingTransaction} from './project-files.mjs';
import {qualificationStatus} from './qualification.mjs';
import {legacyTelemetry} from './observability.mjs';
import fs from 'node:fs/promises';
import { validateAuthProfile } from '../cloudflare/cloudflare-auth.mjs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { normalizeConfig } from '../shared/args.mjs';
import { normalizeOrigins } from '../runtime/origins.mjs';
import { normalizeClientActions } from '../runtime/client-actions.mjs';
import { checkKnowledge, limitsForMode, namespaceId, saveLocalKv } from '../runtime/knowledge-kv.mjs';
import { templateFields } from '../test-lab/test-lab-templates.mjs';
import { pruneRecovery, RECOVERY_DIRECTORY, RECOVERY_MAX_AGE_MS } from './recovery.mjs';
import { operations } from './operation-history.mjs';
import { readProjectExamples, normalizeExamples, emptyExamples, assertExampleBudget } from '../runtime/examples.mjs';
import {normalizeWelcomeMessage,DEFAULT_WELCOME_MESSAGE} from '../runtime/welcome-message.mjs';


const VALID_ID = /^[a-z][a-z0-9-]{1,61}[a-z0-9]$/;
export const MANAGED = ['package.json', 'wrangler.json', '.gitignore', 'README.md', 'src/index.mjs', 'src/business-context.mjs', 'src/providers/index.mjs', 'src/providers/orchestrator.mjs', 'src/providers/mock.mjs', 'src/providers/openai.mjs', 'src/providers/gemini.mjs', 'src/providers/anthropic.mjs', 'src/providers/shared.mjs', '.falco-generated.json'];
const OPTIONAL_MANAGED = new Set(['src/providers/anthropic.mjs','src/providers/orchestrator.mjs']);
async function ensureManaged(output) {
  for (const file of MANAGED) {
    if (OPTIONAL_MANAGED.has(file)) {
      const stat = await fs.lstat(path.join(output, file)).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error));
      if (stat) await ensureRegular(path.join(output, file));
    } else await ensureRegular(path.join(output, file));
  }
}
function failure(message, status = 400) { const error = new Error(message); error.httpStatus = status; return error; }
function projectDir(root, folder) {
  if (typeof folder !== 'string' || !VALID_ID.test(folder)) throw failure('Invalid local project folder.');
  return path.join(root, '.generated', folder);
}
function assertText(s, key, max) {
  if (typeof s !== 'string' || s.includes('\0') || Buffer.byteLength(s, 'utf8') > max) throw failure(`${key} must be UTF-8 text under ${max / 1000} KB.`);
}
async function ensureRegular(p) { const st = await fs.lstat(p); if (!st.isFile()) throw failure('Expected a regular Falco project file.'); }
function parseContext(source, name) {
  const found = source.match(new RegExp(`^export const ${name} = (.+);$`, 'm'));
  if (!found) throw failure(`Business context is not Factory-generated (${name}).`);
  let result;
  try { result = JSON.parse(found[1]); } catch { throw failure('Business context contains invalid text encoding.'); }
  if (typeof result !== 'string') throw failure('Invalid business context type.');
  return result;
}
function digest(config) { return createHash('sha256').update(JSON.stringify(config)).digest('hex'); }

export function readProject(root, folder) {
  return readProjectAt(projectDir(root, folder), folder);
}
function readFallbackChain(config) {
  const raw=config.vars?.FALCO_FALLBACK_CHAIN_JSON;
  if(raw===undefined)return [];
  let chain;
  try{chain=JSON.parse(raw);}catch{throw failure('Project fallback chain is not valid JSON.');}
  const providers=new Set(['openai','gemini','anthropic']);
  if(!Array.isArray(chain)||chain.length<1||chain.length>3)throw failure('Project fallback chain must contain one to three entries.');
  return chain.map((item,index)=>{
    const expected=`FALCO_FALLBACK_${index+1}_API_KEY`;
    if(!item||typeof item!=='object'||Array.isArray(item)||
      Object.keys(item).some(key=>!['provider','model','secretBinding','onRateLimit'].includes(key))||
      !providers.has(item.provider)||typeof item.model!=='string'||!/^[\w.:-]{2,100}$/.test(item.model)||
      item.secretBinding!==expected||(item.onRateLimit!==undefined&&typeof item.onRateLimit!=='boolean')) {
      throw failure(`Project fallback chain entry ${index+1} is invalid.`);
    }
    return {provider:item.provider,model:item.model,secretBinding:expected,...(item.onRateLimit===true?{onRateLimit:true}:{})};
  });
}

export async function readProjectAt(output, folder = path.basename(output)) {
  const projectStat = await fs.lstat(output);
  if (!projectStat.isDirectory()) throw failure('Project folder must be a regular directory.');
  await ensureManaged(output);
  const [marker, config, context] = await Promise.all([
    fs.readFile(path.join(output, '.falco-generated.json'), 'utf8').then(JSON.parse),
    fs.readFile(path.join(output, 'wrangler.json'), 'utf8').then(JSON.parse),
    fs.readFile(path.join(output, 'src/business-context.mjs'), 'utf8')
  ]);
  if (marker.generator !== 'falco-factory' || !VALID_ID.test(marker.worker) || config.name !== marker.worker) throw failure('Project is not a valid Samy Studio project.');
  const knowledgeMode = config.vars?.KNOWLEDGE_MODE === 'kv' ? 'kv' : 'embedded';
  let faq, instructions;
  if (knowledgeMode === 'kv') {
    await ensureRegular(path.join(output,'.falco-knowledge.json'));
    const data=JSON.parse(await fs.readFile(path.join(output,'.falco-knowledge.json'),'utf8'));
    if (data.version!==1) throw failure('Unrecognized KV knowledge document.');
    faq=data.faq; instructions=data.instructions;
  } else {
    faq = parseContext(context, 'faqText');
    instructions = parseContext(context, 'businessInstructions');
  }
  const contaminated = templateFields({actions:config.vars?.CLIENT_ACTIONS_JSON,faq,instructions});
  if (contaminated.length) throw Object.assign(failure('EMERGENCY MODE: Test Lab template marker found in managed content.'), {
    testLabFields:contaminated,testLabWorker:marker.worker,testLabAccount:config.account_id
  });
  checkKnowledge(knowledgeMode,{faq,instructions});
  const c = {
    folder, name: marker.worker, historyEnabled: marker.historyEnabled !== false, business: config.vars?.BUSINESS_NAME, provider: config.vars?.PROVIDER,
    welcomeMessage:normalizeWelcomeMessage(marker.welcomeMessage ?? DEFAULT_WELCOME_MESSAGE), previewUrlsEnabled:config.preview_urls===true,
    model: config.vars?.MODEL, origin: config.vars?.ALLOWED_ORIGIN,
    origins: config.vars?.ALLOWED_ORIGINS ? JSON.parse(config.vars.ALLOWED_ORIGINS) : [config.vars?.ALLOWED_ORIGIN],
    mockReply: config.vars?.MOCK_REPLY, rateLimit: config.ratelimits?.[0]?.simple?.limit,
    namespaceId: String(config.ratelimits?.[0]?.namespace_id || ''),
    accountId: config.account_id || '', authProfile: validateAuthProfile(marker.authProfile ?? ''), faq, instructions, knowledgeMode, kvNamespaceId: namespaceId(config),
    actions: normalizeClientActions(config.vars?.CLIENT_ACTIONS_JSON ?? []),
    fallbackChain:readFallbackChain(config),
    fallbackEnabled:config.vars?.FALCO_FALLBACK_ENABLED==='true'||(config.vars?.FALCO_FALLBACK_ENABLED===undefined&&Boolean(config.vars?.FALCO_FALLBACK_CHAIN_JSON)),
    fallbackProvider:config.vars?.FALCO_FALLBACK_PROVIDER || (()=>{try{return JSON.parse(config.vars?.FALCO_FALLBACK_CHAIN_JSON||'[]')[0]?.provider||'gemini';}catch{return 'gemini';}})(),
    fallbackModel:config.vars?.FALCO_FALLBACK_MODEL || (()=>{try{return JSON.parse(config.vars?.FALCO_FALLBACK_CHAIN_JSON||'[]')[0]?.model||'';}catch{return '';}})(),
    fallbackOnRateLimit:config.vars?.FALCO_FALLBACK_ON_RATE_LIMIT==='true',
    fallbackSecretConfigured:config.vars?.FALCO_FALLBACK_SECRET_CONFIGURED==='true',
    providerSecretConfigured:typeof marker.providerSecretConfigured==='boolean'?marker.providerSecretConfigured:null,
    recovery:marker.recovery && typeof marker.recovery==='object' ? marker.recovery : null,
  };
  c.examples = await readProjectExamples(output,config,c.actions,c);
  const unsafeExamples=templateFields({examples:c.examples});
  if(unsafeExamples.length)throw Object.assign(failure('EMERGENCY MODE: Test Lab marker found in managed Examples.'),{testLabFields:unsafeExamples,testLabWorker:marker.worker,testLabAccount:config.account_id});
  c.sections = await fs.readFile(path.join(output, '.falco-sections.json'), 'utf8').then(JSON.parse, error => { if (error.code === 'ENOENT') return null; throw error; });
  c.observability = config.observability?.enabled === true;
  c.telemetry = legacyTelemetry(config);
  c.budget = config.vars?.FALCO_BUDGET ? JSON.parse(config.vars.FALCO_BUDGET) : null;
  const normalized = normalizeConfig({
    name: c.name, business: c.business, provider: c.provider, model: c.model, allowLegacyMock: c.provider === 'mock',
    origins: c.origins, 'knowledge-mode': c.knowledgeMode, 'mock-reply': c.mockReply,
    'rate-limit': String(c.rateLimit), 'rate-namespace': c.namespaceId,
    ...(c.fallbackEnabled?{'fallback-enabled':true,'fallback-provider':c.fallbackProvider,'fallback-model':c.fallbackModel,...(c.fallbackOnRateLimit?{'fallback-on-rate-limit':true}:{})}:{}),
    ...(c.accountId ? { 'account-id': c.accountId } : {}),
  }, path.dirname(output));
  if (normalized.name !== c.name || normalized.provider !== c.provider || normalized.origin !== c.origin) throw failure('Project configuration is invalid or its legacy origin differs from its allowlist.');
  if (c.fallbackEnabled && (!['openai','gemini','anthropic'].includes(c.fallbackProvider) || !/^[\w.:-]{2,100}$/.test(c.fallbackModel))) {
    throw failure('Project fallback configuration is invalid. Review its provider and model.');
  }
  const project = { ...c, output };
  let productionReady=false;
  if(await optionalStat(path.join(output,'.falco-qualification.json')))try{productionReady=(await qualificationStatus(project)).productionReady;}catch{/* Corrupt qualification must never certify a project. */}
  return { ...project, productionReady, revision: digest(c) };
}
/** Save local frontend-widget settings without deploying or mutating Cloudflare. */
export async function saveFrontendSettings(project,{welcomeMessage}={}) {
  const normalized=normalizeWelcomeMessage(welcomeMessage);
  return withProjectLock(project.output,async()=>{
    await assertNoPendingTransaction(project.output);
    const current=await readProjectAt(project.output,project.folder);
    if(current.revision!==project.revision)throw failure('Project changed on disk. Reload before saving frontend settings.',409);
    const markerPath=path.join(project.output,'.falco-generated.json');
    const marker=JSON.parse(await fs.readFile(markerPath,'utf8'));
    if(marker.generator!=='falco-factory'||marker.worker!==project.name)throw failure('Frontend settings target is not a verified Falco project.');
    marker.welcomeMessage=normalized;
    await atomicJson(markerPath,marker);
    return readProjectAt(project.output,project.folder);
  });
}

/** Delete verified local Falco source folders without touching Cloudflare. All targets are preflighted before the first deletion. */
export async function deleteLocalFalcoProjects(root, targets, { expectedAccountId } = {}) {
  if (!Array.isArray(targets) || !targets.length || targets.length > 100) throw failure('Select between 1 and 100 local Falco projects.');
  const projects = [];
  const folders = new Set();
  for (const target of targets) {
    const folder = target?.folder;
    if (typeof folder !== 'string' || !VALID_ID.test(folder) || folders.has(folder)) throw failure('Invalid or duplicate local project folder.');
    folders.add(folder);
    const project = await readProject(root, folder);
    const accountMismatch = expectedAccountId !== undefined &&
      project.accountId?.toLowerCase() !== String(expectedAccountId).toLowerCase();
    if (!isStudioWorkerName(project.name) || project.name !== target.name || accountMismatch) {
      throw failure('Local project identity or Cloudflare account changed. Nothing was deleted.', 409);
    }
    const lockPath = project.output + '.falco-lock';
    const lock = await fs.lstat(lockPath).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error));
    if (lock) throw failure(`'${project.name}' is locked by another or interrupted operation. Recover it before removing the local project.`, 409);
    await assertNoPendingTransaction(project.output);
    const stat = await fs.lstat(project.output);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw failure('Unsafe local project folder. Nothing was deleted.', 409);
    projects.push(project);
  }
  for (const project of projects) await fs.rm(project.output, { recursive: true, force: false });
  return projects.map(project => ({ folder: project.folder, name: project.name, accountId: project.accountId }));
}

export async function deleteLocalFalcoProject(root, folder, options = {}) {
  const project = await readProject(root, folder);
  const [deleted] = await deleteLocalFalcoProjects(root, [{ folder, name: project.name }], options);
  return deleted;
}

export async function listProjects(root, { onIntegrityIssue } = {}) {
  await operations(root); // expire old, bounded operation records on Studio startup/refresh
  const entries = await fs.readdir(path.join(root, '.generated'), { withFileTypes: true }).catch(() => []);
  const projects = [];
  for (const entry of entries.slice(0, 150)) {
    if (!entry.isDirectory() || !VALID_ID.test(entry.name)) continue;
    try {
      const p = await readProject(root, entry.name);
      if (p.historyEnabled) { await migrateLegacyContentHistory(p); await pruneContentHistory(p); }
      else {
        await migrateLegacyRecovery(p);
        await fs.rm(path.join(root, '.falco-operations', p.name), { recursive: true, force: true });
        const legacy = path.join(p.output, LEGACY_HISTORY_DIR);
        const legacyEntries = await fs.readdir(legacy, { withFileTypes: true }).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error));
        await Promise.all(legacyEntries.filter(item => item.isFile() && item.name.endsWith('.json') && snapshotIdPattern.test(item.name.slice(0, -5)))
          .map(item => fs.rm(path.join(legacy, item.name), { force: true })));
      }
      projects.push({ folder:p.folder,name:p.name,business:p.business,provider:p.provider,model:p.model,origin:p.origin,origins:p.origins,welcomeMessage:p.welcomeMessage,
        fallbackEnabled:p.fallbackEnabled,fallbackProvider:p.fallbackProvider,fallbackModel:p.fallbackModel,fallbackOnRateLimit:p.fallbackOnRateLimit,fallbackChain:p.fallbackChain,
        fallbackSecretConfigured:p.fallbackSecretConfigured,providerSecretConfigured:p.providerSecretConfigured,recovery:p.recovery,accountId:p.accountId,authProfile:p.authProfile,actions:p.actions,historyEnabled:p.historyEnabled,productionReady:p.productionReady,revision:p.revision });
    } catch (error) {
      if (error.testLabFields && onIntegrityIssue) await onIntegrityIssue(error);
      // Skip foreign or broken local folders; integrity issues are surfaced by Studio.
    }
    if (projects.length >= 100) break;
  }
  return projects.sort((a, b) => a.business.localeCompare(b.business));
}
export function asGenerateConfig(root, p, changes = {}) {
  const c = normalizeConfig({
    name: p.name, business: changes.business ?? p.business, provider: changes.provider ?? p.provider, model: changes.model ?? p.model,
    welcomeMessage:changes.welcomeMessage ?? p.welcomeMessage ?? DEFAULT_WELCOME_MESSAGE,
    allowLegacyMock: p.provider === 'mock' && (changes.provider ?? p.provider) === 'mock', origins: changes.origins ?? p.origins, output: path.join('.generated', p.folder),
    'mock-reply': changes.mockReply ?? p.mockReply, 'rate-limit': String(changes.rateLimit ?? p.rateLimit),
    'rate-namespace': p.namespaceId, 'account-id': p.accountId, 'auth-profile': p.authProfile ?? '', 'knowledge-mode': p.knowledgeMode, force: true,
    ...((changes.fallbackEnabled ?? p.fallbackEnabled)?{'fallback-enabled':true,'fallback-provider':changes.fallbackProvider??p.fallbackProvider,
      'fallback-model':changes.fallbackModel??p.fallbackModel,...((changes.fallbackOnRateLimit??p.fallbackOnRateLimit)?{'fallback-on-rate-limit':true}:{})}:{}),
  }, root);
  c.observability = changes.observability ?? p.observability; c.telemetry = changes.telemetry ?? (Object.hasOwn(changes,'observability') && changes.observability !== p.observability ? null : p.telemetry); c.budget = 'budget' in changes ? changes.budget : p.budget; c.historyEnabled = p.historyEnabled;
  c.fallbackEnabled=changes.fallbackEnabled??p.fallbackEnabled??false;
  c.fallbackChain=changes.fallbackChain??p.fallbackChain??[];
  c.fallbackProvider=changes.fallbackProvider??p.fallbackProvider??'gemini';
  c.fallbackModel=changes.fallbackModel??p.fallbackModel??'';
  c.fallbackOnRateLimit=changes.fallbackOnRateLimit??p.fallbackOnRateLimit??false;
  c.fallbackSecretConfigured=changes.fallbackSecretConfigured??p.fallbackSecretConfigured??false;
  c.providerSecretConfigured=p.providerSecretConfigured;
  c.faq = changes.faq ?? p.faq; c.instructions = changes.instructions ?? p.instructions; c.actions = normalizeClientActions(changes.actions ?? p.actions ?? []);
  c.examples = normalizeExamples(changes.examples ?? p.examples,c.actions);
  assertExampleBudget(c.knowledgeMode,c,c.examples);
  return c;
}
function lineChanges(oldText, nextText) {
  const a = oldText.split(/\r?\n/), b = nextText.split(/\r?\n/);
  const oldCounts = new Map(), newCounts = new Map();
  a.forEach(l => oldCounts.set(l, (oldCounts.get(l) || 0) + 1));
  b.forEach(l => newCounts.set(l, (newCounts.get(l) || 0) + 1));
  const removed = [], added = [];
  for (const [line, count] of oldCounts) for (let i = 0; i < Math.max(0, count - (newCounts.get(line) || 0)); i++) removed.push(line);
  for (const [line, count] of newCounts) for (let i = 0; i < Math.max(0, count - (oldCounts.get(line) || 0)); i++) added.push(line);
  return { changed: oldText !== nextText, addedLines: added.length, removedLines: removed.length,
    sampleAdded: added.filter(Boolean).slice(0, 3), sampleRemoved: removed.filter(Boolean).slice(0, 3) };
}
export function previewChanges(current, input) {
  checkKnowledge(current.knowledgeMode ?? 'embedded',input);
  const faq = lineChanges(current.faq, input.faq);
  const instructions = lineChanges(current.instructions, input.instructions);
  const origins = normalizeOrigins(input.origins ?? current.origins);
  const originsChanged = JSON.stringify(origins) !== JSON.stringify(current.origins);
  const actions = normalizeClientActions(input.actions ?? current.actions ?? []);
  const actionsChanged = JSON.stringify(actions) !== JSON.stringify(current.actions ?? []);
  const examples = normalizeExamples(input.examples ?? current.examples,actions);
  assertExampleBudget(current.knowledgeMode??'embedded',{faq:input.faq,instructions:input.instructions,actions},examples);
  const examplesChanged = JSON.stringify(examples)!==JSON.stringify(current.examples??emptyExamples());
  return { examplesChanged,examples,changed: faq.changed || instructions.changed || originsChanged || actionsChanged || examplesChanged, faq, instructions, originsChanged, origins, actionsChanged, actions, ...(originsChanged ? { previousOrigins: current.origins } : {}), ...(actionsChanged ? { previousActions: current.actions ?? [] } : {}) };
}
export async function writeKnowledge(project, changes) {
  checkKnowledge(project.knowledgeMode ?? 'embedded',changes);
  if (project.knowledgeMode === 'kv') return saveLocalKv(project,changes);
  const target = path.join(project.output, 'src/business-context.mjs');
  await ensureRegular(target);
  const source = `// Public, non-secret business text bundled by Samy Studio.\nexport const businessInstructions = ${JSON.stringify(changes.instructions)};\nexport const faqText = ${JSON.stringify(changes.faq)};\n`;
  const temporary = target + '.' + randomUUID() + '.tmp';
  try {
    await fs.writeFile(temporary, source, { flag: 'wx' });
    await fs.rename(temporary, target);
  } finally { await fs.rm(temporary, { force: true }); }
}

export const LOCAL_HISTORY_MAX_SNAPSHOTS = 3;
export const LOCAL_HISTORY_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const CONTENT_HISTORY_DIR = '.falco-content-history';
const LEGACY_HISTORY_DIR = '.falco-history';
const snapshotIdPattern = /^[a-f0-9-]{36}$/;

async function historyDirectory(project, create = false) {
  const dir = path.join(project.output, CONTENT_HISTORY_DIR);
  const stat = await fs.lstat(dir).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error));
  if (stat && (!stat.isDirectory() || stat.isSymbolicLink())) throw failure('Unsafe local content history directory.');
  if (!stat && create) await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  return dir;
}

async function pruneContentHistory(project, { removeAll = false, now = Date.now() } = {}) {
  const dir = await historyDirectory(project);
  if (removeAll) {
    if (await fs.lstat(dir).catch(() => null)) await fs.rm(dir, { recursive: true, force: true });
    return [];
  }
  if (!(await fs.lstat(dir).catch(() => null))) return [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const valid = [];
  for (const entry of entries) {
    if (!entry.isFile()) {
      if (!entry.isSymbolicLink()) await fs.rm(path.join(dir, entry.name), { recursive: true, force: true });
      continue;
    }
    if (!entry.name.endsWith('.json') || !snapshotIdPattern.test(entry.name.slice(0, -5))) {
      const unknown = path.join(dir, entry.name);
      const unknownStat = await fs.lstat(unknown);
      if (unknownStat.isFile() && !unknownStat.isSymbolicLink()) await fs.rm(unknown, { force: true });
      continue;
    }
    const file = path.join(dir, entry.name);
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink()) continue;
    try {
      const record = JSON.parse(await fs.readFile(file, 'utf8'));
      const created = Date.parse(record.createdAt);
      if (record.schema !== 2 || record.id !== entry.name.slice(0, -5) || !Number.isFinite(created) ||
          now - created > LOCAL_HISTORY_MAX_AGE_MS || created > now + 60_000 ||
          typeof record.content?.faq !== 'string' || typeof record.content?.instructions !== 'string' || !Array.isArray(record.content?.actions)) {
        await fs.rm(file, { force: true });
        continue;
      }
      valid.push({ file, createdAt: created, id: record.id });
    } catch { await fs.rm(file, { force: true }); }
  }
  valid.sort((a, b) => b.createdAt - a.createdAt);
  await Promise.all(valid.slice(LOCAL_HISTORY_MAX_SNAPSHOTS).map(item => fs.rm(item.file, { force: true })));
  return valid.slice(0, LOCAL_HISTORY_MAX_SNAPSHOTS);
}

async function migrateLegacyRecovery(project) {
  await pruneRecovery(project.output);
  const legacy = path.join(project.output, LEGACY_HISTORY_DIR);
  const stat = await fs.lstat(legacy).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error));
  if (!stat) return;
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw failure('Unsafe legacy local history directory.');
  const entries = (await fs.readdir(legacy, { withFileTypes: true })).filter(entry => !entry.isFile() || !entry.name.endsWith('.json'));
  const records = [];
  for (const entry of entries) {
    const source = path.join(legacy, entry.name);
    const info = await fs.lstat(source);
    if (info.isSymbolicLink() || (!info.isFile() && !info.isDirectory())) continue;
    let pending = false;
    if (info.isDirectory()) {
      const manifest = await fs.readFile(path.join(source, 'transaction.json'), 'utf8').then(JSON.parse, () => null);
      pending = manifest?.status === 'pending';
    }
    records.push({ source, name: entry.name, mtimeMs: info.mtimeMs, pending });
  }
  const groups = new Map();
  for (const item of records) {
    const id = item.name.match(/^([a-f0-9-]{36})\./)?.[1] ?? item.name;
    const group = groups.get(id) ?? { id, pending: false, mtimeMs: 0, items: [] };
    group.pending ||= item.pending; group.mtimeMs = Math.max(group.mtimeMs, item.mtimeMs); group.items.push(item);
    groups.set(id, group);
  }
  const grouped = [...groups.values()];
  const pending = grouped.filter(item => item.pending);
  const newest = grouped.filter(item => !item.pending && Date.now() - item.mtimeMs <= RECOVERY_MAX_AGE_MS)
    .sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 1);
  const keep = [...pending, ...newest];
  const recovery = path.join(project.output, RECOVERY_DIRECTORY);
  if (keep.length) await fs.mkdir(recovery, { recursive: true, mode: 0o700 });
  const keepSet = new Set(keep.flatMap(group => group.items.map(item => item.source)));
  for (const item of records) {
    if (!keepSet.has(item.source)) { await fs.rm(item.source, { recursive: true, force: true }); continue; }
    const target = path.join(recovery, item.name);
    if (await fs.lstat(target).catch(() => null)) await fs.rm(item.source, { recursive: true, force: true });
    else await fs.rename(item.source, target);
  }
  await pruneRecovery(project.output);
  const remaining = await fs.readdir(legacy).catch(() => []);
  if (!remaining.length) await fs.rm(legacy, { recursive: true, force: true });
}

async function migrateLegacyContentHistory(project) {
  await migrateLegacyRecovery(project);
  const legacy = path.join(project.output, LEGACY_HISTORY_DIR);
  const stat = await fs.lstat(legacy).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error));
  if (!stat) return;
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw failure('Unsafe legacy local history directory.');
  const destination = await historyDirectory(project, true);
  const files = (await fs.readdir(legacy, { withFileTypes: true })).filter(entry => entry.isFile() && entry.name.endsWith('.json') && snapshotIdPattern.test(entry.name.slice(0, -5)));
  const candidates = [];
  for (const entry of files) {
    const source = path.join(legacy, entry.name);
    try {
      const sourceStat = await fs.lstat(source);
      if (!sourceStat.isFile() || sourceStat.isSymbolicLink() || sourceStat.size > 4_000_000) { await fs.rm(source, { force: true }); continue; }
      const raw = JSON.parse(await fs.readFile(source, 'utf8'));
      const config = raw.config;
      const created = Date.parse(raw.createdAt);
      if (config?.name !== project.name || config?.folder !== project.folder || typeof config.faq !== 'string' ||
          typeof config.instructions !== 'string' || !Number.isFinite(created) || Date.now() - created > LOCAL_HISTORY_MAX_AGE_MS) {
        await fs.rm(source, { force: true });
        continue;
      }
      const id = raw.id;
      if (!snapshotIdPattern.test(id ?? '') || id + '.json' !== entry.name) { await fs.rm(source, { force: true }); continue; }
      const content = { faq: config.faq, instructions: config.instructions, actions: normalizeClientActions(config.actions ?? []) };
      checkKnowledge(project.knowledgeMode ?? 'embedded', content);
      candidates.push({ id, createdAt: raw.createdAt, content, source });
    } catch { await fs.rm(source, { force: true }); }
  }
  candidates.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  for (const item of candidates.slice(0, LOCAL_HISTORY_MAX_SNAPSHOTS)) {
    const target = path.join(destination, item.id + '.json');
    if (!(await fs.lstat(target).catch(() => null))) {
      await fs.writeFile(target, JSON.stringify({ schema: 2, id: item.id, createdAt: item.createdAt, content: item.content }, null, 2), { flag: 'wx', mode: 0o600 });
    }
    await fs.rm(item.source, { force: true });
  }
  for (const item of candidates.slice(LOCAL_HISTORY_MAX_SNAPSHOTS)) await fs.rm(item.source, { force: true });
  const remaining = await fs.readdir(legacy).catch(() => []);
  if (!remaining.length) await fs.rm(legacy, { recursive: true, force: true });
}

export async function makeSnapshot(project, reason = 'before_content_update', { enabled = project.historyEnabled } = {}) {
  if (enabled !== true) return null;
  await migrateLegacyContentHistory(project);
  const id = randomUUID();
  const entry = { schema: 2, id, createdAt: new Date().toISOString(), content: {
    faq: project.faq, instructions: project.instructions, actions: normalizeClientActions(project.actions ?? []), ...(project.examples&&JSON.stringify(project.examples)!==JSON.stringify(emptyExamples())?{examples:project.examples}:{})
  } };
  const dir = await historyDirectory(project, true);
  await fs.writeFile(path.join(dir, `${id}.json`), JSON.stringify(entry, null, 2), { flag: 'wx', mode: 0o600 });
  await pruneContentHistory(project);
  return entry;
}

export async function listVersions(project) {
  if (project.historyEnabled !== true) return [];
  await migrateLegacyContentHistory(project);
  const valid = await pruneContentHistory(project);
  return valid.map(item => ({ id: item.id, createdAt: new Date(item.createdAt).toISOString() }));
}

export async function readVersion(project, id) {
  if (project.historyEnabled !== true) throw failure('Local content history is disabled for this Worker.', 404);
  if (typeof id !== 'string' || !snapshotIdPattern.test(id)) throw failure('Invalid snapshot ID.');
  await migrateLegacyContentHistory(project);
  const valid = await pruneContentHistory(project);
  if (!valid.some(item => item.id === id)) throw failure('Snapshot not found or expired.', 404);
  const raw = await fs.readFile(path.join(project.output, CONTENT_HISTORY_DIR, `${id}.json`), 'utf8').catch(() => { throw failure('Snapshot not found.', 404); });
  const record = JSON.parse(raw);
  const content = { faq: record.content.faq, instructions: record.content.instructions, actions: normalizeClientActions(record.content.actions ?? []) };
  if(record.content.examples!==undefined)content.examples=normalizeExamples(record.content.examples,content.actions);
  checkKnowledge(project.knowledgeMode ?? 'embedded', content);
  return { schema: 2, id: record.id, createdAt: record.createdAt, content };
}

export async function setProjectHistoryEnabled(project, enabled) {
  if (typeof enabled !== 'boolean') throw failure('History setting must be true or false.');
  const markerFile = path.join(project.output, '.falco-generated.json');
  await ensureRegular(markerFile);
  const marker = JSON.parse(await fs.readFile(markerFile, 'utf8'));
  if (marker.generator !== 'falco-factory' || marker.worker !== project.name) throw failure('Project marker changed; reload before changing history.');
  marker.historyEnabled = enabled;
  const temporary = markerFile + '.' + randomUUID() + '.tmp';
  try {
    await fs.writeFile(temporary, JSON.stringify(marker, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    await fs.rename(temporary, markerFile);
  } finally { await fs.rm(temporary, { force: true }); }
  if (!enabled) {
    await pruneContentHistory(project, { removeAll: true });
    await migrateLegacyRecovery(project);
    const root = path.basename(path.dirname(project.output)) === '.generated' ? path.dirname(path.dirname(project.output)) : path.dirname(project.output);
    await fs.rm(path.join(root, '.falco-operations', project.name), { recursive: true, force: true });
    const legacy = path.join(project.output, LEGACY_HISTORY_DIR);
    const legacyEntries = await fs.readdir(legacy, { withFileTypes: true }).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error));
    await Promise.all(legacyEntries.filter(entry => entry.isFile() && entry.name.endsWith('.json') && snapshotIdPattern.test(entry.name.slice(0, -5)))
      .map(entry => fs.rm(path.join(legacy, entry.name), { force: true })));
  }
  const updated = await readProjectAt(project.output, project.folder);
  if (enabled) { await migrateLegacyContentHistory(updated); await pruneContentHistory(updated); }
  return updated;
}

export async function importLocalProject(root, rawSource, { expectedName = '', expectedAccountId = '', expectedAuthProfile } = {}) {
  if (typeof rawSource !== 'string' || rawSource.length > 700 || !path.isAbsolute(rawSource)) throw failure('Paste the full absolute path to an existing .generated\\WORKER project.');
  const source = path.resolve(rawSource.trim());
  const sstat = await fs.lstat(source).catch(() => null);
  if (!sstat?.isDirectory() || path.resolve(path.dirname(source)) === path.resolve(path.join(root, '.generated'))) throw failure('Source must be an existing project from another Samy Studio installation.');
  const marker = JSON.parse(await fs.readFile(path.join(source, '.falco-generated.json'), 'utf8'));
  if (marker.generator !== 'falco-factory' || !VALID_ID.test(marker.worker)) throw failure('Only Samy Studio-generated projects may be imported.');
  if (expectedName && (!VALID_ID.test(expectedName) || marker.worker !== expectedName)) throw failure('Selected remote Worker does not match the local project being imported. Nothing was changed.');
  if (expectedAccountId && !/^[a-f0-9]{32}$/i.test(expectedAccountId)) throw failure('Invalid Cloudflare account for import.');
  const destination = projectDir(root, marker.worker);
  if (await fs.stat(destination).then(() => true, () => false)) throw failure(`Local project '${marker.worker}' already exists. Import did not overwrite anything.`, 409);
  const tmp = projectDir(root, `falco-import-${randomUUID().replaceAll('-', '').slice(0, 12)}`);
  await fs.mkdir(path.dirname(tmp), { recursive: true });
  try {
    for (const filename of MANAGED) {
      const candidate = path.join(source, filename);
      if (OPTIONAL_MANAGED.has(filename) && !(await fs.lstat(candidate).then(() => true, error => error.code === 'ENOENT' ? false : Promise.reject(error)))) continue;
      await ensureRegular(candidate);
    }
    await fs.mkdir(path.join(tmp, 'src/providers'), { recursive: true });
    for (const filename of MANAGED) {
      const candidate = path.join(source, filename);
      if (OPTIONAL_MANAGED.has(filename) && !(await fs.lstat(candidate).then(() => true, error => error.code === 'ENOENT' ? false : Promise.reject(error)))) continue;
      await fs.copyFile(candidate, path.join(tmp, filename));
    }
    const importedMarkerFile = path.join(tmp, '.falco-generated.json');
    const importedMarker = JSON.parse(await fs.readFile(importedMarkerFile, 'utf8'));
    importedMarker.historyEnabled = false;
    await fs.writeFile(importedMarkerFile, JSON.stringify(importedMarker, null, 2) + '\n', { mode: 0o600 });
    const actionFile = path.join(source, 'src/client-actions.mjs');
    if (await fs.lstat(actionFile).then(() => true, e => e.code === 'ENOENT' ? false : Promise.reject(e))) {
      await ensureRegular(actionFile);
      await fs.copyFile(actionFile, path.join(tmp, 'src/client-actions.mjs'));
    }
    for (const extra of ['src/examples.mjs','src/examples-data.mjs','src/action-contract.mjs','src/knowledge-store.mjs','src/operations.mjs','src/budget-object.mjs','src/entry.mjs','package-lock.json','.falco-runtime.json','.falco-knowledge.json','.falco-deployments.json','.falco-kv-state.json','.falco-sections.json']) {
      const candidate=path.join(source,extra);
      const stat=await fs.lstat(candidate).catch(()=>null);
      if (stat) { await ensureRegular(candidate); await fs.mkdir(path.dirname(path.join(tmp,extra)),{recursive:true}); await fs.copyFile(candidate,path.join(tmp,extra)); }
    }
    const check = await readProject(root, path.basename(tmp));
    if (check.name !== marker.worker) throw failure('Imported project name does not match its marker.');
    if (expectedAccountId && check.accountId?.toLowerCase() !== expectedAccountId.toLowerCase()) throw failure('Local project belongs to a different Cloudflare account. Nothing was imported.');
    if (expectedAuthProfile !== undefined && check.authProfile !== validateAuthProfile(expectedAuthProfile)) throw failure('Local project uses a different connection. Import it as a local project and explicitly change its connection after verification.');
    // Local content history is intentionally not imported; it belongs to this Studio installation.
    await fs.rename(tmp, destination);
  } finally { await fs.rm(tmp, { recursive: true, force: true }); }
  return readProject(root, marker.worker);
}
