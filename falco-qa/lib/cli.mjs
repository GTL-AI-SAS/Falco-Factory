import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout, stderr } from 'node:process';
import { randomUUID } from 'node:crypto';
import { manifestFingerprint, generateActionUseCases, generateActionCoverage, generateSimulationFixtures, mergeGeneratedUseCases, WORKER_NAME_PATTERN } from './manifest.mjs';
import { validateQaPackage } from './validate.mjs';
import { runLiveProviderCanary } from './live-client.mjs';

const TEST_DIRS = Object.freeze({ contract: 'contract', handler: 'handler', simulate: 'simulation', browser: 'browser', live: 'live' });
const safeWorker = value => typeof value === 'string' && WORKER_NAME_PATTERN.test(value);
const exists = async file => fs.access(file).then(() => true, () => false);
const readJson = async file => JSON.parse(await fs.readFile(file, 'utf8'));
const writeJson = async (file, value) => fs.writeFile(file, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });

export function parseQaArgs(args) {
  const [command, ...rest] = args;
  const values = {};
  for (let index = 0; index < rest.length; index++) {
    const token = rest[index];
    if (!token.startsWith('--')) throw new Error(`Unexpected QA argument: ${token}`);
    const [key, inline] = token.slice(2).split('=', 2);
    if (['confirm-live', 'allow-production', 'json'].includes(key)) {
      if (inline !== undefined) throw new Error(`--${key} does not accept a value.`);
      values[key] = true;
      continue;
    }
    if (!['worker', 'target', 'suite', 'max-requests'].includes(key)) throw new Error(`Unknown QA option: --${key}`);
    const value = inline ?? rest[++index];
    if (!value || value.startsWith('--') || Object.hasOwn(values, key)) throw new Error(`--${key} requires one value and cannot be repeated.`);
    values[key] = value;
  }
  return { command, values };
}

export function validateLiveGate({ spec, worker, target, suite, maxRequests, confirmLive, interactive, typedWorker, allowProduction = false, typedProduction }) {
  const errors = [];
  if (!confirmLive) errors.push('Live evaluations require --confirm-live.');
  if (!interactive) errors.push('Live evaluations require an interactive terminal for the Worker-name confirmation.');
  if (typedWorker !== worker) errors.push('The typed Worker name did not match exactly.');
  if (!safeWorker(worker) || worker !== spec?.worker) errors.push('Select the exact Worker registered in this QA package.');
  if (typeof suite !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,31}$/.test(suite)) errors.push('A valid --suite is required.');
  if (!Number.isInteger(maxRequests) || maxRequests < 1 || maxRequests > 100) errors.push('--max-requests is mandatory and must be between 1 and 100.');
  const isProductionTarget = typeof target === 'string' && /^production(?:-[a-z0-9-]+)?$/.test(target);
  const isNonProductionTarget = typeof target === 'string' && /^(?:staging|isolated)(?:-[a-z0-9-]+)?$/.test(target);
  if (!isProductionTarget && !isNonProductionTarget) errors.push('Target must be a named staging, isolated or explicitly authorized production environment.');
  const selectedTarget = (spec?.liveTargets ?? []).find(item => item.name === target);
  if (!selectedTarget) errors.push(`Live target ${String(target ?? '(missing)')} is not configured in falco-spec.json.`);
  else if (isProductionTarget) {
    if (!allowProduction) errors.push('Production evaluations require the explicit --allow-production flag.');
    if (typedProduction !== 'PRODUCTION') errors.push('Production evaluations require typing the exact word PRODUCTION at the confirmation prompt.');
    if (selectedTarget.environment !== 'production') errors.push('The selected production target must explicitly declare environment: production.');
    if (spec?.policy?.allowProductionLiveEvaluations !== true) errors.push('This QA package has not explicitly enabled production live evaluations.');
    if (!spec?.endpoint || selectedTarget.endpoint !== spec.endpoint) errors.push('Production target endpoint must exactly match the canonical Worker endpoint in falco-spec.json.');
    if (spec?.actionProtocolVersion !== 3) errors.push('Production use-case workflow evaluations require action protocol v3.');
    if (suite !== 'use-cases') errors.push('Production is restricted to the 18-case use-cases suite.');
    if (!Number.isInteger(maxRequests) || maxRequests > 60) errors.push('Production use-case evaluations are capped at 60 chat HTTP requests.');
    if (!Number.isInteger(maxRequests) || maxRequests < 45) errors.push('Production use-case evaluations require at least 45 chat HTTP requests: one provider canary plus the 44-request canonical workflow budget.');
  } else if (!['staging', 'isolated'].includes(selectedTarget.environment)) errors.push('Non-production live targets must explicitly declare environment: staging or isolated.');
  if (errors.length) return { allowed: false, errors };
  return { allowed: true, target: selectedTarget };
}

