import { createHash } from 'node:crypto';

export const QA_SCHEMA_VERSION = 1;
export const QA_SPEC_VERSION = '1.0.0';
export const MAX_WORKFLOW_STEPS = 5;
export const WORKER_NAME_PATTERN = /^(?:falco|fox)-[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalize(value[key])]));
  }
  return value;
}

export function documentFingerprint(document) {
  return createHash('sha256').update(JSON.stringify(canonicalize(document ?? null))).digest('hex');
}

export function manifestFingerprint(actions) {
  return documentFingerprint(actions ?? []);
}

export function sampleParameters(action) {
  const result = {};
  for (const [key, spec] of Object.entries(action.parameters ?? {})) {
    if (spec.required === false) continue;
    if (Array.isArray(spec.enum)) result[key] = spec.enum[0];
    else if (spec.type === 'date') result[key] = '2027-01-15';
    else if (spec.type === 'boolean') result[key] = true;
    else if (['number', 'integer'].includes(spec.type)) result[key] = spec.minimum;
    else if (spec.type === 'string') {
      if (/account.?id/i.test(key)) result[key] = 'a'.repeat(Math.max(32, spec.minLength ?? 1)).slice(0, spec.maxLength);
      else if (/worker.?name/i.test(key)) result[key] = 'falco-example'.slice(0, spec.maxLength).padEnd(spec.minLength ?? 1, 'x');
      else if (/folder/i.test(key)) result[key] = 'falco-example'.slice(0, spec.maxLength).padEnd(spec.minLength ?? 1, 'x');
      else result[key] = 'x'.repeat(Math.min(spec.maxLength, Math.max(1, spec.minLength ?? 1)));
    }
  }
  return result;
}

function titleFromActionId(id) {
  return id.split(/[._-]+/).filter(Boolean).map(part => part[0].toUpperCase() + part.slice(1)).join(' ');
}

export function generateActionUseCases(actions) {
  return (actions ?? []).map(action => {
    const idSuffix = action.id.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');
    const caseId = `UC-${idSuffix}`;
    const params = sampleParameters(action);
    return {
      id: caseId,
      name: titleFromActionId(action.id),
      status: 'draft',
      goal: action.description,
      summary: `Draft capability case derived from action ${action.id}. The integration agent must turn this atomic capability into a validated user-facing scenario.`,
      sourceEvidence: [{ type: 'action_manifest', actionId: action.id, description: action.description }],
      preconditions: [],
      inputs: { parameters: action.parameters ?? {}, example: params },
      initialStates: ['unspecified'],
      workflow: {
        maxSteps: 1,
        steps: [{ id: 'step-1', actionId: action.id, params, purpose: action.description, expectedResult: 'The registered handler reports a confirmed success.' }],
        branches: []
      },
      expectedIntermediateStates: [],
      expectedFinalState: 'The registered action handler reports success and the user receives an accurate result.',
      failureAndRecovery: ['Stop if validation or execution fails.', 'Never claim success when the action result is error, cancelled or unknown.'],
      confirmationRequirements: action.requiresConfirmation === true ? ['Require the page-level confirmation before executing this action.'] : [],
      safetyInvariants: ['only_registered_handler_may_execute', 'no_secrets_in_results', 'report_actual_execution_status'],
      testLevels: ['contract', 'simulation'],
      testCoverage: { contract: ['tests/contract/manifest.test.mjs::every registered action is covered or explicitly excluded'], simulation: [`tests/simulation/workflows.test.mjs::${caseId}: deterministic workflow simulation`] },
      openQuestions: [
        'Which natural-language user request should trigger this capability?',
        'Does the real user journey require preceding or following actions?',
        'What host-application state proves that the user goal is complete?',
        'What domain-specific validation and recovery behavior is required?'
      ]
    };
  });
}

export function generateActionCoverage(actions, useCases, exclusions = []) {
  const byAction = new Map((actions ?? []).map(action => [action.id, []]));
  const caseById = new Map((useCases ?? []).map(item => [item.id, item]));
  for (const useCase of useCases ?? []) {
    if (useCase.status === 'deprecated') continue;
    for (const step of useCase.workflow?.steps ?? []) {
      if (step.actionId && byAction.has(step.actionId)) byAction.get(step.actionId).push(useCase.id);
    }
  }
  const excluded = new Map((exclusions ?? []).map(item => [item.actionId, item.reason]));
  return {
    schemaVersion: QA_SCHEMA_VERSION,
    actionCoverage: [...byAction.entries()].map(([actionId, useCaseIds]) => {
      const approved = useCaseIds.some(id => caseById.get(id)?.status === 'approved');
      const draft = useCaseIds.some(id => caseById.get(id)?.status === 'draft');
      return {
        actionId,
        status: approved ? 'covered' : draft ? 'draft' : excluded.has(actionId) ? 'excluded' : 'uncovered',
        useCaseIds: [...new Set(useCaseIds)],
        ...(excluded.has(actionId) ? { reason: excluded.get(actionId) } : {})
      };
    })
  };
}


