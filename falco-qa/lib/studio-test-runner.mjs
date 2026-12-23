import {normalizeEvaluatorConfig,EVALUATOR_BINDING,EVALUATOR_CONFIG} from './semantic-evaluator.mjs';
import {normalizeDiagnosticSelection} from './live-selection.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseTapFailures, sanitizeTapDiagnostics } from './tap-diagnostics.mjs';
import { resolveFallbackQualification } from './fallback-adapter.mjs';

const ENV_ALLOWLIST = new Set(['PATH','Path','HOME','USERPROFILE','SystemRoot','SYSTEMROOT','TEMP','TMP','TMPDIR','APPDATA','LOCALAPPDATA','PATHEXT','COMSPEC','PLAYWRIGHT_BROWSERS_PATH']);
const FOLDER = /^[a-z][a-z0-9-]{1,61}[a-z0-9]$/;
const PRIMARY_BINDINGS = Object.freeze({ openai:'OPENAI_API_KEY', gemini:'GEMINI_API_KEY', anthropic:'ANTHROPIC_API_KEY' });
const CREDENTIAL_NAME = /^[A-Z][A-Z0-9_]{2,63}$/;

export function testEnvironment(source = process.env) {
  return Object.fromEntries(Object.entries(source).filter(([key]) => ENV_ALLOWLIST.has(key)));
}


function validCredential(value) {
  return typeof value === 'string' && value.length >= 8 && value.length <= 1024 && value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);
}

function fallbackCredentialBindings(project) {
  if (project?.fallbackEnabled !== true) return [];
  if (Array.isArray(project.fallbackChain) && project.fallbackChain.length) {
    return project.fallbackChain.map((entry, index) => ({
      binding: entry?.secretBinding || `FALCO_FALLBACK_${index + 1}_API_KEY`,
      provider: entry?.provider, model: entry?.model,
    }));
  }
  return [{ binding:'FALLBACK_API_KEY', provider:project.fallbackProvider, model:project.fallbackModel }];
}

function existingCredential(source, binding) {
  const candidates = [source?.[binding]];
  if (binding === PRIMARY_BINDINGS.openai || binding === PRIMARY_BINDINGS.gemini || binding === PRIMARY_BINDINGS.anthropic) candidates.push(source?.FALCO_PROVIDER_API_KEY);
  if (binding === 'FALLBACK_API_KEY') candidates.push(source?.FALCO_FALLBACK_API_KEY);
  return candidates.find(validCredential) || '';
}

/** Returns credential availability only; secret values never leave the Studio process. */
export function liveCredentialRequirements(project, source = process.env) {
  const primaryBinding = PRIMARY_BINDINGS[project?.provider];
  if (!primaryBinding) return { valid:false, reason:'unsupported_primary_provider', primary:null, fallback:[] };
  const fallback = resolveFallbackQualification(project, source);
  const fallbackBindings = fallbackCredentialBindings(project);
  return {
    valid: fallback.valid !== false,
    ...(fallback.valid === false ? { reason:'invalid_fallback_configuration' } : {}),
    provider:project.provider, model:project.model,
    primary:{ binding:primaryBinding, configured:Boolean(existingCredential(source, primaryBinding)) },
    fallback:fallbackBindings.map(entry => ({
      ...entry, configured:Boolean(existingCredential(source, entry.binding)),
    })),
  };
}

