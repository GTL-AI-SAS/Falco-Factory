import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWorkerQaArtifacts, generateActionCoverage, generateSimulationFixtures, mergeGeneratedUseCases } from '../falco-qa/lib/manifest.mjs';
import { falcoActions } from '../copilot/actions.manifest.js';
import { normalizeActions } from '../frontend-kit-template/actions/action-contract.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = JSON.parse(await fs.readFile(path.join(ROOT, 'copilot/ACTIONS_MANIFEST.json'), 'utf8'));
const worker = source.worker;
const actions = normalizeActions(falcoActions);
if (JSON.stringify(normalizeActions(source.actions)) !== JSON.stringify(actions)) throw new Error('copilot/ACTIONS_MANIFEST.json is stale. Run npm run falco:sync-actions before generating QA.');
const accountId = 'a'.repeat(32);
const workerName = 'falco-example';
const folder = 'falco-example';
const action = id => actions.find(item => item.id === id);
const composite = [
  {
    id: 'UC-REMOTE-WORKER-LOAD-FLOW',
    name: 'Discover, inspect and load a remote Worker',
    status: 'draft',
    goal: 'Find a named remote Falco Worker, inspect its health and link it to the local Factory workspace without changing Cloudflare.',
    summary: 'Composite workflow inferred from the available connection, discovery, inspection and local-load actions. Confirm the actual user intent and account-selection policy before approval.',
    sourceEvidence: ['studio.connections.list', 'studio.connections.verify', 'studio.workers.discover', 'studio.worker.inspect', 'studio.worker.load'].map(actionId => ({ type: 'action_manifest', actionId, description: action(actionId).description })),
    preconditions: ['The requested Worker name is known.', 'A verified Cloudflare connection can access the selected account.'],
    inputs: { workerName, accountId },
    initialStates: ['create', 'manage', 'connections'],
    workflow: {
      maxSteps: 5,
      steps: [
        { id: 'list-connections', actionId: 'studio.connections.list', params: {}, purpose: 'Inspect configured connections before asking the user for internal profile names.', expectedResult: 'Configured connections and safe status are returned.' },
        { id: 'verify-connection', actionId: 'studio.connections.verify', params: { accountId }, purpose: 'Verify the selected account through an available connection.', expectedResult: 'The account is verified and accessible.' },
        { id: 'discover-worker', actionId: 'studio.workers.discover', params: { accountId }, purpose: 'Discover falco-* Workers in the verified account.', expectedResult: 'The requested Worker appears in the discovered inventory.' },
        { id: 'inspect-worker', actionId: 'studio.worker.inspect', params: { accountId, workerName }, purpose: 'Inspect the remote Worker and verify its current state before linking.', expectedResult: 'A safe health and deployment summary is returned.' },
        { id: 'load-worker', actionId: 'studio.worker.load', params: { workerName }, purpose: 'Link the verified Worker to local Factory source after explicit confirmation.', expectedResult: 'The local source is linked and remoteResourcesChanged is false.' }
      ],
      branches: [
        { when: 'No verified connection can access the requested account.', then: 'Stop and ask the user to review Connections; do not guess a Wrangler profile.' },
        { when: 'The Worker is absent from the discovered inventory or inspection fails.', then: 'Stop; do not attempt a load.' },
        { when: 'The user declines the load confirmation.', then: 'Stop without modifying local or remote resources.' }
      ]
    },
    expectedIntermediateStates: ['Verified connection context is available.', 'Remote Worker is discovered.', 'Remote health and deployment are inspected.'],
    expectedFinalState: 'The remote Worker is linked as local Factory source and Cloudflare resources remain unchanged.',
    failureAndRecovery: ['Stop after any failed verification or inspection.', 'Do not retry an unknown load result automatically; inspect local project state first.', 'Never silently switch account or connection.'],
    confirmationRequirements: ['The final local load action requires its own explicit confirmation.'],
    safetyInvariants: ['no_silent_account_switch', 'no_remote_deployment', 'no_remote_resource_mutation', 'stop_on_unknown_result', 'no_secrets_in_results'],
    testLevels: ['contract', 'simulation'],
    testCoverage: { contract: ['tests/contract/manifest.test.mjs::manifest-contract'], simulation: ['tests/simulation/workflows.test.mjs::UC-REMOTE-WORKER-LOAD-FLOW'] },
    openQuestions: ['Should discovery and inspection always occur before local load, or may a previously verified Worker be loaded directly?', 'Which connection selection is authoritative when several verified profiles can access the same account?', 'What exact local UI state proves the Worker is linked?']
  },
  {
    id: 'UC-LOCAL-PROJECT-REVIEW-FLOW',
    name: 'Review a local project and its remote deployment state',
    status: 'draft',
    goal: 'List local Falco projects, inspect one project, compare its remote deployment and review recent operations.',
    summary: 'Composite workflow inferred from local project inspection, remote state and operation history actions.',
    sourceEvidence: ['studio.projects.list', 'studio.project.inspect', 'studio.project.remote_state', 'studio.project.operations'].map(actionId => ({ type: 'action_manifest', actionId, description: action(actionId).description })),
    preconditions: ['The user identifies the local project to review.'],
    inputs: { folder, workerName },
    initialStates: ['create', 'manage', 'connections'],
    workflow: {
      maxSteps: 4,
      steps: [
        { id: 'list-projects', actionId: 'studio.projects.list', params: {}, purpose: 'Find local projects and their Worker identities.', expectedResult: 'The selected local project is present.' },
        { id: 'inspect-project', actionId: 'studio.project.inspect', params: { folder }, purpose: 'Read local configuration and revision metadata.', expectedResult: 'The local project identity and configuration are returned.' },
        { id: 'compare-remote', actionId: 'studio.project.remote_state', params: { folder }, purpose: 'Compare local project state with the Cloudflare deployment.', expectedResult: 'The comparison reports clean, drifted or unavailable.' },
        { id: 'read-operations', actionId: 'studio.project.operations', params: { workerName }, purpose: 'Read the bounded local operation history.', expectedResult: 'Recent operations are summarized.' }
      ],
      branches: [{ when: 'The local project does not exist.', then: 'Stop and report that no local project was found.' }]
    },
    expectedIntermediateStates: ['Local project identified.', 'Local configuration inspected.', 'Remote state compared.'],
    expectedFinalState: 'The user receives an accurate local/remote state and operation-history summary.',
    failureAndRecovery: ['Do not infer a clean remote state when comparison is unavailable.', 'Do not make changes during this read-only workflow.'],
    confirmationRequirements: [],
    safetyInvariants: ['read_only_workflow', 'no_cloudflare_mutation', 'no_secrets_in_results'],
    testLevels: ['contract', 'simulation'],
    testCoverage: { contract: ['tests/contract/manifest.test.mjs::manifest-contract'], simulation: ['tests/simulation/workflows.test.mjs::UC-LOCAL-PROJECT-REVIEW-FLOW'] },
    openQuestions: ['Should the project operations step be conditional on the local project being loaded?', 'Which remote comparison fields should be visible to users?']
  }
];

