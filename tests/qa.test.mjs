import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkerQaArtifacts, generateActionCoverage, generateActionUseCases, manifestFingerprint, mergeGeneratedUseCases } from '../falco-qa/lib/manifest.mjs';
import { validateQaPackage } from '../falco-qa/lib/validate.mjs';
import { simulateWorkflow } from '../falco-qa/lib/simulation.mjs';
import { validateLiveGate, parseQaArgs, parseTestSummary, classifySuiteStatus, loadRegistry, runQaCli, verifyLiveTargetHealth } from '../falco-qa/lib/cli.mjs';
import { assertLiveAuthorized, callFalcoChat, callFalcoWorkflow, liveBudgetUsage, resetLiveBudgetForTests } from '../falco-qa/lib/live-client.mjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const actions = [
  { id: 'demo.inspect', description: 'Inspect a demo record.', parameters: { recordId: { type: 'string', minLength: 3, maxLength: 32 } }, requiresConfirmation: false, resultFields: ['recordId', 'status'] },
  { id: 'demo.update', description: 'Update a demo record after confirmation.', parameters: { recordId: { type: 'string', minLength: 3, maxLength: 32 }, status: { type: 'string', enum: ['open', 'closed'] } }, requiresConfirmation: true, resultFields: ['recordId', 'status'] }
];
const worker = 'falco-qa-fixture';
const endpoint = 'https://falco-qa-fixture.example.workers.dev/chat';
const parseArtifacts = map => Object.fromEntries([...map].filter(([name]) => name !== 'reports/.gitkeep').map(([name, value]) => [name, JSON.parse(value)]));


test('QA runner parses TAP and Node spec summaries and rejects missing test counts', () => {
  const tap = parseTestSummary('1..3\n# tests 3\n# suites 0\n# pass 2\n# fail 0\n# cancelled 0\n# skipped 1\n');
  assert.deepEqual(tap, { available:true, reporter:'tap', total:3, passed:2, failed:0, skipped:1, cancelled:0 });
  const spec = parseTestSummary('ℹ tests 4\nℹ pass 4\nℹ fail 0\nℹ cancelled 0\nℹ skipped 0\n');
  assert.deepEqual(spec, { available:true, reporter:'spec', total:4, passed:4, failed:0, skipped:0, cancelled:0 });
  assert.equal(parseTestSummary('no summary here').available, false);
  assert.equal(classifySuiteStatus({ exitCode:0, summary:{total:6,passed:0,failed:0,skipped:6,cancelled:0} }), 'skipped');
  assert.equal(classifySuiteStatus({ exitCode:0, summary:{total:6,passed:4,failed:0,skipped:2,cancelled:0} }), 'passed_with_skips');
  assert.equal(classifySuiteStatus({ exitCode:0, summary:{total:6,passed:6,failed:0,skipped:0,cancelled:0} }), 'passed');
  assert.equal(classifySuiteStatus({ exitCode:1, summary:{total:6,passed:5,failed:1,skipped:0,cancelled:0} }), 'failed');
});

test('manifest fingerprints are stable across object key ordering and change when actions change', () => {
  assert.equal(manifestFingerprint([{ id: 'a', params: { x: 1, y: 2 } }]), manifestFingerprint([{ params: { y: 2, x: 1 }, id: 'a' }]));
  assert.notEqual(manifestFingerprint(actions), manifestFingerprint(actions.slice(0, 1)));
});

test('action-derived use cases are drafts and coverage distinguishes draft from approved', () => {
  const cases = generateActionUseCases(actions);
  assert.equal(cases.length, 2);
  assert.ok(cases.every(item => item.status === 'draft'));
  assert.ok(cases.every(item => item.testCoverage.contract[0] === 'tests/contract/manifest.test.mjs::every registered action is covered or explicitly excluded'));
  assert.ok(cases.every(item => item.testCoverage.simulation[0].includes('tests/simulation/workflows.test.mjs::')));
  const coverage = generateActionCoverage(actions, cases);
  assert.ok(coverage.actionCoverage.every(item => item.status === 'draft'));
  const approved = cases.map(item => ({ ...item, status: 'approved', openQuestions: [], testCoverage: { contract: ['contract'], simulation: ['simulation'] } }));
  assert.ok(generateActionCoverage(actions, approved).actionCoverage.every(item => item.status === 'covered'));
});

