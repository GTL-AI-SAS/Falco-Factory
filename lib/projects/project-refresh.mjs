import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cfGet, getCloudflareSession } from '../cloudflare/deploy.mjs';
import { readRemote, saveRemote } from '../cloudflare/remote-state.mjs';
import { readProject, readProjectAt, makeSnapshot, MANAGED } from './projects.mjs';
import { generate } from './generate.mjs';
import { normalizeConfig, VERSION } from '../shared/args.mjs';
import { RUNTIME_VERSION, LEGACY_RUNTIME_VERSION, runtimeFiles, legacyRuntimeFiles, runtimeManifest, runtimeManifestFingerprint } from '../runtime/runtime-manifest.mjs';
import { normalizeSource } from '../runtime/source-text.mjs';
import { providerKeyName } from '../providers/provider-keys.mjs';
import { budgetConfig } from '../../templates/worker/src/operations.mjs';
import { applyProjectFiles, withProjectLock, assertNoPendingTransaction, atomicJson, optionalStat } from './project-files.mjs';
import { readCloudflareOriginsBindings } from '../runtime/origins.mjs';
import { readCloudflareActionBindings } from '../runtime/worker-actions.mjs';
import { checkKnowledge, verifiedKnowledge, KV_BINDING, KV_KEY } from '../runtime/knowledge-kv.mjs';
import { normalizeExamples, emptyExamples, exampleSource, exampleHash, assertExampleBudget, EXAMPLES_FILE, EXAMPLES_BINDING } from '../runtime/examples.mjs';
import { templateFields } from '../test-lab/test-lab-templates.mjs';
import { applyCloudflareDeploymentSettings } from './wrangler-settings.mjs';

const pretty = value => JSON.stringify(value, null, 2) + '\n';
const publicVars = ['BUSINESS_NAME', 'PROVIDER', 'MODEL', 'MOCK_REPLY', 'KNOWLEDGE_MODE',
  'ALLOWED_ORIGIN', 'ALLOWED_ORIGINS', 'CLIENT_ACTIONS_JSON', 'FALCO_TELEMETRY', 'FALCO_TELEMETRY_CONFIG','FALCO_WORKER_NAME','FALCO_CONFIG_SHA', 'FALCO_BUDGET', EXAMPLES_BINDING,
  'FALCO_FALLBACK_ENABLED','FALCO_FALLBACK_PROVIDER','FALCO_FALLBACK_MODEL','FALCO_FALLBACK_ON_RATE_LIMIT','FALCO_FALLBACK_SECRET_CONFIGURED','FALCO_FALLBACK_CHAIN_JSON',
  'FALCO_FACTORY_VERSION','FALCO_RUNTIME_VERSION','FALCO_RUNTIME_MANIFEST_SHA'];

// Decode literals only. Downloaded Worker code is never imported or evaluated.
function literalText(literal) {
  const quote = literal[0];
  if (literal.at(-1) !== quote) throw new Error('Invalid business knowledge literal.');
  let text = '';
  for (let i = 1; i < literal.length - 1; i++) {
    let char = literal[i];
    if (char !== '\\') {
      if (quote === '`' && char === '$' && literal[i + 1] === '{') {
        throw new Error('Cannot recover exact knowledge from an interpolated business knowledge template.');
      }
      if (char === '\r' || char === '\n') {
        if (quote !== '`') throw new Error('Invalid business knowledge literal.');
        if (char === '\r' && literal[i + 1] === '\n') i++;
        text += '\n';
      } else text += char;
      continue;
    }
    char = literal[++i];
    if (char === '\r' || char === '\n') {
      if (char === '\r' && literal[i + 1] === '\n') i++;
      continue;
    }
    const escapes = { n:'\n', r:'\r', t:'\t', b:'\b', f:'\f', v:'\v', '\\':'\\', '"':'"', "'":"'", '`':'`', '$':'$' };
    if (Object.hasOwn(escapes, char)) text += escapes[char];
    else if (char === 'x' || char === 'u') {
      if (char === 'u' && literal[i + 1] === '{') {
        const escaped = literal.slice(i + 1).match(/^\{([a-f0-9]{1,6})\}/i);
        const point = escaped && parseInt(escaped[1], 16);
        if (!escaped || point > 0x10ffff) throw new Error('Unsupported business knowledge encoding.');
        text += String.fromCodePoint(point); i += escaped[0].length;
        continue;
      }
      const length = char === 'x' ? 2 : 4;
      const hex = literal.slice(i + 1, i + 1 + length);
      if (hex.length !== length || !/^[a-f0-9]+$/i.test(hex)) throw new Error('Unsupported business knowledge encoding.');
      text += String.fromCharCode(parseInt(hex, 16)); i += length;
    } else throw new Error('Unsupported business knowledge escape.');
  }
  return text;
}

function sourceCandidates(modules) {
  const direct = modules.filter(source => typeof source === 'string');
  const sourceContents = [];
  for (const source of direct) {
    try {
      const parsed = JSON.parse(source);
      if (Array.isArray(parsed.sourcesContent)) sourceContents.push(...parsed.sourcesContent.filter(value => typeof value === 'string'));
    } catch { /* ordinary JavaScript module */ }
  }
  return { direct, sourceContents };
}