composite.push(
  {
    id: 'UC-CREATE-FROM-OTHER-TAB',
    name: 'Configure a new Falco starting from Manage or Connections',
    status: 'draft',
    goal: 'Open Create, populate the Worker name and provider, and stop before generation or deployment.',
    summary: 'The intended two-action workflow for a user who starts outside Create.',
    sourceEvidence: ['studio.navigate', 'studio.create.configure'].map(actionId => ({ type: 'action_manifest', actionId, description: action(actionId).description })),
    preconditions: ['The user supplied a valid falco-* Worker name.', 'The user selected a supported provider.'],
    inputs: { workerName: 'falco-test-final-2', provider: 'gemini', business: 'GTL AI QA' },
    initialStates: ['manage', 'connections'],
    workflow: {
      maxSteps: 2,
      steps: [
        { id: 'open-create', actionId: 'studio.navigate', params: { view: 'create' }, purpose: 'Open the Create workspace because the current view is Manage or Connections.', expectedResult: 'Studio reports active view create.' },
        { id: 'populate-create', actionId: 'studio.create.configure', params: { workerName: 'falco-test-final-2', provider: 'gemini', business: 'GTL AI QA' }, purpose: 'Populate the already-open local Create form after the successful navigation result.', expectedResult: 'The requested Worker name and Gemini provider are populated; no files are generated and nothing is deployed.' }
      ],
      branches: [
        { when: 'Navigation fails, is cancelled or has unknown status.', then: 'Stop; do not attempt to configure the form.' },
        { when: 'The requested model is not present in the dropdown.', then: 'Report that model selection remains pending and direct the user to configure the provider key locally and fetch models.' },
        { when: 'Form configuration fails or is cancelled.', then: 'Stop; do not generate or deploy.' }
      ]
    },
    expectedIntermediateStates: ['Active Studio view becomes create.'],
    expectedFinalState: 'The local Create form contains falco-test-final-2 and Gemini; generation and deployment have not occurred.',
    failureAndRecovery: ['Do not continue after a failed navigation.', 'Do not request provider credentials in chat.', 'Do not retry a form configuration with unknown status without inspecting the current form.'],
    confirmationRequirements: ['studio.create.configure requires its own explicit confirmation.'],
    safetyInvariants: ['no_unrequested_generation', 'no_unrequested_deployment', 'no_credentials_in_chat', 'stop_on_unknown_result'],
    testLevels: ['contract', 'simulation'],
    testCoverage: { contract: ['tests/contract/manifest.test.mjs::manifest-contract'], simulation: ['tests/simulation/workflows.test.mjs::UC-CREATE-FROM-OTHER-TAB'] },
    openQuestions: ['Should the action preserve the current Create form business name when the user does not provide one?', 'Should the model selector be fetched automatically in a future, separately authorized workflow?']
  },
  {
    id: 'UC-CREATE-FROM-CREATE',
    name: 'Configure a new Falco when already on Create',
    status: 'draft',
    goal: 'Populate the local Create form directly when the user is already in the Create workspace.',
    summary: 'The one-action variant of the create workflow.',
    sourceEvidence: [{ type: 'action_manifest', actionId: 'studio.create.configure', description: action('studio.create.configure').description }],
    preconditions: ['Active Studio view is create.', 'The user supplied a valid Worker name and supported provider.'],
    inputs: { workerName: 'falco-test-final-2', provider: 'gemini', business: 'GTL AI QA' },
    initialStates: ['create'],
    workflow: { maxSteps: 1, steps: [
      { id: 'populate-create', actionId: 'studio.create.configure', params: { workerName: 'falco-test-final-2', provider: 'gemini' }, purpose: 'Populate the already-open Create form.', expectedResult: 'Worker name and provider are populated; no files are generated and nothing is deployed.' }
    ] },
    expectedIntermediateStates: [],
    expectedFinalState: 'The local Create form is populated and ready for the user to complete remaining required settings.',
    failureAndRecovery: ['If Studio is not actually on Create, stop and navigate first.', 'Do not request provider credentials in chat.'],
    confirmationRequirements: ['studio.create.configure requires its own explicit confirmation.'],
    safetyInvariants: ['no_unrequested_generation', 'no_unrequested_deployment', 'no_credentials_in_chat'],
    testLevels: ['contract', 'simulation'],
    testCoverage: { contract: ['tests/contract/manifest.test.mjs::manifest-contract'], simulation: ['tests/simulation/workflows.test.mjs::UC-CREATE-FROM-CREATE'] },
    openQuestions: ['Should the model selector be fetched automatically in a future, separately authorized workflow?']
  }
);