test('generated QA package validates and manifest drift is detected', async () => {
  const artifacts = parseArtifacts(createWorkerQaArtifacts({ worker, endpoint, actions }));
  const report = await validateQaPackage({ spec: artifacts['falco-spec.json'], manifest: artifacts['actions-manifest.json'],
    useCasesDocument: artifacts['use-cases.json'], coverageDocument: artifacts['action-coverage.json'], fixturesDocument: artifacts['fixtures/simulation-fixtures.json'] });
  assert.equal(report.valid, true, report.errors.join('\n'));
  const changed = structuredClone(artifacts['actions-manifest.json']);
  changed.actions[0].description = 'Changed action contract.';
  const drift = await validateQaPackage({ spec: artifacts['falco-spec.json'], manifest: changed,
    useCasesDocument: artifacts['use-cases.json'], coverageDocument: artifacts['action-coverage.json'], fixturesDocument: artifacts['fixtures/simulation-fixtures.json'] });
  assert.equal(drift.valid, false);
  assert.ok(drift.errors.some(item => item.includes('fingerprint mismatch')));
});

test('discovery package validates evidence, classifications, action mapping and human review gate', async () => {
  const artifacts = parseArtifacts(createWorkerQaArtifacts({ worker, endpoint, actions }));
  const discoveryCatalog = {
    schemaVersion: 1, worker, status: 'ready_for_review', discoveryMethod: 'dedicated_agent',
    scope: { productSummary: 'A demo support assistant.', intendedUsers: ['Support agents'], inScopeGoals: ['Inspect and update support records.'], outOfScopeBoundaries: ['No arbitrary external HTTP requests.'] },
    sourcesReviewed: [{ type: 'action_manifest', source: 'ACTIONS_MANIFEST.json', reviewed: true, notes: 'Confirmed declared action contracts.' }],
    useCases: [{
      id: 'DISC-UC-001', name: 'Review a support record', goal: 'Retrieve a support record and report its current status.',
      classification: 'supported', reviewStatus: 'draft', rationale: 'The manifest and registered host handler expose the read-only lookup capability.',
      evidence: [{ source: 'ACTIONS_MANIFEST.json', supports: 'demo.inspect returns recordId and status.' }],
      requiredCapabilities: ['Read a support record.'],
      workflow: { steps: [{ id: 'lookup', userIntent: 'Find the requested record.', requiredCapability: 'Read a support record by ID.', existingActionIds: ['demo.inspect'], notes: 'Uses the host trusted API client.' }], branches: [] },
      acceptanceCriteria: ['The record ID and current status are returned.'], confidence: 'high', openQuestions: [], safetyConsiderations: ['Read-only operation.']
    }],
    review: { decision: 'pending', reviewer: '', reviewedAt: null, notes: [] }, limitations: []
  };
  const capabilityGapsDocument = { schemaVersion: 1, worker, gaps: [] };
  const input = { spec: artifacts['falco-spec.json'], manifest: artifacts['actions-manifest.json'], useCasesDocument: artifacts['use-cases.json'],
    coverageDocument: artifacts['action-coverage.json'], fixturesDocument: artifacts['fixtures/simulation-fixtures.json'], discoveryCatalog, capabilityGapsDocument };
  const valid = await validateQaPackage(input);
  assert.equal(valid.valid, true, valid.errors.join('\n'));
  assert.equal(valid.counts.discoveryUseCases, 1);
  assert.ok(valid.warnings.some(item => item.includes('human review')));

  const badClassification = structuredClone(discoveryCatalog);
  badClassification.useCases[0].classification = 'maybe';
  const bad = await validateQaPackage({ ...input, discoveryCatalog: badClassification });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.some(item => item.includes('classification must be supported')));

  const inventedAction = structuredClone(discoveryCatalog);
  inventedAction.useCases[0].workflow.steps[0].existingActionIds = ['demo.magic'];
  const invented = await validateQaPackage({ ...input, discoveryCatalog: inventedAction });
  assert.equal(invented.valid, false);
  assert.ok(invented.errors.some(item => item.includes('unknown existing action')));

  const selfApproved = structuredClone(discoveryCatalog);
  selfApproved.status = 'approved';
  selfApproved.review.decision = 'approved';
  selfApproved.review.reviewer = 'Discovery Agent';
  selfApproved.review.reviewedAt = new Date().toISOString();
  const self = await validateQaPackage({ ...input, discoveryCatalog: selfApproved });
  assert.equal(self.valid, false);
  assert.ok(self.errors.some(item => item.includes('cannot contain draft candidates')));
});