/** Build a least-privilege child environment for one live run. Only selected provider credentials are added. */
export function createLiveQualificationEnvironment(project, supplied = {}, source = process.env, evaluatorInput = null) {
  if (!supplied || typeof supplied !== 'object' || Array.isArray(supplied)) throw new Error('Live qualification credentials must be supplied as named fields.');
  const requirements = liveCredentialRequirements(project, source);
  if (!requirements.primary) throw new Error('The saved primary provider is unsupported for Live AI Qualification.');
  if (!requirements.valid) throw new Error('The saved fallback configuration is invalid. Review the fallback provider chain before running Live AI Qualification.');
  const evaluator=normalizeEvaluatorConfig(evaluatorInput,project);
  const bindings = [requirements.primary.binding, ...requirements.fallback.map(entry => entry.binding),...(evaluator.enabled&&evaluator.credentialSource==='dedicated'?[EVALUATOR_BINDING]:[])];
  if (Object.keys(supplied).some(binding => !bindings.includes(binding) || !CREDENTIAL_NAME.test(binding))) {
    throw new Error('The credential form contains an unsupported provider credential field.');
  }
  const env = testEnvironment(source);
  const missing = [];
  for (const binding of bindings) {
    const entered = supplied[binding];
    if (entered !== undefined && entered !== '' && !validCredential(entered)) {
      throw new Error(`The credential entered for ${binding} is invalid. Check its length and remove whitespace or line breaks.`);
    }
    const value = (typeof entered === 'string' && entered.length ? entered : '') || existingCredential(source, binding);
    if (!value) missing.push(binding);
    else env[binding] = value;
  }
  if (missing.length) throw new Error(`Missing required Live AI credentials: ${missing.join(', ')}. Enter them in the credential dialog; remote Cloudflare secrets are never retrieved.`);
  if(evaluator.enabled)env[EVALUATOR_CONFIG]=JSON.stringify(evaluator);
  return env;
}

export function sanitizeTestOutput(output, env = process.env, maxBytes = 120_000) {
  let value = sanitizeTapDiagnostics(output);
  const secrets = Object.entries(env).filter(([key, secret]) => /(?:API_KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL)/i.test(key) &&
    typeof secret === 'string' && secret.length >= 8).map(([,secret]) => secret);
  for (const secret of secrets) value = value.split(secret).join('[REDACTED]');
  if (Buffer.byteLength(value, 'utf8') > maxBytes) {
    while (Buffer.byteLength(value, 'utf8') > maxBytes - 80) value = value.slice(Math.floor(value.length * 0.1));
    value = '[Earlier output truncated for safety and size.]\n' + value;
  }
  return value;
}

export function normalizeTestDirectory(directory) {
  return String(directory).split(/[\\/]+/).filter(Boolean).join('/');
}

async function testFiles(root, directory) {
  // Task arguments are serialized into a cross-platform CLI contract.
  // Keep filesystem access native, but always pass relative POSIX-style paths
  // to Node's test runner so Windows backslashes cannot leak into diagnostics
  // or make deterministic allowlist assertions platform-dependent.
  const normalizedDirectory = normalizeTestDirectory(directory);
  const full = path.join(root, ...normalizedDirectory.split('/'));
  const entries = await fs.readdir(full, { withFileTypes:true });
  return entries.filter(entry => entry.isFile() && /^[a-z0-9][a-z0-9._-]*\.test\.mjs$/i.test(entry.name))
    .map(entry => `${normalizedDirectory}/${entry.name}`).sort();
}

