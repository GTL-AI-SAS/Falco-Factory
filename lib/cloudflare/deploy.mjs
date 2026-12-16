import {updateTelemetryFingerprint} from '../projects/observability.mjs';
import { assertExamplesRuntime } from '../runtime/examples.mjs';
import { verifyBundle } from '../runtime/bundle-preflight.mjs';
import { assertExpandedRuntime } from '../runtime/expanded-runtime.mjs';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { atomicJson, withProjectLock, assertNoPendingTransaction } from '../projects/project-files.mjs';
import { assertRemote, deploymentLedger, readRemote, trackExpectedDeployment, uuidPattern } from './remote-state.mjs';

import { runWrangler, getCloudflareSession } from './cloudflare-auth.mjs';
import { cfGet } from './cloudflare-api.mjs';
import { providerKeyName } from '../providers/provider-keys.mjs';
import { VERSION } from '../shared/args.mjs';
import { runtimeFiles, runtimeManifest, runtimeManifestFingerprint } from '../runtime/runtime-manifest.mjs';
import { normalizeSource } from '../runtime/source-text.mjs';
import { createCommandDiagnostics } from '../shared/diagnostics.mjs';
export { runProcess } from './wrangler-process.mjs';
export { runWrangler, getCloudflareSession, getCloudflareAuthDiagnostics, classifyCredentialStorage, selectAccount } from './cloudflare-auth.mjs';
export { cfGet } from './cloudflare-api.mjs';

export async function remoteWorkerExists(session, name) {
  return (await cfGet(session, `/workers/scripts/${encodeURIComponent(name)}`)).found;
}
function extractUrl(output) {
  const sanitized = output.replace(/\x1b\[[0-9;]*m/g, '');
  const matches = sanitized.match(/https:\/\/[a-z0-9.-]+\.workers\.dev(?:\/[a-z0-9_/-]*)?/gi) || [];
  return matches.length ? new URL(matches.at(-1)).origin : null;
}
export async function actualWorkerUrl(c, session, output) {
  const parsed = extractUrl(output);
  if (parsed) return parsed;
  // Fallback: account subdomain from official Cloudflare API. Health check validates the URL.
  const info = await cfGet(session, '/workers/subdomain');
  const subdomain = info.result?.subdomain;
  if (!info.found || !/^[a-z0-9-]+$/i.test(subdomain || '')) {
    throw new Error('Worker deployed but workers.dev URL could not be determined. Inspect the Cloudflare dashboard and ensure workers.dev is enabled.');
  }
  return `https://${c.name}.${subdomain}.workers.dev`;
}
export async function withDeploymentSecret(project, apiKey, work, fallbackApiKey = null, fallbackChainKeys = {}) {
  const secrets = {};
  if (apiKey) {
    if (typeof apiKey !== 'string' || apiKey.length > 1024 || /[\r\n\0]/.test(apiKey)) throw new Error('Invalid provider API key format.');
    secrets[providerKeyName(project.provider)] = apiKey;
  }
  if (fallbackApiKey) {
    if (typeof fallbackApiKey !== 'string' || fallbackApiKey.length > 1024 || /[\r\n\0]/.test(fallbackApiKey)) throw new Error('Invalid fallback provider API key format.');
    secrets.FALLBACK_API_KEY = fallbackApiKey;
  }
  if (fallbackChainKeys && (typeof fallbackChainKeys !== 'object' || Array.isArray(fallbackChainKeys))) throw new Error('Invalid ordered fallback credentials.');
  for (const [binding,value] of Object.entries(fallbackChainKeys || {})) {
    if (!['FALCO_FALLBACK_1_API_KEY','FALCO_FALLBACK_2_API_KEY','FALCO_FALLBACK_3_API_KEY'].includes(binding) ||
        typeof value !== 'string' || !value || value.length > 1024 || /[\r\n\0]/.test(value)) {
      throw new Error('Invalid ordered fallback credential format.');
    }
    secrets[binding]=value;
  }
  if (!Object.keys(secrets).length) return work([]);
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'falco-deploy-'));
  try {
    const file = path.join(dir, 'secret.json');
    await fsp.writeFile(file, JSON.stringify(secrets), { flag: 'wx', mode: 0o600 });
    return await work(['--secrets-file', file]);
  } finally { await fsp.rm(dir, { recursive: true, force: true }); }
}