test('capability gap records must reference existing discovery candidates', async () => {
  const artifacts = parseArtifacts(createWorkerQaArtifacts({ worker, endpoint, actions }));
  const discoveryCatalog = { schemaVersion:1, worker, status:'in_progress', discoveryMethod:'same_agent_discovery_stage',
    scope:{productSummary:'Demo',intendedUsers:[],inScopeGoals:[],outOfScopeBoundaries:[]}, sourcesReviewed:[], useCases:[],
    review:{decision:'pending',reviewer:'',reviewedAt:null,notes:[]} };
  const capabilityGapsDocument = { schemaVersion:1, worker, gaps:[{ id:'GAP-001', title:'Missing capability', description:'A discovered goal needs an unavailable capability.', relatedUseCaseIds:['DISC-UC-404'], category:'missing_action', impact:'high', proposedResolution:'Add a reviewed action and handler.', evidence:['product requirement'], status:'open' }] };
  const report = await validateQaPackage({ spec:artifacts['falco-spec.json'], manifest:artifacts['actions-manifest.json'], useCasesDocument:artifacts['use-cases.json'],
    coverageDocument:artifacts['action-coverage.json'], fixturesDocument:artifacts['fixtures/simulation-fixtures.json'], discoveryCatalog, capabilityGapsDocument });
  assert.equal(report.valid, false);
  assert.ok(report.errors.some(item => item.includes('relatedUseCaseIds must reference existing discovery candidates')));
});

test('approved use cases require executable test coverage for every declared level', async () => {
  const artifacts = parseArtifacts(createWorkerQaArtifacts({ worker, endpoint, actions }));
  artifacts['use-cases.json'].useCases[0].status = 'approved';
  artifacts['use-cases.json'].useCases[0].openQuestions = [];
  artifacts['use-cases.json'].useCases[0].testCoverage = { contract: ['contract'] };
  const report = await validateQaPackage({ spec: artifacts['falco-spec.json'], manifest: artifacts['actions-manifest.json'],
    useCasesDocument: artifacts['use-cases.json'], coverageDocument: artifacts['action-coverage.json'], fixturesDocument: artifacts['fixtures/simulation-fixtures.json'] });
  assert.equal(report.valid, false);
  assert.ok(report.errors.some(item => item.includes('missing testCoverage for simulation')));
});


test('QA regeneration preserves approved use cases and hand-authored cases', () => {
  const generated = generateActionUseCases(actions);
  const approved = { ...generated[0], status: 'approved', openQuestions: [], customAcceptanceNote: 'Reviewed by the product owner.' };
  const manual = { id: 'UC-MANUAL-RECOVERY', name: 'Manual recovery path', status: 'draft', goal: 'Recover a manually interrupted workflow.', workflow: { steps: [] }, testLevels: ['contract'] };
  const merged = mergeGeneratedUseCases([approved, manual], generated);
  assert.equal(merged.find(item => item.id === approved.id).status, 'approved');
  assert.equal(merged.find(item => item.id === approved.id).customAcceptanceNote, approved.customAcceptanceNote);
  assert.ok(merged.some(item => item.id === manual.id));
});

test('approved use-case coverage must reference existing test files at CLI validation time', async () => {
  const artifacts = parseArtifacts(createWorkerQaArtifacts({ worker, endpoint, actions }));
  const useCase = artifacts['use-cases.json'].useCases[0];
  useCase.status = 'approved';
  useCase.openQuestions = [];
  useCase.workflow.steps[0].expectedResult = 'The requested Studio workspace becomes active and the returned view matches the requested value.';
  useCase.testCoverage = { contract: [`tests/contract/manifest.test.mjs::approved-use-case contract: ${useCase.id}`], simulation: [`tests/simulation/workflows.test.mjs::${useCase.id}: deterministic workflow simulation`] };
  artifacts['action-coverage.json'] = { ...artifacts['action-coverage.json'], ...generateActionCoverage(actions, artifacts['use-cases.json'].useCases) };
  const fixture = artifacts['fixtures/simulation-fixtures.json'].fixtures[useCase.id];
  fixture.expectedResults = fixture.results.map(result => ({ status: result.status, data: result.data }));
  const input = { spec: artifacts['falco-spec.json'], manifest: artifacts['actions-manifest.json'], useCasesDocument: artifacts['use-cases.json'],
    coverageDocument: artifacts['action-coverage.json'], fixturesDocument: artifacts['fixtures/simulation-fixtures.json'] };
  const valid = await validateQaPackage({ ...input, testInventory: { contract: ['tests/contract/manifest.test.mjs'], simulation: ['tests/simulation/workflows.test.mjs'] } });
  assert.equal(valid.valid, true, valid.errors.join('\n'));
  const missing = await validateQaPackage({ ...input, testInventory: { contract: ['tests/contract/manifest.test.mjs'], simulation: [] } });
  assert.equal(missing.valid, false);
  assert.ok(missing.errors.some(item => item.includes('testCoverage file for simulation does not exist')));
});