/** Build commands from a strict allowlist. No UI-supplied executable, path or shell fragment is accepted. */
export async function buildStudioTestTask({ task, folder, project, root, maxProviderRequests, maxChatRequests, confirmName, scenarioDelayMs = 5_000, turnDelayMs = 1_000, fallbackDelayMs = 1_000, adaptiveQuotaHandling = true, maxRateLimitRetries = 3, resumeLive = false, selection }) {
  if (!FOLDER.test(folder || '') || !project || project.folder !== folder || !FOLDER.test(project.name || '')) {
    throw new Error('Select a valid local Falco project before running tests.');
  }
  const providerRequestCap=maxProviderRequests??maxChatRequests;
  const node = process.execPath;
  const cli = path.join(root, 'falco-qa', 'qualification-cli.mjs');
  if (task === 'technical') return { label:'Technical Qualification', command:node, cwd:root,
    args:[cli,'technical',folder], displayCommand:`node qualification-cli.mjs technical ${folder}`, envMode:'minimal', timeoutMs:300_000 };
  if (task === 'live') {
    if (confirmName !== project.name) throw new Error('Live qualification requires typing the exact Worker name.');
    if (!Number.isInteger(providerRequestCap) || providerRequestCap < 1 || providerRequestCap > 500) throw new Error('Set an explicit live provider HTTP attempt cap from 1 to 500.');
    if (!Number.isInteger(scenarioDelayMs) || scenarioDelayMs < 0 || scenarioDelayMs > 600_000) throw new Error('Scenario delay must be between 0 and 600 seconds.');
    if (!Number.isInteger(turnDelayMs) || turnDelayMs < 1_000 || turnDelayMs > 5_000) throw new Error('Turn delay must be between 1 and 5 seconds.');
    if (!Number.isInteger(fallbackDelayMs) || fallbackDelayMs < 0 || fallbackDelayMs > 5_000) throw new Error('Fallback delay must be between 0 and 5 seconds.');
    if (typeof adaptiveQuotaHandling !== 'boolean') throw new Error('Adaptive quota handling must be a boolean.');
    if (!Number.isInteger(maxRateLimitRetries) || maxRateLimitRetries < 0 || maxRateLimitRetries > 5) throw new Error('Rate-limit retries must be between 0 and 5.');
    if (typeof resumeLive !== 'boolean') throw new Error('Resume selection must be a boolean.');
    if(selection!==undefined&&selection!==null){
      if(resumeLive)throw Error('Selected-scenario runs cannot resume full qualification.');
      selection=normalizeDiagnosticSelection(selection);
    }
    const args=[cli,'live',folder,project.name,String(providerRequestCap),String(scenarioDelayMs),String(turnDelayMs),String(fallbackDelayMs),String(adaptiveQuotaHandling),String(maxRateLimitRetries),resumeLive?'resume':'fresh',...(selection?[JSON.stringify(selection)]:[])];
    const timeoutMs=Math.min(7*24*60*60*1000,Math.max(30*60*1000,
      scenarioDelayMs*100+turnDelayMs*500+fallbackDelayMs*providerRequestCap+providerRequestCap*95_000+
      maxRateLimitRetries*3_600_000+15*60*1000));
    return { label:selection?.counted?'Live AI rerun (counts toward the gate)':selection?'Live AI diagnostic (not a qualification gate)':'Live AI Qualification', selection:selection??null, command:node, cwd:root,
      args, displayCommand:`node qualification-cli.mjs live ${folder} ${project.name} ${providerRequestCap} ${scenarioDelayMs} ${turnDelayMs} ${fallbackDelayMs} ${adaptiveQuotaHandling} ${maxRateLimitRetries} ${resumeLive?'resume':'fresh'}`,
      envMode:'scoped-live', timeoutMs, maxProviderRequests:providerRequestCap, scenarioDelayMs, turnDelayMs, fallbackDelayMs, adaptiveQuotaHandling, maxRateLimitRetries, resumeLive };
  }
  const directory = task === 'providers' ? 'tests/providers' : task === 'runtime' ? 'tests/runtime' : null;
  let files=[];
  if(directory)files=await testFiles(root,directory);
  else if(task==='regression'){
    const entries=await fs.readdir(path.join(root,'tests'),{withFileTypes:true});
    for(const entry of entries.filter(item=>item.isDirectory()).sort((a,b)=>a.name.localeCompare(b.name)))files.push(...await testFiles(root,path.join('tests',entry.name)));
  }else throw new Error('Unsupported Studio test task.');
  if (!files.length) throw new Error(`No test files found for ${task}.`);
  const label=task==='providers'?'Provider diagnostics':task==='runtime'?'Runtime diagnostics':'Full local regression';
  const timeoutMs=task==='regression'?600_000:180_000;
  return { label, command:node, cwd:root,
    args:['--test','--test-reporter=tap',...files], displayCommand:`node --test --test-reporter=tap ${files.join(' ')}`, envMode:'minimal', timeoutMs };
}

export function summarizeTapOutput(output) {
  return { failures:parseTapFailures(output), output:sanitizeTapDiagnostics(output) };
}