async function resolveWorkspace(cwd) {
  let current = path.resolve(cwd);
  for (;;) {
    const direct = path.join(current, 'falco-qa');
    if (await exists(path.join(direct, 'cli.mjs'))) return { workspaceRoot: current, qaRoot: direct };
    if (path.basename(current) === 'falco-qa' && await exists(path.join(current, 'cli.mjs'))) return { workspaceRoot: path.dirname(current), qaRoot: current };
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  throw new Error('Cannot find the falco-qa directory. Run this command from the host project or its falco-qa directory.');
}

export async function loadRegistry(qaRoot) {
  const registryFile = path.join(qaRoot, 'registry.json');
  const registry = await exists(registryFile) ? await readJson(registryFile) : { schemaVersion: 1, workers: [] };
  if (!Array.isArray(registry.workers)) throw new Error('falco-qa/registry.json must contain a workers array.');
  const entries = new Map();
  for (const entry of registry.workers) {
    if (safeWorker(entry.worker)) entries.set(entry.worker, entry);
  }
  const reserved = new Set(['lib', 'schemas', 'templates', 'node_modules', 'reports', 'archive']);
  for (const item of await fs.readdir(qaRoot, { withFileTypes: true })) {
    if (!item.isDirectory() || reserved.has(item.name) || item.name.startsWith('.')) continue;
    const specFile = path.join(qaRoot, item.name, 'falco-spec.json');
    if (!(await exists(specFile))) continue;
    try {
      const spec = await readJson(specFile);
      if (safeWorker(spec.worker) && spec.worker === item.name && !entries.has(spec.worker)) entries.set(spec.worker, { worker: spec.worker, path: item.name });
    } catch { /* An invalid package is reported when explicitly selected, not silently registered. */ }
  }
  return { ...registry, workers: [...entries.values()] };
}

async function loadWorker({ workspaceRoot, qaRoot, worker }) {
  if (!safeWorker(worker)) throw new Error('Use --worker with an exact falco-* Worker name.');
  const registry = await loadRegistry(qaRoot);
  const entry = registry.workers.find(item => item.worker === worker);
  if (!entry) throw new Error(`Worker ${worker} is not registered or discoverable in falco-qa/.`);
  const packagePath = path.resolve(qaRoot, entry.path ?? worker);
  if (!packagePath.startsWith(qaRoot + path.sep)) throw new Error('Unsafe QA package path in registry.');
  let manifestPath;
  if (entry.manifestPath) {
    manifestPath = path.resolve(workspaceRoot, entry.manifestPath);
    if (!manifestPath.startsWith(workspaceRoot + path.sep)) throw new Error('Unsafe manifest path in registry.');
  } else {
    const rootManifestPath = path.join(workspaceRoot, 'ACTIONS_MANIFEST.json');
    if (await exists(rootManifestPath)) {
      try { if ((await readJson(rootManifestPath)).worker === worker) manifestPath = rootManifestPath; } catch { /* Use the package snapshot below. */ }
    }
    manifestPath ??= path.join(packagePath, 'actions-manifest.json');
  }
  const manifest = await readJson(manifestPath);
  const discoveryCatalogPath = path.join(packagePath, 'discovery', 'discovery-catalog.json');
  const capabilityGapsPath = path.join(packagePath, 'discovery', 'capability-gaps.json');
  const [spec, useCasesDocument, coverageDocument, fixturesDocument, discoveryCatalog, capabilityGapsDocument, productSpec] = await Promise.all([
    readJson(path.join(packagePath, 'falco-spec.json')),
    readJson(path.join(packagePath, 'use-cases.json')),
    readJson(path.join(packagePath, 'action-coverage.json')),
    readJson(path.join(packagePath, 'fixtures', 'simulation-fixtures.json')),
    exists(discoveryCatalogPath) ? readJson(discoveryCatalogPath) : null,
    exists(capabilityGapsPath) ? readJson(capabilityGapsPath) : null,
    exists(path.join(packagePath, 'product-spec.json')) ? readJson(path.join(packagePath, 'product-spec.json')) : null
  ]);
  return { entry, packagePath, manifestPath, manifest, spec, useCasesDocument, coverageDocument, fixturesDocument, discoveryCatalog, capabilityGapsDocument, productSpec };
}
function printValidation(report, log) {
  log(`Actions: ${report.counts.actions} · Use cases: ${report.counts.useCases} · Approved coverage: ${report.counts.coveredActions} · Draft coverage: ${report.counts.draftCoveredActions} · Uncovered: ${report.counts.uncoveredActions} · Fixtures: ${report.counts.fixtures}`);
  if (report.counts.discoveryUseCases !== undefined) log(`Discovery records: ${report.counts.discoveryUseCases} · Journeys: ${report.counts.userJourneys ?? 0} · Supporting: ${report.counts.supportingCapabilities ?? 0} · Cross-cutting: ${report.counts.crossCuttingRequirements ?? 0} · Negative: ${report.counts.negativeScenarios ?? 0}`);
  if (report.counts.discoveryUseCases !== undefined) log(`Capability classification: ${report.counts.supportedDiscovery} supported · ${report.counts.proposedDiscovery} proposed · ${report.counts.unsupportedDiscovery} unsupported · ${report.counts.capabilityGaps} gaps`);
  if (report.counts.productSpecStatus) log(`Product spec: ${report.counts.productSpecStatus} · ${report.counts.productInitiatives ?? 0} initiatives`);
  for (const warning of report.warnings) log(`WARNING: ${warning}`);
  for (const error of report.errors) log(`ERROR: ${error}`);
  log(report.valid ? 'QA package validation: PASS' : 'QA package validation: FAIL');
}

async function collectTestFiles(folder) {
  if (!(await exists(folder))) return [];
  const result = [];
  async function walk(current) {
    for (const item of await fs.readdir(current, { withFileTypes: true })) {
      const target = path.join(current, item.name);
      if (item.isDirectory()) await walk(target);
      else if (item.isFile() && item.name.endsWith('.test.mjs')) result.push(target);
    }
  }
  await walk(folder);
  return result.sort();
}

async function collectTestInventory(packagePath) {
  const levels = { contract: 'contract', handler: 'handler', simulation: 'simulation', browser: 'browser', live: 'live' };
  const inventory = {};
  for (const [level, folder] of Object.entries(levels)) {
    const files = await collectTestFiles(path.join(packagePath, 'tests', folder));
    inventory[level] = files.map(file => path.relative(packagePath, file).split(path.sep).join('/'));
  }
  return inventory;
}

export function parseTestSummary(output) {
  const text = String(output ?? '').replace(/\u001b\[[0-9;]*m/g, '');
  const reporters = [
    { name: 'tap', marker: /^\s*# tests (\d+)\s*$/m, fields: { passed: /^\s*# pass (\d+)\s*$/m, failed: /^\s*# fail (\d+)\s*$/m, skipped: /^\s*# skipped (\d+)\s*$/m, cancelled: /^\s*# cancelled (\d+)\s*$/m } },
    { name: 'spec', marker: /^\s*ℹ\s+tests\s+(\d+)\s*$/m, fields: { passed: /^\s*ℹ\s+pass\s+(\d+)\s*$/m, failed: /^\s*ℹ\s+fail\s+(\d+)\s*$/m, skipped: /^\s*ℹ\s+skipped\s+(\d+)\s*$/m, cancelled: /^\s*ℹ\s+cancelled\s+(\d+)\s*$/m } }
  ];
  for (const reporter of reporters) {
    const totalMatch = text.match(reporter.marker);
    if (!totalMatch) continue;
    const read = pattern => Number(text.match(pattern)?.[1] ?? 0);
    return {
      available: true,
      reporter: reporter.name,
      total: Number(totalMatch[1]),
      passed: read(reporter.fields.passed),
      failed: read(reporter.fields.failed),
      skipped: read(reporter.fields.skipped),
      cancelled: read(reporter.fields.cancelled)
    };
  }
  return { available: false, reporter: null, total: 0, passed: 0, failed: 0, skipped: 0, cancelled: 0 };
}


export function classifySuiteStatus({ exitCode = 0, summary = {} } = {}) {
  if (exitCode !== 0 || (summary.failed ?? 0) > 0 || (summary.cancelled ?? 0) > 0) return 'failed';
  if ((summary.total ?? 0) > 0 && (summary.skipped ?? 0) === summary.total) return 'skipped';
  if ((summary.skipped ?? 0) > 0) return 'passed_with_skips';
  return 'passed';
}

async function runNodeTests({ files, cwd, env, onStdout = text => stdout.write(text), onStderr = text => stderr.write(text), spawnImpl = spawn }) {
  if (!files.length) throw new Error('No executable test files were generated for this test level. The integration agent must add them before this suite can run.');
  const output = { stdout: '', stderr: '' };
  const child = spawnImpl(process.execPath, ['--test', '--test-reporter=tap', '--test-concurrency=1', ...files], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', chunk => { const text = chunk.toString(); output.stdout += text; onStdout(text); });
  child.stderr.on('data', chunk => { const text = chunk.toString(); output.stderr += text; onStderr(text); });
  const exitCode = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', code => resolve(code ?? 1));
  });
  const summary = parseTestSummary(output.stdout + '\n' + output.stderr);
  if (!summary.available || summary.total < 1) throw new Error('Node test runner did not report any executed tests; refusing to record a false 0/0 pass.');
  return { exitCode, summary, stdout: output.stdout, stderr: output.stderr };
}

async function writeReport(packagePath, data) {
  const directory = path.join(packagePath, 'reports');
  await fs.mkdir(directory, { recursive: true });
  const safeStamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `${safeStamp}-${data.suite}-${randomUUID().slice(0, 8)}.json`;
  await writeJson(path.join(directory, filename), data);
  return filename;
}

async function promptForWorker(worker, input = stdin, output = stdout, targetEnvironment = 'staging/isolated') {
  if (!input.isTTY || !output.isTTY) return null;
  const rl = createInterface({ input, output });
  try { return (await rl.question(`Live evaluation will call ${worker} at the configured ${targetEnvironment} endpoint. Type the exact Worker name to continue: `)).trim(); }
  finally { rl.close(); }
}

async function promptForProduction(input = stdin, output = stdout, maxRequests = 60) {
  if (!input.isTTY || !output.isTTY) return null;
  const rl = createInterface({ input, output });
  try {
    output.write(`WARNING: this will send up to ${maxRequests} real chat HTTP requests to the PRODUCTION Falco Worker. Action results are simulated; Studio handlers and Cloudflare mutations will NOT run. Type PRODUCTION to continue: `);
    return (await rl.question('')).trim();
  } finally { rl.close(); }
}

export async function verifyLiveTargetHealth({ endpoint, actionProtocolVersion = 3, fetchImpl = fetch } = {}) {
  let healthUrl;
  try { healthUrl = new URL('/health', endpoint).href; }
  catch { throw new Error('Live target health preflight failed: configured endpoint is invalid. No model requests were sent.'); }
  let response;
  try {
    response = await fetchImpl(healthUrl, { method:'GET', redirect:'error', cache:'no-store', signal:AbortSignal.timeout(6000), headers:{ Accept:'application/json' } });
  } catch {
    throw new Error(`Live target health preflight failed: ${healthUrl} could not be reached. No model requests were sent.`);
  }
  const health = await response.json().catch(() => null);
  if (!response.ok || health?.status !== 'ok' || health?.service !== 'falco') {
    throw new Error(`Live target health preflight failed (HTTP ${response.status}). Expected status=ok and service=falco. No model requests were sent.`);
  }
  if (health?.actionProtocolVersion !== actionProtocolVersion) {
    throw new Error(`Live target protocol mismatch: expected actionProtocolVersion ${actionProtocolVersion}, received ${health?.actionProtocolVersion ?? 'missing'}. No model requests were sent.`);
  }
  return { status:'passed', httpStatus:response.status, runtimeVersion:typeof health.runtimeVersion === 'string' ? health.runtimeVersion : null, actionProtocolVersion:health.actionProtocolVersion };
}

export const DEFAULT_LIVE_REQUEST_INTERVAL_MS = 8500;

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export function parseLiveTraceOutput(output = '') {
  const traces = [];
  for (const line of String(output).split(/\r?\n/)) {
    const marker = 'FALCO_QA_TRACE ';
    const index = line.indexOf(marker);
    if (index < 0) continue;
    const raw = line.slice(index + marker.length).trim();
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && typeof parsed.useCaseId === 'string') traces.push(parsed);
    } catch { /* A malformed trace line is ignored; the TAP failure remains visible. */ }
  }
  return traces;
}