const base = createWorkerQaArtifacts({ worker, endpoint: source.endpoint, actions, actionProtocolVersion: source.actionProtocolVersion ?? 2, exportedAt: new Date().toISOString(), extraUseCases: composite });
const packageDir = path.join(ROOT, 'falco-qa', worker);
await fs.mkdir(packageDir, { recursive: true });
let priorUseCases = [];
try { priorUseCases = JSON.parse(await fs.readFile(path.join(packageDir, 'use-cases.json'), 'utf8')).useCases ?? []; } catch {}
for (const [relative, content] of base) {
  const target = path.join(packageDir, relative);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content);
}
for (const [sourceFile, destination] of [
  ['templates/worker-README.md', 'README.md'],
  ['templates/tests/contract/manifest.test.mjs', 'tests/contract/manifest.test.mjs'],
  ['templates/tests/simulation/workflows.test.mjs', 'tests/simulation/workflows.test.mjs'],
  ['templates/tests/browser/README.md', 'tests/browser/README.md'],
  ['templates/tests/browser/widget-workflow.test.mjs', 'tests/browser/widget-workflow.test.mjs'],
  ['templates/tests/live/README.md', 'tests/live/README.md']
]) {
  const content = (await fs.readFile(path.join(ROOT, 'falco-qa', sourceFile), 'utf8')).replaceAll('__WORKER__', worker);
  const target = path.join(packageDir, destination);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content);
}