async function stampRuntimeRecoveryMetadata(output, config) {
  const sources = new Map();
  for (const file of runtimeFiles) {
    try { sources.set(file, normalizeSource(await fsp.readFile(path.join(output, file), 'utf8'))); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  async function includeAdditionalSource(directory, relative = 'src') {
    let entries;
    try { entries = await fsp.readdir(directory, { withFileTypes: true }); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    for (const entry of entries) {
      const full = path.join(directory, entry.name), name = relative + '/' + entry.name;
      if (entry.isSymbolicLink()) throw new Error(`Symbolic links are not allowed in Worker source (${name}); deployment stopped before publishing.`);
      if (entry.isDirectory()) await includeAdditionalSource(full, name);
      else if (entry.isFile() && !sources.has(name)) {
        const binary = /\.(?:wasm|bin|png|jpe?g|gif|webp|ico|woff2?)$/i.test(entry.name);
        const data = await fsp.readFile(full);
        sources.set(name, binary ? data : normalizeSource(data.toString('utf8')));
      }
    }
  }
  await includeAdditionalSource(path.join(output, 'src'));
  if (!sources.size) return null;
  const manifestPath = path.join(output, '.falco-runtime.json');
  let prior = null;
  try { prior = JSON.parse(await fsp.readFile(manifestPath, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw new Error('Local runtime manifest is invalid; deployment stopped before publishing.'); }
  const operations = sources.get('src/index.mjs') || sources.get('src/operations.mjs') || '';
  const versionFromSource = operations.match(/\bRUNTIME_VERSION\s*=\s*(['"])([0-9]+\.[0-9]+\.[0-9]+)\1/)?.[2] || null;
  const runtimeVersion = versionFromSource || (typeof prior?.version === 'string' && /^[0-9]+\.[0-9]+\.[0-9]+$/.test(prior.version) ? prior.version : null);
  const manifest = runtimeManifest(sources);
  if (runtimeVersion) manifest.version = runtimeVersion;
  await atomicJson(manifestPath, manifest);
  config.vars ??= {};
  config.vars.FALCO_FACTORY_VERSION = VERSION;
  if (runtimeVersion) {
    config.vars.FALCO_RUNTIME_VERSION = runtimeVersion;
    config.vars.FALCO_RUNTIME_MANIFEST_SHA = runtimeManifestFingerprint(manifest);
  } else {
    delete config.vars.FALCO_RUNTIME_VERSION;
    delete config.vars.FALCO_RUNTIME_MANIFEST_SHA;
  }
  updateTelemetryFingerprint(config);
  return { runtimeVersion, runtimeManifestSha: runtimeVersion ? config.vars.FALCO_RUNTIME_MANIFEST_SHA : null };
}

export async function deploy(c, options = {}) {
  if (options.projectLocked) return deployLocked(c, options);
  return withProjectLock(c.output, () => deployLocked(c, options));
}

async function deployLocked(c, { logger = console.log, apiKey, fallbackApiKey, fallbackChainKeys = {}, preserveFallbackBindings = null,
  preserveSecret = false, preserveFallbackSecret = preserveSecret, requireExisting = false, signal,
  wrangler = runWrangler, sessionReader = getCloudflareSession, remoteReader = readRemote } = {}) {
  await assertNoPendingTransaction(c.output);
  const result = { status: 'preflight', url: null, accountId: null, secret: 'not started' };
  const key = c.provider === 'mock' ? null : apiKey || (!preserveSecret ? process.env.FALCO_PROVIDER_API_KEY : null);
  if (c.provider !== 'mock' && !preserveSecret && !key) throw new Error('Provide the API key in Studio or set FALCO_PROVIDER_API_KEY before deploying.');
  if (c.provider !== 'mock' && preserveSecret && c.providerSecretConfigured === false && !key) {
    throw new Error('This recovered Falco has no configured primary provider secret in Cloudflare. Enter its API key before updating or deploying it.');
  }
  const fallbackEnabled = c.fallbackEnabled === true;
  const fallbackChain = Array.isArray(c.fallbackChain) ? c.fallbackChain : [];
  const fallbackKey = fallbackEnabled && !fallbackChain.length
    ? (fallbackApiKey || (!preserveFallbackSecret ? process.env.FALCO_FALLBACK_API_KEY : null)) : null;
  const chainKeys = fallbackChainKeys && typeof fallbackChainKeys === 'object' ? fallbackChainKeys : {};
  const preservedBindings = new Set(Array.isArray(preserveFallbackBindings) ? preserveFallbackBindings
    : preserveFallbackSecret && c.fallbackSecretConfigured === true ? fallbackChain.map(entry=>entry.secretBinding) : []);
  const fallbackChainConfigured = fallbackChain.length > 0 && fallbackChain.every(entry =>
    (typeof chainKeys[entry.secretBinding] === 'string' && chainKeys[entry.secretBinding].length > 0) ||
    (preserveFallbackSecret && c.fallbackSecretConfigured === true && preservedBindings.has(entry.secretBinding)));
  const fallbackSecretConfigured = fallbackChain.length
    ? fallbackChainConfigured
    : Boolean(fallbackKey || (preserveFallbackSecret && c.fallbackSecretConfigured === true));
  if (fallbackEnabled && !fallbackSecretConfigured) {
    throw new Error(fallbackChain.length
      ? 'The ordered fallback chain is missing one or more independent secret bindings. Supply credentials for new or changed tiers, or preserve the existing configured bindings.'
      : 'Fallback is enabled but its FALLBACK_API_KEY secret is not configured. Enter the fallback API key before deploying.');
  }
  const session = await sessionReader(c, { signal, wrangler });
  c = { ...c, accountId: session.accountId };
  result.accountId = c.accountId;
  const exists = Boolean(await remoteReader(session, c.name));
  if (requireExisting && !exists) throw new Error('Managed update refused. The remote Worker no longer exists in the selected account.');
  if (exists && !c.force) throw new Error(`Remote Worker '${c.name}' already exists. Choose a different name or authorize a managed replacement.`);
  if (exists) await assertRemote(c, session, { remoteReader });
  else if (await deploymentLedger(c)) throw new Error('A previously tracked Worker is missing. Review Cloudflare before recreating it.');
  logger(exists ? 'Remote deployment matches the saved baseline' : 'Remote Worker name available');
  const configPath = path.join(c.output, 'wrangler.json');
  const config = JSON.parse(await fsp.readFile(configPath, 'utf8'));
  if (config.name !== c.name || (config.account_id && config.account_id !== session.accountId)) {
    throw new Error('Cloudflare account or Worker identity differs from the local project.');
  }
  await assertExamplesRuntime(c,config);
  config.vars.FALCO_FALLBACK_SECRET_CONFIGURED = String(fallbackSecretConfigured);
  config.account_id = session.accountId;
  await stampRuntimeRecoveryMetadata(c.output, config);
  await atomicJson(configPath, config);

  if (c.knowledgeMode === 'kv') {
    const { ensureKvNamespace, publishKv } = await import('../runtime/knowledge-kv.mjs');
    await ensureKvNamespace(c, { logger, wrangler, signal });
    // Bundle validation comes before KV publication, after a required namespace is bound.
    if (wrangler === runWrangler) await verifyBundle(c,{wrangler,signal,logger});
    if (!exists || c.publishChangedKv) await publishKv(c, { logger, wrangler, signal, allowExpandedKnowledge:!exists,
      verifyExpandedRuntime:async()=>assertExpandedRuntime(await actualWorkerUrl(c,session,''),c) });
  } else if (wrangler === runWrangler) await verifyBundle(c,{wrangler,signal,logger});
  if (exists) await assertRemote(c, session, { remoteReader });
  else if (await remoteReader(session, c.name)) throw new Error('Worker name became occupied during deployment preflight.');
  signal?.throwIfAborted();
  const marker = 'Falco Factory ' + randomUUID();
  const deployArgs = ['deploy', '--config', 'wrangler.json', '--message', marker];
  let published;
  const started = Date.now();
  try {
    published = await withDeploymentSecret(c, key, flags => wrangler([...deployArgs, ...flags],
      { cwd:c.output,accountId:c.accountId,authProfile:c.authProfile,signal }), fallbackKey,
      fallbackChainConfigured ? chainKeys : {});
  } catch (cause) {
    cause.diagnostics ??= createCommandDiagnostics({ tool:'Wrangler', stage:'publish',
      command:'wrangler deploy --config wrangler.json --message "Falco Factory [deployment marker]" [optional temporary secrets file]',
      cwd:c.output, error:cause?.stack || cause?.message || String(cause), durationMs:Date.now()-started });
    throw cause;
  }
  if (published.code !== 0) {
    const subdomainMissing = /register a workers\.dev subdomain/i.test(published.stdout + published.stderr);
    const error = new Error(subdomainMissing
      ? 'Register a workers.dev subdomain in Cloudflare, then retry from Factory.'
      : 'Wrangler deployment failed (exit ' + published.code + '). Review Cloudflare before retrying.');
    error.code = 'wrangler_deploy_failed';
    error.diagnostics = createCommandDiagnostics({ tool:'Wrangler', stage:'publish',
      command:'wrangler deploy --config wrangler.json --message "Falco Factory [deployment marker]" [optional temporary secrets file]',
      cwd:c.output, result:published, durationMs:Date.now()-started });
    throw error;
  }
  result.status = 'deployed';
  try { result.url = await actualWorkerUrl(c, session, published.stdout + '\n' + published.stderr); }
  catch (error) { result.urlError = error.message; }
  const versionId = published.stdout.match(/Current Version ID:\s*([a-f0-9-]{36})/i)?.[1];
  try {
    if (!uuidPattern.test(versionId ?? '')) throw new Error('Wrangler did not report a Worker version ID.');
    await trackExpectedDeployment(c, session, remote => remote.detail.versions.length === 1 &&
      remote.detail.versions[0].id === versionId && remote.detail.versions[0].percentage === 100, { remoteReader });
  } catch (error) {
    return { ...result, status: 'unconfirmed_deployment', remoteError: error.message };
  }
  logger('Deployment and active version recorded');
  result.secret = c.provider === 'mock' ? 'not required' : key ? 'configured' : 'preserved (not changed)';
  result.fallbackSecret = fallbackEnabled ? (fallbackKey || Object.keys(chainKeys).length ? 'configured' : 'preserved (not changed)') : 'disabled';
  logger(`Secrets: primary ${result.secret}; fallback ${result.fallbackSecret}`);
  return result;
}