test('deterministic simulator validates a multi-step action workflow without model calls', async () => {
  const useCase = { id: 'UC-DEMO-FLOW', workflow: { steps: [
    { id: 'inspect', actionId: 'demo.inspect', params: { recordId: 'REC-100' } },
    { id: 'update', actionId: 'demo.update', params: { recordId: 'REC-100', status: 'closed' } }
  ] } };
  const fixture = { proposals: [
    { id: 'demo.inspect', params: { recordId: 'REC-100' } },
    { id: 'demo.update', params: { recordId: 'REC-100', status: 'closed' } }
  ], confirmations: { inspect: false, update: true }, results: [{ status: 'success' }, { status: 'success' }],
  expectedActionSequence: ['demo.inspect', 'demo.update'], expectedFinalStatus: 'success' };
  const result = await simulateWorkflow({ useCase, actions, fixture });
  assert.equal(result.stepCount, 2);
  assert.equal(result.modelCalls, 0);
  assert.deepEqual(result.steps.map(step => step.actionId), fixture.expectedActionSequence);
});

test('deterministic simulator enforces explicit expected result assertions', async () => {
  const useCase = { id:'UC-DEMO-ASSERT', workflow:{ steps:[{ id:'inspect', actionId:'demo.inspect', params:{ recordId:'REC-100' }, expectedResult:'Record REC-100 is returned with its current status.' }] } };
  const fixture = { proposals:[{ id:'demo.inspect', params:{ recordId:'REC-100' } }], results:[{ status:'success', data:{ recordId:'REC-100', status:'open' } }],
    expectedResults:[{ status:'success', data:{ recordId:'REC-100', status:'open' } }], expectedActionSequence:['demo.inspect'], expectedFinalStatus:'success' };
  const result = await simulateWorkflow({ useCase, actions, fixture });
  assert.equal(result.status,'success');
  await assert.rejects(simulateWorkflow({ useCase, actions, fixture:{ ...fixture, expectedResults:[{ status:'success', data:{ status:'closed' } }] } }), /expected status\/data assertions/);
});

test('deterministic simulator stops after error or unknown and rejects a continuation after failure', async () => {
  const useCase = { id: 'UC-DEMO-FAIL', workflow: { steps: [
    { id: 'inspect', actionId: 'demo.inspect', params: { recordId: 'REC-100' } },
    { id: 'update', actionId: 'demo.update', params: { recordId: 'REC-100', status: 'closed' } }
  ] } };
  const fixture = { proposals: [
    { id: 'demo.inspect', params: { recordId: 'REC-100' } },
    { id: 'demo.update', params: { recordId: 'REC-100', status: 'closed' } }
  ], confirmations: { update: true }, results: [{ status: 'unknown' }, { status: 'success' }],
  expectedActionSequence: ['demo.inspect', 'demo.update'], expectedFinalStatus: 'unknown' };
  await assert.rejects(simulateWorkflow({ useCase, actions, fixture }), /continued after unknown/);
});