// Canonical scenario reports must be independent of the test reporter. A
// missing/duplicate/malformed record is a reporting failure, never a pass.
export function collectLiveScenarioRecords(expectedIds, jsonl = '', {blockedReason} = {}) {
  const expected = new Set(expectedIds), records = new Map(), errors = [];
  for (const line of String(jsonl).split(/\r?\n/).filter(line => line.trim())) {
    let record;
    try { record = JSON.parse(line); } catch { errors.push('Malformed scenario record.'); continue; }
    if (!expected.has(record?.useCaseId) || !['passed','failed','skipped'].includes(record.status) || !Array.isArray(record.actionTrace)) {
      errors.push('Unexpected or invalid scenario record.'); continue;
    }
    if (records.has(record.useCaseId)) { errors.push(`Duplicate scenario record: ${record.useCaseId}.`); continue; }
    records.set(record.useCaseId, record);
  }
  const missingIds = expectedIds.filter(id => !records.has(id));
  const actionTraces = expectedIds.map(useCaseId => records.get(useCaseId) ?? {
    useCaseId, status:blockedReason ? 'blocked' : 'not_run', category:blockedReason ? 'infrastructure' : 'reporting',
    stage:blockedReason ? 'preflight' : 'missing_record', actionTrace:[],
    error:blockedReason ?? 'No terminal scenario record was received; execution/outcome is unverified.'
  });
  if (!blockedReason && missingIds.length) errors.push(`Missing terminal scenario records: ${missingIds.join(', ')}.`);
  return {actionTraces,traceCount:actionTraces.length,recordedTraceCount:records.size,complete:!missingIds.length && !errors.length,missingIds,reportingErrors:errors};
}