function sampleResultData(action, params = {}) {
  const data = {};
  for (const field of action.resultFields ?? []) {
    if (/workername/i.test(field)) data[field] = params.workerName ?? 'falco-example';
    else if (/provider/i.test(field)) data[field] = params.provider ?? 'gemini';
    else if (/accountid/i.test(field)) data[field] = params.accountId ?? 'a'.repeat(32);
    else if (/authprofile/i.test(field)) data[field] = params.authProfile ?? 'qa-profile';
    else if (/view/i.test(field)) data[field] = params.view ?? 'create';
    else if (/modelneedsselection|apikeycleared|remoteResourcesChanged|mutated|deployed/i.test(field)) data[field] = /modelneedsselection/i.test(field);
    else if (/localdeleted|cloudflareworkerretained|inventorycomplete|connected|verified|available|ready|success|retained|created|linked|loaded|started/i.test(field)) data[field] = true;
    else if (/healthstatus/i.test(field)) data[field] = 'healthy';
    else if (/workersread/i.test(field)) data[field] = 'granted';
    else if (/count|total|number/i.test(field)) data[field] = 1;
    else if (/url|endpoint/i.test(field)) data[field] = 'https://qa.invalid';
    else if (/version/i.test(field)) data[field] = 'qa-version';
    else if (/model/i.test(field)) data[field] = 'qa-model';
    else if (/folder|previewname/i.test(field)) data[field] = 'falco-example';
    else if (/status|state/i.test(field)) data[field] = 'success';
    else if (/profile|projects|workernames|bindings|summary|operation/i.test(field)) data[field] = 'QA sample';
    else data[field] = 'qa-sample';
  }
  return data;
}

export function generateSimulationFixtures(useCases, actions) {
  const actionMap = new Map((actions ?? []).map(action => [action.id, action]));
  const fixtures = {};
  for (const useCase of useCases ?? []) {
    const steps = (useCase.workflow?.steps ?? []).filter(step => step.actionId);
    if (!steps.length || steps.length > MAX_WORKFLOW_STEPS) continue;
    fixtures[useCase.id] = {
      description: `Deterministic fixture for ${useCase.id}; no model or provider calls are made.`,
      proposals: steps.map(step => ({ id: step.actionId, params: step.params ?? step.paramsAnyOf?.[0] ?? sampleParameters(actionMap.get(step.actionId) ?? {}) })),
      confirmations: Object.fromEntries(steps.map(step => [step.id, actionMap.get(step.actionId)?.requiresConfirmation === true])),
      results: steps.map((step, index) => {
        const action = actionMap.get(step.actionId);
        return { requestId: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`, status: 'success', message: 'Simulated handler success.', data: sampleResultData(action, step.params ?? step.paramsAnyOf?.[0] ?? {}) };
      }),
      expectedActionSequence: steps.map(step => step.actionId),
      expectedFinalStatus: 'success'
    };
  }
  return fixtures;
}

export function createWorkerQaArtifacts({ worker, endpoint, actions = [], actionProtocolVersion = 2, exportedAt = new Date().toISOString(), extraUseCases = [] }) {
  if (typeof worker !== 'string' || !WORKER_NAME_PATTERN.test(worker)) throw new Error('QA package requires a valid falco-* or fox-* Worker name.');
  const fingerprint = manifestFingerprint(actions);
  const generated = generateActionUseCases(actions);
  const useCases = [...generated, ...extraUseCases];
  const actionCoverage = generateActionCoverage(actions, useCases);
  const simulationFixtures = generateSimulationFixtures(useCases, actions);
  const spec = {
    schemaVersion: QA_SCHEMA_VERSION,
    specVersion: QA_SPEC_VERSION,
    worker,
    endpoint,
    actionProtocolVersion,
    generatedAt: exportedAt,
    generationSource: 'Samy Studio frontend-kit export; action-derived cases are unapproved drafts.',
    actionManifestFingerprint: fingerprint,
    actionCount: actions.length,
    liveTargets: [],
    policy: {
      automaticExecution: false,
      liveEvaluationsRequireExplicitAuthorization: true,
      maxWorkflowSteps: MAX_WORKFLOW_STEPS,
      defaultTestLevels: ['contract', 'simulation'],
      liveTargetPolicy: 'staging_or_isolated_only'
    }
  };
  const manifest = { worker, endpoint, actions, exportedAt };
  return new Map([
    ['falco-spec.json', JSON.stringify(spec, null, 2) + '\n'],
    ['actions-manifest.json', JSON.stringify(manifest, null, 2) + '\n'],
    ['use-cases.json', JSON.stringify({ schemaVersion: QA_SCHEMA_VERSION, worker, useCases }, null, 2) + '\n'],
    ['action-coverage.json', JSON.stringify({ worker, ...actionCoverage }, null, 2) + '\n'],
    ['fixtures/simulation-fixtures.json', JSON.stringify({ schemaVersion: QA_SCHEMA_VERSION, worker, fixtures: simulationFixtures }, null, 2) + '\n'],
    ['reports/.gitkeep', '']
  ]);
}

export function mergeGeneratedUseCases(existingUseCases, generatedUseCases) {
  const existing = new Map((existingUseCases ?? []).map(item => [item.id, item]));
  const generatedIds = new Set(generatedUseCases.map(item => item.id));
  const merged = generatedUseCases.map(candidate => {
    const prior = existing.get(candidate.id);
    if (!prior) return candidate;
    if (prior.status === 'approved') return prior;
    if (prior.status === 'deprecated') return prior;
    return { ...candidate, ...prior, status: 'draft', sourceEvidence: candidate.sourceEvidence };
  });
  for (const prior of existing.values()) {
    if (generatedIds.has(prior.id)) continue;
    if (prior.status === 'approved' || prior.status === 'draft') merged.push(prior);
  }
  return merged;
}