test('QA registry auto-discovers multiple per-Falco packages without overwriting a shared registry', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'falco-qa-registry-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  for (const workerName of ['falco-alpha', 'falco-beta']) {
    const folder = path.join(root, workerName);
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path.join(folder, 'falco-spec.json'), JSON.stringify({ worker: workerName }));
  }
  const discovered = await loadRegistry(root);
  assert.deepEqual(discovered.workers.map(item => item.worker).sort(), ['falco-alpha', 'falco-beta']);
  await fs.writeFile(path.join(root, 'registry.json'), JSON.stringify({ schemaVersion: 1, workers: [{ worker: 'falco-alpha', path: 'falco-alpha', manifestPath: 'ACTIONS_MANIFEST.json' }] }));
  const merged = await loadRegistry(root);
  assert.equal(merged.workers.length, 2);
  assert.equal(merged.workers.find(item => item.worker === 'falco-alpha').manifestPath, 'ACTIONS_MANIFEST.json');
});

test('live QA gate requires exact Worker confirmation, staging target, suite and explicit request budget', () => {
  const spec = { worker, liveTargets: [{ name: 'staging', environment: 'staging', endpoint }] };
  const denied = validateLiveGate({ spec, worker, target: 'staging', suite: 'smoke', maxRequests: 5, confirmLive: false, interactive: true, typedWorker: worker });
  assert.equal(denied.allowed, false);
  const wrongName = validateLiveGate({ spec, worker, target: 'staging', suite: 'smoke', maxRequests: 5, confirmLive: true, interactive: true, typedWorker: 'falco-other' });
  assert.equal(wrongName.allowed, false);
  const noTarget = validateLiveGate({ spec: { ...spec, liveTargets: [] }, worker, target: 'production', suite: 'smoke', maxRequests: 5, confirmLive: true, interactive: true, typedWorker: worker });
  assert.equal(noTarget.allowed, false);
  const allowed = validateLiveGate({ spec, worker, target: 'staging', suite: 'smoke', maxRequests: 5, confirmLive: true, interactive: true, typedWorker: worker });
  assert.equal(allowed.allowed, true);
  assert.equal(allowed.target.endpoint, endpoint);
});


test('live target health preflight requires a healthy Falco Worker and the expected action protocol before model calls', async () => {
  let requestedUrl = '';
  const fetchImpl = async url => { requestedUrl = url; return Response.json({ status:'ok', service:'falco', runtimeVersion:'1.12.0', actionProtocolVersion:3 }); };
  const result = await verifyLiveTargetHealth({ endpoint:'https://falco-studio-copilot.gtl-ai.workers.dev/chat', actionProtocolVersion:3, fetchImpl });
  assert.equal(requestedUrl,'https://falco-studio-copilot.gtl-ai.workers.dev/health');
  assert.deepEqual(result,{ status:'passed', httpStatus:200, runtimeVersion:'1.12.0', actionProtocolVersion:3 });
  await assert.rejects(verifyLiveTargetHealth({ endpoint:'https://falco-studio-copilot.gtl-ai.workers.dev/chat', actionProtocolVersion:3,
    fetchImpl:async()=>Response.json({status:'ok',service:'falco',actionProtocolVersion:2}) }),/protocol mismatch/);
  await assert.rejects(verifyLiveTargetHealth({ endpoint:'https://falco-studio-copilot.gtl-ai.workers.dev/chat', actionProtocolVersion:3,
    fetchImpl:async()=>Response.json({status:'error',service:'falco'},{status:503}) }),/health preflight failed/);
});

test('production live QA requires double opt-in, canonical endpoint, protocol v3 and the bounded 18-case suite', () => {
  const productionSpec = {
    worker, endpoint, actionProtocolVersion: 3,
    policy: { allowProductionLiveEvaluations: true },
    liveTargets: [{ name: 'production', environment: 'production', endpoint }]
  };
  const base = { spec: productionSpec, worker, target: 'production', suite: 'use-cases', maxRequests: 60,
    confirmLive: true, interactive: true, typedWorker: worker };
  assert.equal(validateLiveGate(base).allowed, false, 'production must not run without --allow-production and typed phrase');
  assert.equal(validateLiveGate({ ...base, allowProduction: true }).allowed, false, 'typed phrase is mandatory');
  const allowed = validateLiveGate({ ...base, allowProduction: true, typedProduction: 'PRODUCTION' });
  assert.equal(allowed.allowed, true, allowed.errors?.join('\n'));
  assert.equal(allowed.target.endpoint, endpoint);
  assert.equal(validateLiveGate({ ...base, allowProduction: true, typedProduction: 'production' }).allowed, false);
  assert.equal(validateLiveGate({ ...base, allowProduction: true, typedProduction: 'PRODUCTION', maxRequests: 61 }).allowed, false);
  assert.equal(validateLiveGate({ ...base, allowProduction: true, typedProduction: 'PRODUCTION', suite: 'full' }).allowed, false);
  assert.equal(validateLiveGate({ ...base, allowProduction: true, typedProduction: 'PRODUCTION', spec: { ...productionSpec, actionProtocolVersion: 2 } }).allowed, false);
  assert.equal(validateLiveGate({ ...base, allowProduction: true, typedProduction: 'PRODUCTION', spec: { ...productionSpec, endpoint: 'https://other.example/chat' } }).allowed, false);
});