// Counts only observed diagnostics; older Workers or network failures remain unknown.
export function collectProviderAccounting(chatRequestsUsed, canary, traces = []) {
  const diagnostics = [canary?.providerDiagnostics, ...traces.flatMap(record => (record.actionTrace ?? []).map(step => step.providerDiagnostics))].filter(d => d && Number.isSafeInteger(d.providerAttempts) && Array.isArray(d.attempts));
  const knownAttempts=diagnostics.flatMap(d=>d.attempts.filter(a=>a.attempted!==false));
  const usage=knownAttempts.filter(a=>Number.isSafeInteger(a.usage?.input)&&Number.isSafeInteger(a.usage?.output));
  return {knownProviderAttempts:diagnostics.length?diagnostics.reduce((n,d)=>n+d.providerAttempts,0):null,
    requestsWithProviderDiagnostics:diagnostics.length,unknownProviderRequestCount:Number.isSafeInteger(chatRequestsUsed)?Math.max(0,chatRequestsUsed-diagnostics.length):null,
    knownFallbackAttempts:diagnostics.length?knownAttempts.filter(a=>a.fallback===true).length:null,
    knownInputTokens:usage.length?usage.reduce((n,a)=>n+a.usage.input,0):null,knownOutputTokens:usage.length?usage.reduce((n,a)=>n+a.usage.output,0):null,attemptsWithKnownUsage:usage.length};
}