function maskStaticSource(source) {
  const literals = new Map();
  const code = source.replace(/"(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*'|`(?:[^`\\]|\\[\s\S])*`|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g,
    (token, offset) => {
      const isLiteral = ['"', "'", '`'].includes(token[0]);
      if (isLiteral) literals.set(offset, token);
      // Preserve offsets and line breaks, but hide declarations appearing
      // inside strings, template contents and comments. This is deliberately
      // lexical: downloaded Worker code is never evaluated.
      return (isLiteral ? token[0] : ' ') + token.slice(1).replace(/[^\r\n]/g, ' ');
    });
  return { code, literals };
}

function scanStaticContext(sources, values, onlyMissing = null) {
  for (const source of sources) {
    const { code, literals } = maskStaticSource(source);
    // Deployed Workers are not guaranteed to retain source line breaks. A
    // bundled/minified module commonly places several declarations on one
    // line, so do not anchor the declaration to ^ or require end-of-line
    // after its semicolon. The literal itself must still be the entire RHS.
    const declarations = code.matchAll(/\b(?:const|let|var)[\t ]+(businessInstructions|faqText|falcoExamplesJson)[\t ]*=[\t ]*(["'`])/g);
    for (const match of declarations) {
      const name = match[1];
      if (onlyMissing && !onlyMissing.has(name)) continue;
      const start = match.index + match[0].length - 1;
      const literal = literals.get(start);
      if (!literal || !/^[\t ]*;/.test(code.slice(start + literal.length))) continue;
      const value = literalText(literal);
      if (Object.hasOwn(values, name) && values[name] !== value) {
        throw new Error(name === 'falcoExamplesJson' ? 'Ambiguous deployed Examples.' : 'Ambiguous deployed business knowledge.');
      }
      values[name] = value;
    }
  }
}

function staticContext(modules) {
  const values = {};
  const { direct, sourceContents } = sourceCandidates(modules);
  // Direct deployed modules are authoritative. Only consult source maps for
  // context fields absent from those modules; maps can contain stale original
  // sources alongside a newer, already-bundled Worker.
  scanStaticContext(direct, values);
  const missing = new Set(['businessInstructions','faqText','falcoExamplesJson'].filter(name => !Object.hasOwn(values, name)));
  if (missing.size && sourceContents.length) scanStaticContext(sourceContents, values, missing);
  return values;
}

function examplesLiteralCandidates(modules) {
  const { direct, sourceContents } = sourceCandidates(modules);
  const candidates = [];
  for (const source of [...direct, ...sourceContents]) {
    const { literals } = maskStaticSource(source);
    candidates.push(...literals.values());
  }
  return candidates;
}

export function embeddedKnowledge(modules) {
  const values=staticContext(modules);
  if (!Object.hasOwn(values, 'businessInstructions') || !Object.hasOwn(values, 'faqText')) {
    throw new Error('Cannot recover exact knowledge from this deployed Worker. Link its original Factory source; no local settings were replaced.');
  }
  return { faq: values.faqText, instructions: values.businessInstructions };
}

export function deployedRuntimeVersion(modules) {
  const found = new Set();
  for (const source of modules) {
    const candidates = [source];
    try {
      const parsed = JSON.parse(source);
      if (Array.isArray(parsed.sourcesContent)) candidates.push(...parsed.sourcesContent.filter(value => typeof value === 'string'));
    } catch { /* ordinary JavaScript module */ }
    for (const candidate of candidates) {
      for (const match of candidate.matchAll(/\bRUNTIME_VERSION\s*=\s*(['\"])([0-9]+\.[0-9]+\.[0-9]+)\1/g)) found.add(match[2]);
    }
  }
  if (found.size > 1) throw new Error('The deployed Worker contains conflicting Falco runtime versions.');
  return [...found][0] ?? null;
}

export function deployedExamples(modules, expected, actions) {
  if(expected===undefined)return emptyExamples();
  if(!/^[a-f0-9]{64}$/.test(expected))throw Error('Invalid deployed Examples checksum.');
  const raw=staticContext(modules).falcoExamplesJson;
  if(typeof raw==='string'){
    const library=normalizeExamples(raw,actions);
    if(exampleHash(library)!==expected)throw Error('Deployed Examples checksum mismatch. Local source was kept.');
    return library;
  }
  // A production minifier may rename the imported binding. In that case,
  // recover only a static string literal whose normalized Examples payload
  // matches the non-secret checksum published in the Worker binding. This
  // avoids guessing by variable name and still never evaluates remote code.
  const matches=new Map();
  for(const literal of examplesLiteralCandidates(modules)){
    let candidate;
    try{candidate=normalizeExamples(literalText(literal),actions);}catch{continue;}
    if(exampleHash(candidate)===expected)matches.set(JSON.stringify(candidate),candidate);
  }
  if(matches.size===1)return [...matches.values()][0];
  if(matches.size>1)throw Error('Ambiguous deployed Examples payloads match the configured checksum. Local source was kept.');
  throw Error('Cannot recover exact deployed Examples from the Worker bundle or its source map. No static payload matches the configured checksum; link the original Factory source. Local source was kept.');
}
async function readModules(session,project,fetcher){
  const response=await cloudflareRead(session,`/workers/scripts/${encodeURIComponent(project.name)}/content/v2`,fetcher);
  if(response.headers.get('content-type')?.startsWith('multipart/')){
    const form=await response.formData();return Promise.all([...form.values()].map(v=>typeof v==='string'?v:v.text()));
  }
  return [await response.text()];
}
async function cloudflareRead(session, endpoint, fetcher) {
  const response = await fetcher(`https://api.cloudflare.com/client/v4/accounts/${session.accountId}${endpoint}`, {
    headers: { Authorization: 'Bearer ' + session.token }, signal: AbortSignal.timeout(15000), redirect: 'error'
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Cannot load deployed Worker content (Cloudflare HTTP ${response.status}). Local settings were kept.`);
  }
  return response;
}

export async function readDeployedProject(project, { sessionProvider = getCloudflareSession, get = cfGet,
  remoteReader = readRemote, fetcher = fetch } = {}) {
  const session = await sessionProvider(project);
  if (session.accountId.toLowerCase() !== project.accountId.toLowerCase()) throw new Error('Cloudflare account mismatch.');
  const before = await remoteReader(session, project.name);
  if (!before || before.detail.versions.length !== 1 || before.detail.versions[0].percentage !== 100) {
    throw new Error('Select a Worker with one fully active Cloudflare version before loading its configuration.');
  }
  const result = await get(session, `/workers/scripts/${encodeURIComponent(project.name)}/settings`);
  if (!result.found || !Array.isArray(result.result?.bindings)) throw new Error('Cannot load deployed Worker settings.');
  const settings = result.result;
  const actionBinding = settings.bindings.find(b => b.name === 'CLIENT_ACTIONS_JSON');
  const testFields = templateFields({actions:actionBinding?.text ?? actionBinding?.value});
  if (testFields.length) throw Object.assign(new Error('EMERGENCY MODE: Test Lab marker found in production Actions.'),{testLabFields:testFields});
  const vars = {};
  for (const name of publicVars) {
    const bindings = settings.bindings.filter(binding => binding.name === name);
    if (bindings.length > 1 || (bindings.length && bindings[0].type !== 'plain_text')) throw new Error('Invalid deployed Factory binding: ' + name);
    if (bindings.length) vars[name] = bindings[0].text ?? bindings[0].value;
  }
  const fallbackChain = (() => {
    if (vars.FALCO_FALLBACK_CHAIN_JSON === undefined) return [];
    try { const parsed=JSON.parse(vars.FALCO_FALLBACK_CHAIN_JSON); return Array.isArray(parsed)?parsed:[]; }
    catch { throw new Error('Invalid deployed fallback chain configuration.'); }
  })();
  const expectedFallbackBindings = fallbackChain.length
    ? fallbackChain.map((_,index)=>`FALCO_FALLBACK_${index+1}_API_KEY`)
    : ['FALLBACK_API_KEY'];
  const fallbackSecretBindings = settings.bindings.filter(binding => expectedFallbackBindings.includes(binding.name));
  if (fallbackSecretBindings.length !== expectedFallbackBindings.length ||
      fallbackSecretBindings.some(binding=>binding.type!=='secret_text') ||
      expectedFallbackBindings.some(name=>fallbackSecretBindings.filter(binding=>binding.name===name).length!==1)) {
    if (vars.FALCO_FALLBACK_ENABLED==='true') throw new Error('One or more configured fallback secret bindings are missing or invalid.');
  }
  // Cloudflare exposes secret binding metadata, never secret values. This
  // lets Factory preserve an existing ordered chain without reading credentials.
  vars.FALCO_FALLBACK_SECRET_CONFIGURED = String(expectedFallbackBindings.length>0 &&
    fallbackSecretBindings.length===expectedFallbackBindings.length &&
    fallbackSecretBindings.every(binding=>binding.type==='secret_text'));
  if (!vars.BUSINESS_NAME || !vars.PROVIDER || !vars.MODEL) throw new Error('Deployed Worker has incomplete Factory settings.');
  const origins = readCloudflareOriginsBindings(settings);
  const actions = readCloudflareActionBindings(settings);
  const mode = vars.KNOWLEDGE_MODE ?? 'embedded';
  let knowledge, namespaceId, modules;
  if (mode === 'kv') {
    const bindings = settings.bindings.filter(binding => binding.name === KV_BINDING);
    namespaceId = bindings[0]?.namespace_id;
    if (bindings.length !== 1 || bindings[0].type !== 'kv_namespace' || !/^[a-f0-9]{32}$/i.test(namespaceId ?? '')) throw new Error('Invalid deployed knowledge namespace.');
    const response = await cloudflareRead(session, `/storage/kv/namespaces/${namespaceId}/values/${encodeURIComponent(KV_KEY)}`, fetcher);
    knowledge = verifiedKnowledge(await response.json());
  } else if (mode === 'embedded') {
    modules=await readModules(session,project,fetcher);
    knowledge = embeddedKnowledge(modules);
  } else throw new Error('Invalid deployed knowledge mode.');
  // Keep the deployed module bundle available for Examples and runtime identity
  // even when knowledge itself lives in KV. Never execute downloaded code.
  if (!modules) modules = await readModules(session, project, fetcher);
  const codeRuntimeVersion = deployedRuntimeVersion(modules);
  const configuredRuntimeVersion = vars.FALCO_RUNTIME_VERSION || null;
  if (configuredRuntimeVersion && !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(configuredRuntimeVersion)) throw new Error('The deployed runtime version binding is invalid.');
  if (configuredRuntimeVersion && codeRuntimeVersion && configuredRuntimeVersion !== codeRuntimeVersion) {
    throw new Error('The deployed runtime version binding does not match its Worker code.');
  }
  const runtimeVersion = configuredRuntimeVersion || codeRuntimeVersion;
  const runtimeManifestSha = vars.FALCO_RUNTIME_MANIFEST_SHA || null;
  if (runtimeManifestSha && !/^[a-f0-9]{64}$/i.test(runtimeManifestSha)) throw new Error('The deployed runtime source fingerprint is invalid.');
  const unsafeKnowledge = templateFields(knowledge);
  if (unsafeKnowledge.length) throw Object.assign(new Error('EMERGENCY MODE: Test Lab marker found in production knowledge or instructions.'),{testLabFields:unsafeKnowledge});
  checkKnowledge(mode, knowledge);
  if(vars[EXAMPLES_BINDING]!==undefined && !modules)modules=await readModules(session,project,fetcher);
  const examples=deployedExamples(modules??[],vars[EXAMPLES_BINDING],actions);
  assertExampleBudget(mode,{...knowledge,actions},examples);
  const unsafeExamples=templateFields({examples});
  if(unsafeExamples.length)throw Object.assign(new Error('EMERGENCY MODE: Test Lab marker found in production Examples.'),{testLabFields:unsafeExamples});
  const after = await remoteReader(session, project.name);
  if (after?.fingerprint !== before.fingerprint) throw new Error('Cloudflare changed while loading. Reload the Worker. Local settings were kept.');
  const providerSecretName = vars.PROVIDER === 'mock' ? null : providerKeyName(vars.PROVIDER);
  const providerSecretBindings = providerSecretName ? settings.bindings.filter(binding => binding.name === providerSecretName) : [];
  if (providerSecretBindings.length > 1 || (providerSecretBindings.length && providerSecretBindings[0].type !== 'secret_text')) {
    throw new Error('Invalid deployed primary provider credential binding.');
  }
  return { vars, origins, actions, examples, knowledgeMode: mode, knowledge, namespaceId, settings, remote: after,
    runtimeVersion, runtimeManifestSha, factoryVersion: vars.FALCO_FACTORY_VERSION || null,
    providerSecretConfigured: vars.PROVIDER === 'mock' || providerSecretBindings.length === 1 };

}

function recoveryBindings(live) {
  const settings = live.settings ?? {};
  const unsupportedSettings = [];
  for (const key of ['routes','tail_consumers','build','assets']) {
    const value = settings[key];
    if (Array.isArray(value) ? value.length > 0 : value && typeof value === 'object' && Object.keys(value).length > 0) unsupportedSettings.push(key);
  }
  if (unsupportedSettings.length) throw new Error(`The Worker uses additional deployment settings Falco cannot safely recreate yet (${unsupportedSettings.join(', ')}). No local files or Cloudflare resources were changed.`);
  const bindings = settings.bindings;
  if (!Array.isArray(bindings)) throw new Error('Cloudflare did not return binding metadata. No local project was created.');
  const byName = name => bindings.filter(binding => binding?.name === name);
  const rate = byName('CHAT_RATE_LIMITER');
  if (rate.length !== 1 || rate[0].type !== 'ratelimit' || !rate[0].simple ||
      !Number.isInteger(rate[0].simple.limit) || rate[0].simple.limit < 1 || rate[0].simple.limit > 1000 ||
      rate[0].simple.period !== 60 || !/^[1-9][0-9]{0,13}$/.test(String(rate[0].namespace_id ?? ''))) {
    throw new Error('The deployed Worker has an unsupported or incomplete CHAT_RATE_LIMITER binding. No local project was created.');
  }
  const budget = budgetConfig(live.vars.FALCO_BUDGET);
  const budgetBindings = byName('FALCO_BUDGET_DO');
  if (budget) {
    if (budgetBindings.length !== 1 || budgetBindings[0].type !== 'durable_object_namespace' ||
        budgetBindings[0].class_name !== 'FalcoBudgetObject' || budgetBindings[0].script_name) {
      throw new Error('The deployed budget Durable Object binding cannot be reconstructed safely. No local project was created.');
    }
  } else if (budgetBindings.length) {
    throw new Error('The deployed Worker has a custom Durable Object binding outside the supported Falco budget configuration. No local project was created.');
  }
  const kv = byName(KV_BINDING);
  if (live.knowledgeMode === 'kv') {
    if (kv.length !== 1 || kv[0].type !== 'kv_namespace' || kv[0].namespace_id !== live.namespaceId) {
      throw new Error('The deployed knowledge namespace binding changed during recovery. No local project was created.');
    }
  } else if (kv.length) {
    throw new Error('The deployed Worker has a KV binding that is not represented by its Falco knowledge mode. No local project was created.');
  }
  const supported = new Set([...publicVars, 'CHAT_RATE_LIMITER', KV_BINDING, 'FALCO_BUDGET_DO',
    'OPENAI_API_KEY', 'GEMINI_API_KEY', 'ANTHROPIC_API_KEY', 'FALLBACK_API_KEY',
    'FALCO_FALLBACK_1_API_KEY','FALCO_FALLBACK_2_API_KEY','FALCO_FALLBACK_3_API_KEY']);
  const unsupported = bindings.filter(binding => binding?.type !== 'secret_text' && !supported.has(binding?.name));
  if (unsupported.length) {
    const names = [...new Set(unsupported.map(binding => String(binding?.name || 'unnamed')))].slice(0, 8);
    throw new Error(`The Worker has additional bindings Falco cannot safely recreate yet (${names.join(', ')}). No local files or Cloudflare resources were changed.`);
  }
  return { rate: rate[0], budget };
}

const FACTORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GENERATED_SOURCE_FILES = Object.freeze(['src/business-context.mjs', EXAMPLES_FILE]);

function generatedBusinessContext(live) {
  const embedded = live.knowledgeMode !== 'kv';
  return '// Embedded content is used only when KNOWLEDGE_MODE=embedded.\n' +
    `export const businessInstructions = ${JSON.stringify(embedded ? live.knowledge.instructions : '')};\n` +
    `export const faqText = ${JSON.stringify(embedded ? live.knowledge.faq : '')};\n`;
}

/**
 * Deployment fingerprints cover the canonical runtime plus the two generated,
 * recoverable source modules. They do not cover arbitrary custom src modules:
 * those intentionally make the fingerprint differ and keep reconstruction
 * fail-closed. The two generated files are inserted by filesystem enumeration
 * during deployment, whose order differs between supported platforms, so both
 * possible orders are recognized.
 */
// Which retained compatibility folder holds each file that later runtimes changed.
const RETAINED_RUNTIME_SOURCES = Object.freeze({
  '1.15.0': {'src/index.mjs':'1.15.0','src/telemetry.mjs':'1.15.0','src/providers/orchestrator.mjs':'1.15.0','src/context-retrieval.mjs':'1.16.0','src/client-actions.mjs':'1.16.1'},
  '1.16.0': {'src/index.mjs':'1.16.0','src/context-retrieval.mjs':'1.16.0','src/client-actions.mjs':'1.16.1','src/providers/orchestrator.mjs':'1.16.1'},
  '1.16.1': {'src/index.mjs':'1.16.1','src/client-actions.mjs':'1.16.1','src/providers/orchestrator.mjs':'1.16.1'}
});
async function runtimeSourceFingerprints(live) {
  const generated = new Map([
    ['src/business-context.mjs', generatedBusinessContext(live)],
    [EXAMPLES_FILE, exampleSource(live.examples)]
  ]);
  const build = async historical => {
    const retained = typeof historical === 'string' ? RETAINED_RUNTIME_SOURCES[historical] : null;
    const runtime = new Map();
    const sourceFiles = historical===true ? legacyRuntimeFiles : runtimeFiles;
    for (const file of sourceFiles) {
      const legacyProvider = historical===true && (file === 'src/providers/orchestrator.mjs' || file === 'src/providers/shared.mjs');
      const legacyCore = historical===true && ['src/index.mjs','src/client-actions.mjs','src/examples.mjs','src/telemetry.mjs'].includes(file);
      const base = retained?.[file] ? path.join(FACTORY_ROOT, `lib/runtime/compatibility/factory-${retained[file]}`) : legacyProvider
        ? path.join(FACTORY_ROOT, 'lib/runtime/compatibility/factory-1.12.31')
        : legacyCore
          ? path.join(FACTORY_ROOT, 'lib/runtime/compatibility/factory-1.14.0')
          : path.join(FACTORY_ROOT, 'templates/worker');
      runtime.set(file, normalizeSource(await fs.readFile(path.join(base, file), 'utf8')));
    }
    const orders = [GENERATED_SOURCE_FILES, [...GENERATED_SOURCE_FILES].reverse()];
    const fingerprints = [];
    for (const order of orders) {
      const sources = new Map(runtime);
      for (const file of order) sources.set(file, normalizeSource(generated.get(file)));
      fingerprints.push(runtimeManifestFingerprint(runtimeManifest(sources,retained ? historical : historical ? LEGACY_RUNTIME_VERSION : RUNTIME_VERSION)));
    }
    return [...new Set(fingerprints)];
  };
  return {
    current: await build(false),
    factory11231: await build(true),
    factory11242: await build('1.15.0'),
    runtime1160: await build('1.16.0'),
    runtime1161: await build('1.16.1')
  };
}

async function classifyRuntimeSource(live) {
  const upgradeByVersion = live.runtimeVersion !== RUNTIME_VERSION;
  if (!live.runtimeManifestSha) {
    return { sourceIntegrity: upgradeByVersion ? 'versioned-legacy' : 'legacy-unverified', runtimeUpgradeRequired: upgradeByVersion };
  }
  const fingerprints = await runtimeSourceFingerprints(live);
  if (!upgradeByVersion && fingerprints.current.includes(live.runtimeManifestSha)) {
    return { sourceIntegrity: 'manifest-matched', runtimeUpgradeRequired: false, localRuntimeFingerprint: fingerprints.current[0] };
  }
  if ([fingerprints.factory11231, fingerprints.factory11242, fingerprints.runtime1160, fingerprints.runtime1161].some(known => known.includes(live.runtimeManifestSha))) {
    return { sourceIntegrity: 'known-legacy', runtimeUpgradeRequired: true, localRuntimeFingerprint: fingerprints.current[0] };
  }
  if (upgradeByVersion) return { sourceIntegrity: 'versioned-legacy', runtimeUpgradeRequired: true };
  throw new Error('The deployed Worker runtime differs from the official Factory template for this version. Automatic reconstruction stopped to protect custom source changes.');
}

/**
 * Reconstruct a missing local Factory project from a verified deployed Falco.
 * This is a read-only Cloudflare operation followed by local file generation.
 * Secrets are never read or written to disk; the saved remote fingerprint makes
 * the recovered project eligible for guarded Manage operations.
 */
export async function recoverRemoteProject(root, { accountId, name, authProfile = '' } = {}, { reader = readDeployedProject } = {}) {
  if (!/^[a-f0-9]{32}$/i.test(accountId ?? '') || !/^(?:falco|fox)-[a-z0-9](?:[a-z0-9-]{1,60}[a-z0-9])?$/.test(name ?? '')) {
    throw new Error('Select a valid falco-* or fox-* Worker and its exact Cloudflare account before recovery.');
  }
  const output = path.join(root, '.generated', name);
  if (await optionalStat(output)) throw Object.assign(new Error(`A local project named '${name}' already exists. Refresh it instead of reconstructing over it.`), { httpStatus: 409 });

  const live = await reader({ name, accountId, authProfile });
  if (!live?.remote?.fingerprint || live.remote.detail?.versions?.length !== 1 || live.remote.detail.versions[0].percentage !== 100) {
    throw new Error('The deployed Worker does not have one fully active version. No local project was created.');
  }
  if (!live.runtimeVersion) {
    throw new Error('The deployed code does not expose a recognizable Samy Studio runtime version. Automatic reconstruction stopped rather than inventing source files.');
  }
  const compareVersion = (left, right) => {
    const a = left.split('.').map(Number), b = right.split('.').map(Number);
    for (let index = 0; index < 3; index++) if ((a[index] ?? 0) !== (b[index] ?? 0)) return (a[index] ?? 0) > (b[index] ?? 0) ? 1 : -1;
    return 0;
  };
  if (compareVersion(live.runtimeVersion, RUNTIME_VERSION) > 0) {
    throw new Error(`The deployed Falco runtime (${live.runtimeVersion}) is newer than this Factory (${RUNTIME_VERSION}). Update Factory before reconstructing it.`);
  }
  const runtimeSource = await classifyRuntimeSource(live);
  const { sourceIntegrity, runtimeUpgradeRequired } = runtimeSource;
  const localRuntimeFingerprint = runtimeSource.localRuntimeFingerprint ?? (await runtimeSourceFingerprints(live)).current[0];
  const { rate, budget } = recoveryBindings(live);
  const provider = live.vars.PROVIDER;
  const origins = live.origins;
  const config = normalizeConfig({
    name, business: live.vars.BUSINESS_NAME, provider, model: live.vars.MODEL,
    allowLegacyMock: provider === 'mock', origins, 'mock-reply': live.vars.MOCK_REPLY,
    'rate-limit': String(rate.simple.limit), 'rate-namespace': String(rate.namespace_id),
    'account-id': accountId, 'auth-profile': authProfile,
    'knowledge-mode': live.knowledgeMode,
    ...((live.vars.FALCO_FALLBACK_ENABLED === 'true'||
      (live.vars.FALCO_FALLBACK_ENABLED===undefined&&live.vars.FALCO_FALLBACK_CHAIN_JSON)) ? {
      'fallback-enabled': true,
      'fallback-provider': live.vars.FALCO_FALLBACK_PROVIDER || (()=>{try{return JSON.parse(live.vars.FALCO_FALLBACK_CHAIN_JSON||'[]')[0]?.provider;}catch{return undefined;}})(),
      'fallback-model': live.vars.FALCO_FALLBACK_MODEL || (()=>{try{return JSON.parse(live.vars.FALCO_FALLBACK_CHAIN_JSON||'[]')[0]?.model;}catch{return undefined;}})(),
      ...(live.vars.FALCO_FALLBACK_ON_RATE_LIMIT === 'true' ? { 'fallback-on-rate-limit': true } : {})
    } : {})
  }, root);
  Object.assign(config, {
    faq: live.knowledge.faq,
    instructions: live.knowledge.instructions,
    actions: live.actions,
    examples: live.examples,
    observability: live.settings.observability?.enabled === true,
    budget,
    fallbackSecretConfigured: live.vars.FALCO_FALLBACK_SECRET_CONFIGURED === 'true',
    fallbackChain:live.vars.FALCO_FALLBACK_CHAIN_JSON?JSON.parse(live.vars.FALCO_FALLBACK_CHAIN_JSON):[],
    providerSecretConfigured: live.providerSecretConfigured === true,
    historyEnabled: true,
    source: 'remote-recovery'
  });

  let created = false;
  try {
    const generated = await generate(config);
    if (!generated.written || generated.exists) throw new Error('Samy Studio did not create a new local recovery project.');
    created = true;

    const wranglerPath = path.join(output, 'wrangler.json');
    const wrangler = JSON.parse(await fs.readFile(wranglerPath, 'utf8'));
    wrangler.account_id = accountId;
    for(const key of ['FALCO_TELEMETRY_CONFIG','FALCO_WORKER_NAME','FALCO_CONFIG_SHA']) if(!Object.hasOwn(live.vars,key)) delete wrangler.vars[key];
    wrangler.vars = { ...wrangler.vars, ...live.vars, FALCO_FACTORY_VERSION: VERSION,
      FALCO_RUNTIME_VERSION: RUNTIME_VERSION, FALCO_RUNTIME_MANIFEST_SHA: localRuntimeFingerprint };
    wrangler.ratelimits = [{ name: rate.name, namespace_id: String(rate.namespace_id), simple: { limit: rate.simple.limit, period: 60 } }];
    if (live.knowledgeMode === 'kv') wrangler.kv_namespaces = [{ binding: KV_BINDING, id: live.namespaceId }];
    else delete wrangler.kv_namespaces;
    if (typeof live.settings.compatibility_date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(live.settings.compatibility_date)) {
      wrangler.compatibility_date = live.settings.compatibility_date.slice(0, 10);
    }
    if (Array.isArray(live.settings.compatibility_flags)) wrangler.compatibility_flags = live.settings.compatibility_flags;
    if (typeof live.settings.workers_dev === 'boolean') wrangler.workers_dev = live.settings.workers_dev;
    if (typeof live.settings.preview_urls === 'boolean') wrangler.preview_urls = live.settings.preview_urls;
    applyCloudflareDeploymentSettings(wrangler, live.settings);
    if (live.settings.limits && typeof live.settings.limits === 'object') wrangler.limits = live.settings.limits;
    if (typeof live.settings.logpush === 'boolean') wrangler.logpush = live.settings.logpush;
    if (typeof live.settings.keep_vars === 'boolean') wrangler.keep_vars = live.settings.keep_vars;
    wrangler.observability = live.settings.observability ?? { enabled: false };
    await atomicJson(wranglerPath, wrangler);

    if (live.knowledgeMode === 'kv') {
      await atomicJson(path.join(output, '.falco-kv-state.json'), {
        schema: 1, name, namespaceId: live.namespaceId, revision: live.knowledge.revision
      });
    }
    const markerPath = path.join(output, '.falco-generated.json');
    const marker = JSON.parse(await fs.readFile(markerPath, 'utf8'));
    marker.providerSecretConfigured = live.providerSecretConfigured === true;
    marker.recovery = {
      source: 'cloudflare', accountId, workerVersionId: live.remote.detail.versions[0].id,
      remoteRuntimeVersion: live.runtimeVersion, localRuntimeVersion: RUNTIME_VERSION,
      remoteFactoryVersion: live.factoryVersion, factoryVersion: VERSION, sourceIntegrity, recoveredAt: new Date().toISOString(),
      runtimeUpgradeRequired
    };
    await atomicJson(markerPath, marker);

    const recovered = await readProject(root, name);
    if (recovered.accountId.toLowerCase() !== accountId.toLowerCase() || recovered.name !== name ||
        recovered.faq !== live.knowledge.faq || recovered.instructions !== live.knowledge.instructions ||
        JSON.stringify(recovered.actions) !== JSON.stringify(live.actions) ||
        JSON.stringify(recovered.examples) !== JSON.stringify(live.examples)) {
      throw new Error('The reconstructed local project did not match the verified deployed configuration. Recovery was rolled back.');
    }
    await saveRemote(recovered, live.remote, { fromFactory: false });
    return {
      status: 'loaded', source: 'remote-reconstructed', folder: recovered.folder, name,
      runtimeVersion: live.runtimeVersion, localRuntimeVersion: RUNTIME_VERSION,
      runtimeUpgradeRequired, sourceIntegrity,
      providerSecretConfigured: live.providerSecretConfigured === true,
      fallbackSecretConfigured: live.vars.FALCO_FALLBACK_SECRET_CONFIGURED === 'true',
    fallbackChain:live.vars.FALCO_FALLBACK_CHAIN_JSON?JSON.parse(live.vars.FALCO_FALLBACK_CHAIN_JSON):[],
      extraSecretBindings: live.settings.bindings.filter(binding => binding.type === 'secret_text' &&
        !['OPENAI_API_KEY','GEMINI_API_KEY','ANTHROPIC_API_KEY','FALLBACK_API_KEY',
          'FALCO_FALLBACK_1_API_KEY','FALCO_FALLBACK_2_API_KEY','FALCO_FALLBACK_3_API_KEY'].includes(binding.name)).map(binding => binding.name)
    };
  } catch (error) {
    if (created) await fs.rm(output, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
}

export async function refreshProject(root, folder, { reader = readDeployedProject } = {}) {
  const initial = await readProject(root, folder);
  return withProjectLock(initial.output, async () => {
    await assertNoPendingTransaction(initial.output);
    const project = await readProject(root, folder);
    if (!project.accountId) throw new Error('Select the Cloudflare account before loading deployed settings.');
    const live = await reader(project);
    if ((await readProject(root, folder)).revision !== project.revision) throw new Error('Local project changed while loading. Reload it.');
    const config = JSON.parse(await fs.readFile(path.join(project.output, 'wrangler.json'), 'utf8'));
    // Refresh translates Cloudflare API settings into valid Wrangler v4 config.
    // This also repairs projects reconstructed by older Factory releases.
    applyCloudflareDeploymentSettings(config, live.settings);
    const localRuntimeVars = new Set(['FALCO_FACTORY_VERSION','FALCO_RUNTIME_VERSION','FALCO_RUNTIME_MANIFEST_SHA']);
    for (const name of publicVars) if (!localRuntimeVars.has(name)) delete config.vars[name];
    const remoteVars = Object.fromEntries(Object.entries(live.vars).filter(([name]) => !localRuntimeVars.has(name)));
    Object.assign(config.vars, remoteVars, { KNOWLEDGE_MODE: live.knowledgeMode,
      ALLOWED_ORIGIN: live.origins[0], ALLOWED_ORIGINS: JSON.stringify(live.origins), CLIENT_ACTIONS_JSON: JSON.stringify(live.actions) });
    config.observability = live.settings.observability ?? { enabled: false };
    const rate = live.settings.bindings.find(binding => binding.name === 'CHAT_RATE_LIMITER');
    if (rate) {
      if (rate.type !== 'ratelimit' || !rate.simple || !rate.namespace_id) throw new Error('Invalid deployed rate limiter.');
      config.ratelimits = [...(config.ratelimits ?? []).filter(binding => binding.name !== 'CHAT_RATE_LIMITER'),
        { name: rate.name, namespace_id: rate.namespace_id, simple: rate.simple }];
    }
    config.kv_namespaces = (config.kv_namespaces ?? []).filter(binding => binding.binding !== KV_BINDING);
    const examples=live.examples??emptyExamples();
    // Refuse to silently erase a local library when the deployed Worker predates it.
    if(live.vars[EXAMPLES_BINDING]===undefined && project.examples && JSON.stringify(project.examples)!==JSON.stringify(emptyExamples()))throw Error('Deployed Worker has no Examples checksum but local Examples exist. Local source was kept; review the deployment before refreshing.');
    const marker = JSON.parse(await fs.readFile(path.join(project.output, '.falco-generated.json'), 'utf8'));
    marker.providerSecretConfigured = live.providerSecretConfigured === true;
    if (marker.recovery) {
      marker.recovery.remoteRuntimeVersion = live.runtimeVersion;
      marker.recovery.remoteFactoryVersion = live.factoryVersion;
      const runtimeState = await classifyRuntimeSource(live).catch(() => ({
        sourceIntegrity: 'custom-unverified', runtimeUpgradeRequired: true
      }));
      marker.recovery.sourceIntegrity = runtimeState.sourceIntegrity;
      marker.recovery.runtimeUpgradeRequired = runtimeState.runtimeUpgradeRequired;
    }
    const files = new Map([['wrangler.json', pretty(config)], ['.falco-generated.json', pretty(marker)]]);
    if(live.vars[EXAMPLES_BINDING]!==undefined || await fs.lstat(path.join(project.output,EXAMPLES_FILE)).then(()=>true,e=>e.code==='ENOENT'?false:Promise.reject(e)))files.set(EXAMPLES_FILE,exampleSource(examples));
    if (live.knowledgeMode === 'kv') {
      config.kv_namespaces.push({ binding: KV_BINDING, id: live.namespaceId });
      files.set('wrangler.json', pretty(config));
      files.set('.falco-knowledge.json', pretty({ version: 1, faq: live.knowledge.faq, instructions: live.knowledge.instructions }));
      files.set('.falco-kv-state.json', pretty({ schema: 1, name: project.name, namespaceId: live.namespaceId, revision: live.knowledge.revision }));
    } else {
      files.set('src/business-context.mjs', '// Public, non-secret business text bundled by Samy Studio.\n' +
        `export const businessInstructions = ${JSON.stringify(live.knowledge.instructions)};\nexport const faqText = ${JSON.stringify(live.knowledge.faq)};\n`);
    }
    if (project.sections && (project.faq !== live.knowledge.faq || project.instructions !== live.knowledge.instructions)) files.set('.falco-sections.json', 'null\n');
    // Validate the complete proposed project before replacing any local files.
    const staging = await fs.mkdtemp(path.join(path.dirname(project.output), '.falco-refresh-'));
    try {
      for (const file of MANAGED) {
        await fs.mkdir(path.dirname(path.join(staging, file)), { recursive: true });
        await fs.copyFile(path.join(project.output, file), path.join(staging, file));
      }
      if (project.sections) await fs.writeFile(path.join(staging, '.falco-sections.json'), pretty(project.sections));
      for (const [file, data] of files) await fs.writeFile(path.join(staging, file), data);
      await readProjectAt(staging, project.folder);
    } finally { await fs.rm(staging, { recursive: true, force: true }); }
    const changed = new Map();
    for (const [file, data] of files) {
      const prior = await fs.readFile(path.join(project.output, file), 'utf8').catch(error => { if (error.code === 'ENOENT') return null; throw error; });
      if (prior !== data) changed.set(file, data);
    }
    if (changed.size) {
      const contentChanged = project.faq !== live.knowledge.faq || project.instructions !== live.knowledge.instructions ||
        JSON.stringify(project.actions ?? []) !== JSON.stringify(live.actions ?? []) || JSON.stringify(project.examples??emptyExamples())!==JSON.stringify(examples);
      const snapshot = contentChanged ? await makeSnapshot(project, 'before_remote_refresh') : null;
      await applyProjectFiles(project.output, changed, { reason: 'before-remote-refresh', snapshot });
    }
    await saveRemote(project, live.remote, { fromFactory: false });
    return readProject(root, folder);
  });
}