test('QA CLI parses only explicit commands and bounded options', () => {
  assert.deepEqual(parseQaArgs(['live', '--worker', worker, '--target', 'staging', '--suite', 'smoke', '--max-requests', '5', '--confirm-live']), {
    command: 'live', values: { worker, target: 'staging', suite: 'smoke', 'max-requests': '5', 'confirm-live': true }
  });
  assert.deepEqual(parseQaArgs(['live', '--worker', worker, '--target', 'production', '--suite', 'use-cases', '--max-requests', '60', '--confirm-live', '--allow-production']), {
    command: 'live', values: { worker, target: 'production', suite: 'use-cases', 'max-requests': '60', 'confirm-live': true, 'allow-production': true }
  });
  assert.throws(() => parseQaArgs(['live', '--worker', worker, '--unsafe']), /Unknown QA option/);
});


test('live workflow evaluation simulates sequential action results without executing handlers', async t => {
  const saved = { ...process.env };
  const usageFile = path.join(os.tmpdir(), `falco-qa-workflow-budget-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
  Object.assign(process.env, { FALCO_QA_LIVE_AUTHORIZED:'1', FALCO_QA_MAX_REQUESTS:'3', FALCO_QA_ENDPOINT:'https://staging.example.workers.dev/chat', FALCO_QA_WORKER:'falco-test', FALCO_QA_ACTION_PROTOCOL:'3', FALCO_QA_USAGE_FILE:usageFile });
  t.after(async () => { for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key]; Object.assign(process.env,saved); await fs.rm(usageFile,{force:true}); await fs.rm(usageFile + '.lock',{force:true}); resetLiveBudgetForTests(); });
  resetLiveBudgetForTests();
  const actions = [
    { id:'demo.navigate', description:'Open Create.', parameters:{ view:{type:'string',enum:['create']} }, requiresConfirmation:false, resultFields:['view'] },
    { id:'demo.configure', description:'Configure the local Create form.', parameters:{ workerName:{type:'string',maxLength:63}, provider:{type:'string',enum:['gemini','openai']} }, requiresConfirmation:true, resultFields:['workerName','provider'] }
  ];
  const ids = ['11111111-1111-4111-a111-111111111111','22222222-2222-4222-a222-222222222222'];
  const responses = [
    { reply:'Opening Create.', action:{id:'demo.navigate',params:{view:'create'}}, actionRequestId:ids[0], actionDefinition:actions[0] },
    { reply:'Create is open; configure the form.', action:{id:'demo.configure',params:{workerName:'falco-test-final-2',provider:'gemini'}}, actionRequestId:ids[1], actionDefinition:actions[1] },
    { reply:'The Create form is configured. No project was generated or deployed.' }
  ];
  const bodies = [];
  const workflow = await callFalcoWorkflow({ message:'Active Studio view: connections. Create falco-test-final-2 using Gemini.', actions,
    confirm:async ({action}) => action.id === 'demo.configure',
    simulateResult:async ({action}) => action.id === 'demo.navigate'
      ? {status:'success',data:{view:'create'},message:'Create opened.'}
      : {status:'success',data:{workerName:'falco-test-final-2',provider:'gemini'},message:'Create form configured.'},
    fetchImpl:async (_url,init) => { bodies.push(JSON.parse(init.body)); return Response.json(responses.shift()); }
  });
  assert.deepEqual(workflow.steps.map(item => item.action.id),['demo.navigate','demo.configure']);
  assert.equal(workflow.chatRequestsUsed,3);
  assert.equal(bodies.length,3);
  assert.ok(bodies.every(body => body.actionProtocol === 3));
  assert.equal(bodies[1].actionResult.status,'success');
  assert.equal(bodies[2].actionResult.status,'success');
  assert.equal(JSON.parse(await fs.readFile(usageFile,'utf8')).requestsUsed,3);
});

test('live client fails closed by default and enforces one shared request budget without retries', async t => {
  const saved = { ...process.env };
  t.after(() => { for (const key of Object.keys(process.env)) if (!Object.hasOwn(saved, key)) delete process.env[key]; Object.assign(process.env, saved); resetLiveBudgetForTests(); });
  delete process.env.FALCO_QA_LIVE_AUTHORIZED;
  await assert.rejects(Promise.resolve().then(() => assertLiveAuthorized()), /locked/);
  process.env.FALCO_QA_LIVE_AUTHORIZED = '1';
  process.env.FALCO_QA_MAX_REQUESTS = '1';
  process.env.FALCO_QA_ENDPOINT = endpoint;
  process.env.FALCO_QA_WORKER = worker;
  const usageFile = path.join(os.tmpdir(), `falco-qa-budget-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
  process.env.FALCO_QA_USAGE_FILE = usageFile;
  t.after(() => fs.rm(usageFile, { force: true }));
  resetLiveBudgetForTests();
  let calls = 0;
  const result = await callFalcoChat({ message: 'Hello', fetchImpl: async (url, init) => {
    calls++;
    assert.equal(url, endpoint);
    assert.equal(JSON.parse(init.body).actionProtocol, 2);
    return Response.json({ reply: 'Hello from staging.' });
  } });
  assert.equal(result.reply, 'Hello from staging.');
  assert.equal(liveBudgetUsage(), 1);
  resetLiveBudgetForTests(); // Simulate a second Node test process; the shared ledger must still enforce the budget.
  await assert.rejects(callFalcoChat({ message: 'Second call', fetchImpl: async () => { calls++; return Response.json({ reply: 'Should not run.' }); } }), /budget exhausted/);
  assert.equal(calls, 1);
});


test('all 18 Copilot use cases have real-model live evaluations with simulated-only action results', async () => {
  const packageRoot = new URL('../falco-qa/falco-studio-copilot-v2/', import.meta.url);
  const load = async name => JSON.parse(await fs.readFile(new URL(name, packageRoot), 'utf8'));
  const [spec, manifest, useCasesDocument, coverageDocument, fixturesDocument, discoveryCatalog, capabilityGapsDocument, productSpec] = await Promise.all([
    load('falco-spec.json'), load('actions-manifest.json'), load('use-cases.json'), load('action-coverage.json'),
    load('fixtures/simulation-fixtures.json'), load('discovery/discovery-catalog.json'), load('discovery/capability-gaps.json'), load('product-spec.json')
  ]);
  const liveTestPath = new URL('tests/live/use-cases.live.test.mjs', packageRoot);
  await fs.access(liveTestPath);
  assert.equal(useCasesDocument.useCases.length, 18);
  for (const useCase of useCasesDocument.useCases) {
    assert.ok(useCase.testLevels.includes('live'), `${useCase.id} must declare live evaluation coverage.`);
    assert.equal(useCase.liveEvaluation?.executionMode, 'real_model_with_simulated_action_results', `${useCase.id} must use the real model and simulated results.`);
    assert.equal(useCase.liveEvaluation?.sideEffectsAllowed, false, `${useCase.id} must not permit live side effects.`);
    assert.ok(useCase.liveEvaluation?.context?.trim(), `${useCase.id} needs explicit initial Studio context.`);
    assert.ok(useCase.liveEvaluation?.prompt?.trim(), `${useCase.id} needs a natural-language user prompt.`);
    assert.ok(useCase.testCoverage?.live?.some(item => item.includes(`tests/live/use-cases.live.test.mjs::live use-case evaluation: ${useCase.id}`)), `${useCase.id} must point to its live test.`);
    assert.equal(fixturesDocument.fixtures[useCase.id]?.results?.length, useCase.workflow.steps.length, `${useCase.id} needs one simulated result per workflow step.`);
  }
  const report = await validateQaPackage({ spec, manifest, useCasesDocument, coverageDocument, fixturesDocument, discoveryCatalog, capabilityGapsDocument, productSpec });
  assert.equal(report.valid, true, report.errors.join('\n'));
  assert.ok(spec.liveTargets.some(item => item.name === 'production' && item.environment === 'production' && item.endpoint === spec.endpoint));
  assert.equal(spec.policy.allowProductionLiveEvaluations, true);
  assert.ok(!report.warnings.some(item => item.includes('no permitted live target is configured')));
});

test('Copilot product specification classifies every discovery record and rejects stale source fingerprints', async () => {
  const root = new URL('../falco-qa/falco-studio-copilot-v2/', import.meta.url);
  const load = async name => JSON.parse(await fs.readFile(new URL(name, root), 'utf8'));
  const [spec, manifest, useCasesDocument, coverageDocument, fixturesDocument, discoveryCatalog, capabilityGapsDocument, productSpec] = await Promise.all([
    load('falco-spec.json'), load('actions-manifest.json'), load('use-cases.json'), load('action-coverage.json'),
    load('fixtures/simulation-fixtures.json'), load('discovery/discovery-catalog.json'), load('discovery/capability-gaps.json'), load('product-spec.json')
  ]);
  const input = { spec, manifest, useCasesDocument, coverageDocument, fixturesDocument, discoveryCatalog, capabilityGapsDocument, productSpec };
  const report = await validateQaPackage(input);
  assert.equal(report.valid, true, report.errors.join('\n'));
  assert.equal(report.counts.discoveryUseCases, 56);
  assert.equal(report.counts.userJourneys, 47);
  assert.equal(report.counts.supportingCapabilities, 3);
  assert.equal(report.counts.crossCuttingRequirements, 3);
  assert.equal(report.counts.negativeScenarios, 3);
  assert.equal(report.counts.productInitiatives, 12);
  assert.equal(productSpec.status, 'draft_for_product_review');
  assert.equal(productSpec.approval.status, 'pending');
  assert.ok(productSpec.scopeRecommendations.every(item => item.decisionStatus === 'recommended'));

  const stale = structuredClone(productSpec);
  stale.sourceDiscoveryFingerprint = '0'.repeat(64);
  const invalid = await validateQaPackage({ ...input, productSpec: stale });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.some(item => item.includes('sourceDiscoveryFingerprint')));

  const incomplete = structuredClone(productSpec);
  incomplete.scopeRecommendations.pop();
  const incompleteReport = await validateQaPackage({ ...input, productSpec: incomplete });
  assert.equal(incompleteReport.valid, false);
  assert.ok(incompleteReport.errors.some(item => item.includes('must map every discovery record exactly once')));
});