function serializeCanaryFailure(error) {
  return {
    status: 'failed',
    code: error?.code ?? 'provider_canary_failed',
    source: error?.source ?? 'unknown',
    httpStatus: error?.httpStatus ?? null,
    providerStatus: error?.providerStatus ?? null,
    retryAfterSeconds: error?.retryAfterSeconds ?? null,
    requestId: error?.requestId ?? null,
    retryable: error?.retryable ?? false,
    ...(error?.providerDiagnostics?{providerDiagnostics:error.providerDiagnostics}:{}),
    message: String(error?.message ?? 'Provider canary failed.').slice(0, 500)
  };
}

async function runSuite({ command, loaded, workspaceRoot, values, io, spawnImpl, fetchImpl = fetch, sleepImpl = sleep }) {
  const testInventory = await collectTestInventory(loaded.packagePath);
  const validation = await validateQaPackage({ spec: loaded.spec, manifest: loaded.manifest, useCasesDocument: loaded.useCasesDocument, coverageDocument: loaded.coverageDocument, fixturesDocument: loaded.fixturesDocument, discoveryCatalog: loaded.discoveryCatalog, capabilityGapsDocument: loaded.capabilityGapsDocument, productSpec: loaded.productSpec, testInventory });
  printValidation(validation, io.log);
  if (!validation.valid) throw new Error('QA package is invalid; fix the reported issues before running tests.');
  const layer = TEST_DIRS[command];
  const testFolder = path.join(loaded.packagePath, 'tests', layer);
  let files = await collectTestFiles(testFolder);
  if (command === 'live' && values.suite !== 'full') {
    files = files.filter(file => path.basename(file).startsWith(`${values.suite}.`) || path.basename(file).endsWith(`.${values.suite}.test.mjs`));
  }
  const expectedScenarioIds = command === 'live' && files.some(file => path.basename(file) === 'use-cases.live.test.mjs')
    ? loaded.useCasesDocument.useCases.filter(item => item.status !== 'deprecated' && item.testLevels?.includes('live')).map(item => item.id) : [];
  const startedAt = new Date().toISOString();
  const started = Date.now();
  let extra = {};
  let env = { ...process.env, FALCO_QA_WORKER: loaded.spec.worker, FALCO_QA_SUITE: values.suite ?? command };
  delete env.FALCO_QA_TRACE_FILE;
  if (command === 'live') {
    const maxRequests = Number(values['max-requests']);
    const isProductionTarget = String(values.target ?? '').startsWith('production');
    const preliminary = validateLiveGate({ spec: loaded.spec, worker: loaded.spec.worker, target: values.target, suite: values.suite,
      maxRequests, confirmLive: values['confirm-live'] === true, interactive: true, typedWorker: loaded.spec.worker,
      allowProduction: values['allow-production'] === true, typedProduction: isProductionTarget && values['allow-production'] === true ? 'PRODUCTION' : undefined });
    if (!preliminary.allowed) throw new Error(preliminary.errors.join('\n'));
    const liveSources = await Promise.all(files.map(file => fs.readFile(file, 'utf8')));
    if (liveSources.some(source => !/(?:callFalcoChat|callFalcoWorkflow)/.test(source) || /\bfetch\s*\(/.test(source))) {
      throw new Error('Every live test must use callFalcoChat or callFalcoWorkflow from falco-qa/lib/live-client.mjs; direct fetch calls are forbidden.');
    }
    const isSelectedProductionTarget = preliminary.target.environment === 'production';
    const targetEnvironment = isSelectedProductionTarget ? 'PRODUCTION' : preliminary.target.environment;
    const typedWorker = await promptForWorker(loaded.spec.worker, io.stdin, io.stdout, targetEnvironment);
    const typedProduction = isSelectedProductionTarget ? await promptForProduction(io.stdin, io.stdout, maxRequests) : undefined;
    const gate = validateLiveGate({ spec: loaded.spec, worker: loaded.spec.worker, target: values.target, suite: values.suite,
      maxRequests, confirmLive: values['confirm-live'] === true, interactive: Boolean(io.stdin.isTTY && io.stdout.isTTY), typedWorker,
      allowProduction: values['allow-production'] === true, typedProduction });
    if (!gate.allowed) throw new Error(gate.errors.join('\n'));

    // Verify the exact live target before spending any model requests. A healthy
    // Worker without protocol v3 is not eligible for sequential workflow QA.
    try {
      extra.healthPreflight = await verifyLiveTargetHealth({ endpoint:gate.target.endpoint, actionProtocolVersion:loaded.spec.actionProtocolVersion, fetchImpl });
    } catch (error) {
      const message = 'Live target health/protocol preflight failed. No model requests were sent.';
      const filename = await writeReport(loaded.packagePath, {
        worker:loaded.spec.worker,specVersion:loaded.spec.specVersion,actionManifestFingerprint:manifestFingerprint(loaded.manifest.actions),
        suite:command,liveSuite:values.suite,startedAt,durationMs:Date.now()-started,status:'preflight_failed',
        tests:{available:true,reporter:'tap',total:0,passed:0,failed:0,skipped:0,cancelled:0},
        useCaseIds:expectedScenarioIds,chatRequestsUsed:0,requestMetric:'chat_http_requests',healthPreflight:{status:'failed',message},
        liveTarget:gate.target.name,endpointHost:new URL(gate.target.endpoint).host,maxRequests,noAutomaticRetries:true,
        ...(expectedScenarioIds.length ? {liveDiagnostics:collectLiveScenarioRecords(expectedScenarioIds,'',{blockedReason:message})} : {})
      });
      io.log(`Report: falco-qa/${loaded.entry.path ?? loaded.spec.worker}/reports/${filename}`);
      throw error;
    }

    const usageFile = path.join(loaded.packagePath, 'reports', `.live-usage-${randomUUID()}.json`);
    await fs.mkdir(path.dirname(usageFile), { recursive: true });
    const minRequestIntervalMs = DEFAULT_LIVE_REQUEST_INTERVAL_MS;
    try {
      // One real, side-effect-free request proves that the chat/provider path is
      // currently usable. It is counted as request #1 in the same hard budget.
      extra.providerCanary = await runLiveProviderCanary({ endpoint: gate.target.endpoint, actionProtocol: loaded.spec.actionProtocolVersion, fetchImpl, authorized: true });
      await writeJson(usageFile, { requestsUsed: 1 });
      io.log(`Provider canary: PASS · HTTP ${extra.providerCanary.httpStatus} · non-empty reply · no action proposed · request 1/${maxRequests}.`);
    } catch (error) {
      await writeJson(usageFile, { requestsUsed: 1 });
      const canaryFailure = serializeCanaryFailure(error);
      const report = {
        worker: loaded.spec.worker,
        specVersion: loaded.spec.specVersion,
        actionManifestFingerprint: manifestFingerprint(loaded.manifest.actions),
        suite: command,
        liveSuite: values.suite,
        startedAt,
        durationMs: Date.now() - started,
        status: 'preflight_failed',
        tests: { available: true, reporter: 'tap', total: 0, passed: 0, failed: 0, skipped: 0, cancelled: 0 },
        useCaseIds: expectedScenarioIds.length
      ? expectedScenarioIds
      : loaded.useCasesDocument.useCases.filter(item => item.status !== 'deprecated').map(item => item.id),
        chatRequestsUsed: 1,
        requestMetric: 'chat_http_requests',
        healthPreflight: extra.healthPreflight,
        providerCanary: canaryFailure,
        providerAccounting:collectProviderAccounting(1,canaryFailure),
        ...(expectedScenarioIds.length ? {liveDiagnostics:collectLiveScenarioRecords(expectedScenarioIds,'',{blockedReason:'Provider canary failed; scenarios did not run.'})} : {}),
        liveTarget: gate.target.name,
        endpointHost: new URL(gate.target.endpoint).host,
        maxRequests,
        minRequestIntervalMs,
        noAutomaticRetries: true
      };
      const filename = await writeReport(loaded.packagePath, report);
      await fs.rm(usageFile, { force: true });
      io.log(`Provider canary: FAILED · ${canaryFailure.message}`);
      io.log(`Report: falco-qa/${loaded.entry.path ?? loaded.spec.worker}/reports/${filename}`);
      throw new Error('Live QA aborted by provider canary. No use-case scenarios were run; resolve the provider/Worker issue before retrying.');
    }

    // Leave a full rate-limit interval between the canary and the first scenario.
    // The child process then spaces every subsequent chat request by the same
    // interval. 8.5s is deliberately below the default 10 requests/minute limit.
    await sleepImpl(minRequestIntervalMs);
    env = {
      ...env,
      FALCO_QA_LIVE_AUTHORIZED: '1',
      FALCO_QA_ENDPOINT: gate.target.endpoint,
      FALCO_QA_MAX_REQUESTS: String(maxRequests),
      FALCO_QA_TARGET: gate.target.name,
      FALCO_QA_USAGE_FILE: usageFile,
      FALCO_QA_ACTION_PROTOCOL: String(loaded.spec.actionProtocolVersion ?? 2),
      FALCO_QA_MIN_REQUEST_INTERVAL_MS: String(minRequestIntervalMs)
    };
    const secretEnvKeys = ['OPENAI' + '_API_KEY', 'GEMINI' + '_API_KEY', 'ANTHROPIC' + '_API_KEY', 'CLOUDFLARE_API_' + 'TOKEN', 'CLOUDFLARE_API_' + 'KEY', 'CLOUDFLARE_' + 'EMAIL'];
    for (const key of [...secretEnvKeys, ...Object.keys(env).filter(name => /^WRANGLER_.*TOKEN$/i.test(name))]) delete env[key];
    extra = { ...extra, target: gate.target.name, endpointHost: new URL(gate.target.endpoint).host, maxRequests, usageFile, minRequestIntervalMs };
    if (expectedScenarioIds.length) {
      extra.traceFile = path.join(loaded.packagePath,'reports',`.live-trace-${randomUUID()}.jsonl`);
      await fs.writeFile(extra.traceFile,'',{flag:'wx',mode:0o600});
      env.FALCO_QA_TRACE_FILE = extra.traceFile;
    }
  } else {
    delete env.FALCO_QA_LIVE_AUTHORIZED;
    delete env.FALCO_QA_ENDPOINT;
    delete env.FALCO_QA_MAX_REQUESTS;
    delete env.FALCO_QA_USAGE_FILE;
    delete env.FALCO_QA_ACTION_PROTOCOL;
    delete env.FALCO_QA_MIN_REQUEST_INTERVAL_MS;
  }
  let result;
  try { result = await runNodeTests({ files, cwd: workspaceRoot, env, onStdout: io.writeOut, onStderr: io.writeErr, spawnImpl }); }
  catch (error) {
    if (!extra.traceFile) throw error;
    result = {exitCode:1,summary:parseTestSummary(''),stdout:'',stderr:'',runnerFailed:true};
  }
  let requestsUsed = null;
  if (extra.usageFile) {
    try { requestsUsed = (await readJson(extra.usageFile)).requestsUsed ?? 0; } catch { requestsUsed = null; }
    await fs.rm(extra.usageFile, { force: true });
    await fs.rm(extra.usageFile + '.lock', { force: true });
  }
  let liveDiagnostics;
  if (extra.traceFile) {
    let jsonl = '';
    try { jsonl = await fs.readFile(extra.traceFile,'utf8'); } catch { /* Missing records are explicitly diagnosed below. */ }
    liveDiagnostics = collectLiveScenarioRecords(expectedScenarioIds,jsonl);
    if (values.suite === 'use-cases' && result.summary.available) {
      const counts = Object.fromEntries(['passed','failed','skipped'].map(status => [status,liveDiagnostics.actionTraces.filter(record => record.status === status).length]));
      if (result.summary.total !== expectedScenarioIds.length || Object.entries(counts).some(([status,count]) => result.summary[status] !== count)) {
        liveDiagnostics.reportingErrors.push('Terminal scenario outcomes do not reconcile with the Node test summary.');
        liveDiagnostics.complete = false;
      }
    }
    if (result.runnerFailed) {liveDiagnostics.reportingErrors.push('Test runner did not provide a valid summary.');liveDiagnostics.complete=false;}
  } else if (command === 'live') {
    const traces = parseLiveTraceOutput(result.stdout);
    liveDiagnostics = {actionTraces:traces,traceCount:traces.length};
  }
  const report = {
    worker: loaded.spec.worker,
    specVersion: loaded.spec.specVersion,
    actionManifestFingerprint: manifestFingerprint(loaded.manifest.actions),
    suite: command,
    liveSuite: command === 'live' ? values.suite : undefined,
    startedAt,
    durationMs: Date.now() - started,
    status: extra.traceFile && !liveDiagnostics.complete ? 'failed' : classifySuiteStatus(result),
    tests: result.summary,
    useCaseIds: loaded.useCasesDocument.useCases.filter(item => item.status !== 'deprecated').map(item => item.id),
    chatRequestsUsed: requestsUsed,
    ...(command === 'live' ? { requestMetric: 'chat_http_requests', healthPreflight: extra.healthPreflight, providerCanary: extra.providerCanary } : {}),
    ...(command === 'live' ? { liveTarget: extra.target, endpointHost: extra.endpointHost, maxRequests: extra.maxRequests, minRequestIntervalMs: extra.minRequestIntervalMs } : {}),
    ...(command === 'live' ? { liveDiagnostics,providerAccounting:collectProviderAccounting(requestsUsed,extra.providerCanary,liveDiagnostics?.actionTraces) } : {}),
    noAutomaticRetries: true
  };
  const filename = await writeReport(loaded.packagePath, report);
  if (extra.traceFile) await fs.rm(extra.traceFile,{force:true});
  io.log(`\n${report.status.replaceAll('_',' ').toUpperCase()}: ${result.summary.passed}/${result.summary.total} tests passed · ${result.summary.failed} failed · ${result.summary.skipped} skipped`);
  io.log(`Report: falco-qa/${loaded.entry.path ?? loaded.spec.worker}/reports/${filename}`);
  if (report.status === 'failed') throw new Error(`${command} test suite failed (exit ${result.exitCode}; ${result.summary.failed} failed, ${result.summary.cancelled} cancelled).`);
  if (command === 'browser' && report.status === 'skipped') throw new Error('Browser E2E suite was entirely skipped. Install the declared Playwright dependency and a supported browser binary; refusing to report full QA as complete.');
  return report;
}

async function syncPackage({ loaded, worker }) {
  const generated = generateActionUseCases(loaded.manifest.actions);
  const existing = loaded.useCasesDocument.useCases;
  const merged = mergeGeneratedUseCases(existing, generated);
  const previousFixtures = loaded.fixturesDocument.fixtures ?? {};
  const generatedFixtures = generateSimulationFixtures(merged, loaded.manifest.actions);
  const fixtures = { ...generatedFixtures, ...previousFixtures };
  const coverage = generateActionCoverage(loaded.manifest.actions, merged);
  loaded.spec.actionManifestFingerprint = manifestFingerprint(loaded.manifest.actions);
  loaded.spec.actionProtocolVersion = loaded.manifest.actionProtocolVersion ?? loaded.spec.actionProtocolVersion ?? 2;
  loaded.spec.endpoint = loaded.manifest.endpoint ?? loaded.spec.endpoint;
  loaded.spec.actionCount = loaded.manifest.actions.length;
  loaded.spec.generatedAt = new Date().toISOString();
  loaded.useCasesDocument.useCases = merged;
  loaded.coverageDocument.actionCoverage = coverage.actionCoverage;
  loaded.fixturesDocument.fixtures = fixtures;
  await Promise.all([
    writeJson(path.join(loaded.packagePath, 'falco-spec.json'), loaded.spec),
    writeJson(path.join(loaded.packagePath, 'actions-manifest.json'), loaded.manifest),
    writeJson(path.join(loaded.packagePath, 'use-cases.json'), loaded.useCasesDocument),
    writeJson(path.join(loaded.packagePath, 'action-coverage.json'), loaded.coverageDocument),
    writeJson(path.join(loaded.packagePath, 'fixtures', 'simulation-fixtures.json'), loaded.fixturesDocument)
  ]);
  return { worker, useCases: merged.length, actions: loaded.manifest.actions.length };
}

export async function runQaCli(args, { workspaceRoot = process.cwd(), io = {}, spawnImpl = spawn, fetchImpl = fetch, sleepImpl = sleep } = {}) {
  const output = {
    log: io.log ?? (message => console.log(message)),
    writeOut: io.writeOut ?? (chunk => stdout.write(chunk)),
    writeErr: io.writeErr ?? (chunk => stderr.write(chunk)),
    stdin: io.stdin ?? stdin,
    stdout: io.stdout ?? stdout
  };
  const { command, values } = parseQaArgs(args);
  if (!['list', 'validate', 'product', 'sync', 'contract', 'handler', 'simulate', 'browser', 'live'].includes(command)) {
    throw new Error('Usage: falco qa list|validate|product|sync|contract|handler|simulate|browser|live --worker falco-name [options]');
  }
  const roots = await resolveWorkspace(workspaceRoot);
  if (command === 'list') {
    const registry = await loadRegistry(roots.qaRoot);
    for (const entry of registry.workers ?? []) {
      const loaded = await loadWorker({ ...roots, worker: entry.worker });
      output.log(`${entry.worker} · ${loaded.useCasesDocument.useCases.length} QA cases · ${loaded.manifest.actions.length} actions · discovery ${loaded.discoveryCatalog?.status ?? 'missing'} · product ${loaded.productSpec?.status ?? 'missing'}`);
      for (const item of loaded.useCasesDocument.useCases) output.log(`  ${item.status.toUpperCase().padEnd(10)} ${item.id} — ${item.name}`);
    }
    if (!(registry.workers ?? []).length) output.log('No Falco QA packages are registered yet.');
    return { command, count: registry.workers?.length ?? 0 };
  }
  const loaded = await loadWorker({ ...roots, worker: values.worker });
  if (command === 'validate') {
    const testInventory = await collectTestInventory(loaded.packagePath);
    const report = await validateQaPackage({ spec: loaded.spec, manifest: loaded.manifest, useCasesDocument: loaded.useCasesDocument, coverageDocument: loaded.coverageDocument, fixturesDocument: loaded.fixturesDocument, discoveryCatalog: loaded.discoveryCatalog, capabilityGapsDocument: loaded.capabilityGapsDocument, productSpec: loaded.productSpec, testInventory });
    printValidation(report, output.log);
    if (!report.valid) throw new Error('QA package validation failed.');
    return report;
  }
  if (command === 'product') {
    const product = loaded.productSpec;
    if (!product) throw new Error(`No product-spec.json exists for ${values.worker}. Complete discovery and create the product scope proposal first.`);
    output.log(`${product.worker} · Product specification ${product.specVersion} · ${product.status}`);
    output.log(`Scope recommendations: ${product.scopeRecommendations?.length ?? 0} · Top journeys: ${product.topJourneys?.length ?? 0} · Initiatives: ${product.initiatives?.length ?? 0}`);
    output.log(`Human approval: ${product.approval?.status ?? 'missing'}`);
    for (const initiative of product.initiatives ?? []) output.log(`  ${initiative.priority} ${initiative.id} · ${initiative.title} · ${initiative.disposition} · ${initiative.decisionStatus}`);
    output.log('Recommendations are not approvals. Review product-spec.json and explicitly record product-owner decisions before implementation.');
    return { command, worker: product.worker, status: product.status, initiatives: product.initiatives?.length ?? 0 };
  }
  if (command === 'sync') {
    const result = await syncPackage({ loaded, worker: values.worker });
    output.log(`Synchronized ${result.worker}: ${result.actions} actions · ${result.useCases} use cases. Approved use cases were preserved.`);
    return result;
  }
  return runSuite({ command, loaded, workspaceRoot: roots.workspaceRoot, values, io: output, spawnImpl, fetchImpl, sleepImpl });
}