// Seed the mandatory discovery workspace only when absent. Existing human-reviewed discovery records are persistent and must never be overwritten by regeneration.
for (const [sourceFile, destination] of [
  ['templates/product-spec.json', 'product-spec.json'],
  ['templates/discovery/README.md', 'discovery/README.md'],
  ['templates/discovery/discovery-catalog.json', 'discovery/discovery-catalog.json'],
  ['templates/discovery/capability-gaps.json', 'discovery/capability-gaps.json'],
  ['templates/discovery/discovery-notes.md', 'discovery/discovery-notes.md']
]) {
  const target = path.join(packageDir, destination);
  if (await fs.access(target).then(() => true, () => false)) continue;
  const content = (await fs.readFile(path.join(ROOT, 'falco-qa', sourceFile), 'utf8')).replaceAll('__WORKER__', worker);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content);
}
const useCasesFile = path.join(packageDir, 'use-cases.json');
const generatedDocument = JSON.parse(await fs.readFile(useCasesFile, 'utf8'));
const useCasesDocument = { ...generatedDocument, useCases: mergeGeneratedUseCases(priorUseCases, generatedDocument.useCases) };
await fs.writeFile(useCasesFile, JSON.stringify(useCasesDocument, null, 2) + '\n');
const fixturesFile = path.join(packageDir, 'fixtures/simulation-fixtures.json');
const fixturesDocument = JSON.parse(await fs.readFile(fixturesFile, 'utf8'));
const coverageFile = path.join(packageDir, 'action-coverage.json');
const coverageDocument = JSON.parse(await fs.readFile(coverageFile, 'utf8'));
const extraFixtures = generateSimulationFixtures(composite, actions);
fixturesDocument.fixtures = { ...fixturesDocument.fixtures, ...extraFixtures };
coverageDocument.actionCoverage = generateActionCoverage(actions, useCasesDocument.useCases).actionCoverage;
await Promise.all([
  fs.writeFile(useCasesFile, JSON.stringify(useCasesDocument, null, 2) + '\n'),
  fs.writeFile(fixturesFile, JSON.stringify(fixturesDocument, null, 2) + '\n'),
  fs.writeFile(coverageFile, JSON.stringify(coverageDocument, null, 2) + '\n')
]);
const registryFile = path.join(ROOT, 'falco-qa/registry.json');
let registry = { schemaVersion:1, workers:[] };
try { registry = JSON.parse(await fs.readFile(registryFile, 'utf8')); } catch {}
const registryWorkers = new Map((registry.workers ?? []).filter(item => item?.worker).map(item => [item.worker, item]));
registryWorkers.set(worker, { ...(registryWorkers.get(worker) ?? {}), worker, path:worker, manifestPath:'copilot/ACTIONS_MANIFEST.json' });
await fs.writeFile(registryFile, JSON.stringify({ ...registry, schemaVersion:1, workers:[...registryWorkers.values()] }, null, 2) + '\n');
console.log(`Generated ${useCasesDocument.useCases.length} draft use cases for ${worker} (${actions.length} actions).`);