test('pre-recreation Copilot QA package is archived and the active registry maps the real Worker name to revision v2', async () => {
  const archiveRoot = new URL('../falco-qa/archive/falco-studio-copilot-pre-recreation/', import.meta.url);
  const load = async name => JSON.parse(await fs.readFile(new URL(name, archiveRoot), 'utf8'));
  const [oldSpec, oldManifest] = await Promise.all([load('falco-spec.json'),load('actions-manifest.json')]);
  assert.equal(oldSpec.worker,'falco-studio-copilot');
  assert.equal(oldManifest.worker,'falco-studio-copilot');
  assert.equal(oldManifest.endpoint,'https://falco-studio-copilot.gtl-ai.workers.dev/chat');
  const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const registry = await loadRegistry(path.join(workspaceRoot, 'falco-qa'));
  const active = registry.workers.find(item => item.worker === 'falco-studio-copilot');
  assert.equal(active?.path, 'falco-studio-copilot-v2');
  assert.equal(active?.manifestPath, 'copilot/ACTIONS_MANIFEST.json');
  assert.equal(registry.workers.some(item => item.worker === 'falco-studio-copilot-v2'), false);
});

test('product QA command is a separate explicit read-only command', () => {
  assert.deepEqual(parseQaArgs(['product', '--worker', 'falco-studio-copilot']), { command: 'product', values: { worker: 'falco-studio-copilot' } });
});

test('product command loads and prints the draft product scope without executing tests or live calls', async () => {
  const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const lines = [];
  const result = await runQaCli(['product', '--worker', 'falco-studio-copilot'], { workspaceRoot, io: { log: line => lines.push(line) } });
  assert.equal(result.command, 'product');
  assert.equal(result.status, 'draft_for_product_review');
  assert.equal(result.initiatives, 12);
  assert.ok(lines.some(line => line.includes('Scope recommendations: 56')));
  assert.ok(lines.some(line => line.includes('Human approval: pending')));
});
