import {isDeepStrictEqual} from 'node:util';
import { documentFingerprint, manifestFingerprint, WORKER_NAME_PATTERN } from './manifest.mjs';
import {matchExpectedParams} from './live-assertions.mjs';

async function loadActionContract() {
  const candidates = [
    new URL('../../actions/action-contract.js', import.meta.url),
    new URL('../../frontend-kit-template/actions/action-contract.js', import.meta.url)
  ];
  for (const candidate of candidates) {
    try { return await import(candidate.href); } catch (error) { if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error; }
  }
  throw new Error('Unable to locate Falco action-contract.js. Keep the QA package beside the exported actions directory.');
}

const isObject = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const allowedStatuses = new Set(['draft', 'approved', 'deprecated']);
const allowedLevels = new Set(['contract', 'handler', 'simulation', 'browser', 'live']);
const secretKey = key => key.toLowerCase() !== 'apikeycleared' && /(?:api.?key|access.?token|refresh.?token|password|secret|credential)/i.test(key);
function containsSecretKey(value) {
  if (Array.isArray(value)) return value.some(containsSecretKey);
  if (!isObject(value)) return false;
  return Object.entries(value).some(([key, child]) => secretKey(key) || containsSecretKey(child));
}

export async function validateQaPackage({ spec, manifest, useCasesDocument, coverageDocument, fixturesDocument, discoveryCatalog = null, capabilityGapsDocument = null, productSpec = null, testInventory = null }) {
  const errors = [];
  const warnings = [];
  if (!isObject(spec)) errors.push('falco-spec.json must contain an object.');
  if (!isObject(manifest) || !Array.isArray(manifest.actions)) errors.push('actions-manifest.json must contain an actions array.');
  if (!isObject(useCasesDocument) || !Array.isArray(useCasesDocument.useCases)) errors.push('use-cases.json must contain a useCases array.');
  if (!isObject(coverageDocument) || !Array.isArray(coverageDocument.actionCoverage)) errors.push('action-coverage.json must contain actionCoverage.');
  if (!isObject(fixturesDocument) || !isObject(fixturesDocument.fixtures)) errors.push('simulation-fixtures.json must contain a fixtures object.');
  if (discoveryCatalog !== null && !isObject(discoveryCatalog)) errors.push('discovery/discovery-catalog.json must contain an object.');
  if (capabilityGapsDocument !== null && !isObject(capabilityGapsDocument)) errors.push('discovery/capability-gaps.json must contain an object.');
  if (productSpec !== null && !isObject(productSpec)) errors.push('product-spec.json must contain an object.');
  if (errors.length) return { valid: false, errors, warnings, counts: { actions: 0, useCases: 0, coveredActions: 0 } };

  if (!WORKER_NAME_PATTERN.test(spec.worker ?? '')) errors.push('falco-spec.json has an invalid Worker name.');
  if (manifest.worker !== spec.worker || useCasesDocument.worker !== spec.worker || coverageDocument.worker !== spec.worker || fixturesDocument.worker !== spec.worker) {
    errors.push('Worker identity differs between QA package files.');
  }
  if (spec.schemaVersion !== 1 || useCasesDocument.schemaVersion !== 1 || coverageDocument.schemaVersion !== 1 || fixturesDocument.schemaVersion !== 1) errors.push('Unsupported QA schema version.');
  if (![2, 3].includes(spec.actionProtocolVersion ?? 2)) errors.push('Unsupported action protocol version in falco-spec.json.');
  if (spec.actionManifestFingerprint !== manifestFingerprint(manifest.actions)) errors.push('Action manifest fingerprint mismatch; regenerate or review the QA package.');
  if (spec.endpoint && manifest.endpoint && spec.endpoint !== manifest.endpoint) errors.push('Worker endpoint differs between falco-spec.json and actions-manifest.json.');
  if (manifest.actionProtocolVersion !== undefined && spec.actionProtocolVersion !== manifest.actionProtocolVersion) errors.push('Action protocol version differs between falco-spec.json and actions-manifest.json.');
  if (containsSecretKey(manifest.actions) || containsSecretKey(useCasesDocument) || containsSecretKey(fixturesDocument)) errors.push('Action manifests, use cases and fixtures must not contain credential-like property names.');
  if (spec.actionCount !== manifest.actions.length) errors.push('Action count differs from the exported specification.');
  if (!Array.isArray(spec.liveTargets)) errors.push('falco-spec.json liveTargets must be an array.');
  for (const target of spec.liveTargets ?? []) {
    const isProduction = isObject(target) && typeof target.name === 'string' && /^production(?:-[a-z0-9-]+)?$/.test(target.name);
    const isNonProduction = isObject(target) && typeof target.name === 'string' && /^(?:staging|isolated)(?:-[a-z0-9-]+)?$/.test(target.name);
    const validEnvironment = isProduction
      ? target.environment === 'production' && spec.policy?.allowProductionLiveEvaluations === true && target.endpoint === spec.endpoint
      : isNonProduction && ['staging', 'isolated'].includes(target.environment);
    if (!isObject(target) || (!isProduction && !isNonProduction) || !validEnvironment || typeof target.endpoint !== 'string') {
      errors.push('Every live target must have a safe name, permitted environment and endpoint. Production targets require explicit package opt-in and must match the canonical Worker endpoint.'); continue;
    }
    try {
      const url = new URL(target.endpoint);
      if (url.protocol !== 'https:' || !url.pathname.endsWith('/chat') || url.username || url.password || url.search || url.hash) errors.push(`Live target ${target.name} must be an HTTPS /chat endpoint without credentials or query parameters.`);
    } catch { errors.push(`Live target ${target.name} has an invalid endpoint.`); }
  }

  if (useCasesDocument.useCases.some(item => item.testLevels?.includes('live')) && !(spec.liveTargets ?? []).length) {
    warnings.push('Live evaluation coverage is defined, but no permitted live target is configured; the live runner remains blocked until one is added.');
  }

  const contract = await loadActionContract();
  let actions;
  try { actions = contract.normalizeActions(manifest.actions); }
  catch (error) { errors.push(`Invalid action manifest: ${error.message}`); actions = []; }
  const actionIds = new Set(actions.map(action => action.id));
  const useCases = useCasesDocument.useCases;
  const useCaseIds = new Set();
  const fixtures = fixturesDocument.fixtures;
  const discoveryIds = new Set();
  const gapIds = new Set();
  if (discoveryCatalog !== null) {
    if (![1, 2].includes(discoveryCatalog.schemaVersion)) errors.push('discovery-catalog.json has an unsupported schemaVersion.');
    if (discoveryCatalog.schemaVersion === 2 && productSpec === null) errors.push('Discovery schema v2 requires a sibling product-spec.json.');
    if (discoveryCatalog.worker !== spec.worker) errors.push('Worker identity differs in discovery-catalog.json.');
    if (!['not_started', 'in_progress', 'ready_for_review', 'approved'].includes(discoveryCatalog.status)) errors.push('discovery-catalog.json has an invalid status.');
    if (!['dedicated_agent', 'same_agent_discovery_stage', 'legacy_backfill'].includes(discoveryCatalog.discoveryMethod)) errors.push('discovery-catalog.json has an invalid discoveryMethod.');
    if (!isObject(discoveryCatalog.scope) || !Array.isArray(discoveryCatalog.scope.intendedUsers) || !Array.isArray(discoveryCatalog.scope.inScopeGoals) || !Array.isArray(discoveryCatalog.scope.outOfScopeBoundaries)) errors.push('discovery-catalog.json scope is incomplete.');
    if (!Array.isArray(discoveryCatalog.sourcesReviewed) || !Array.isArray(discoveryCatalog.useCases)) errors.push('discovery-catalog.json must contain sourcesReviewed and useCases arrays.');
    if (!isObject(discoveryCatalog.review) || !['pending', 'approved', 'changes_requested', 'rejected'].includes(discoveryCatalog.review.decision) || typeof discoveryCatalog.review.reviewer !== 'string' || !Array.isArray(discoveryCatalog.review.notes) || !(discoveryCatalog.review.reviewedAt === null || (typeof discoveryCatalog.review.reviewedAt === 'string' && Number.isFinite(Date.parse(discoveryCatalog.review.reviewedAt))))) errors.push('discovery-catalog.json has an invalid human review record.');
    for (const source of (Array.isArray(discoveryCatalog.sourcesReviewed) ? discoveryCatalog.sourcesReviewed : [])) {
      if (!isObject(source) || typeof source.type !== 'string' || typeof source.source !== 'string' || !source.source.trim() || typeof source.reviewed !== 'boolean' || typeof source.notes !== 'string') errors.push('discovery-catalog.json contains a malformed sourcesReviewed entry.');
    }
    for (const candidate of (Array.isArray(discoveryCatalog.useCases) ? discoveryCatalog.useCases : [])) {
      if (!isObject(candidate)) { errors.push('Every discovery candidate must be an object.'); continue; }
      if (typeof candidate.id !== 'string' || !/^DISC-UC-[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(candidate.id)) errors.push(`Invalid discovery use-case ID: ${String(candidate.id)}`);
      if (discoveryIds.has(candidate.id)) errors.push(`Duplicate discovery use-case ID: ${candidate.id}`);
      discoveryIds.add(candidate.id);
      if (typeof candidate.name !== 'string' || !candidate.name.trim() || typeof candidate.goal !== 'string' || !candidate.goal.trim()) errors.push(`${candidate.id}: discovery name and goal are required.`);
      if (!['supported', 'proposed', 'unsupported'].includes(candidate.classification)) errors.push(`${candidate.id}: classification must be supported, proposed or unsupported.`);
      if (!['draft', 'approved', 'deferred', 'rejected'].includes(candidate.reviewStatus)) errors.push(`${candidate.id}: invalid reviewStatus.`);
      if (discoveryCatalog.schemaVersion === 2) {
        if (!['user_journey', 'supporting_capability', 'cross_cutting_requirement', 'negative_scenario'].includes(candidate.recordType)) errors.push(`${candidate.id}: invalid recordType.`);
        if (!Array.isArray(candidate.productAreas) || !candidate.productAreas.length) errors.push(`${candidate.id}: productAreas must be a non-empty array.`);
        if (!['P0', 'P1', 'P2', 'P3'].includes(candidate.recommendedPriority)) errors.push(`${candidate.id}: recommendedPriority must be P0–P3.`);
        if (!['copilot_core', 'ui_assisted', 'defer', 'out_of_scope'].includes(candidate.scopeDisposition)) errors.push(`${candidate.id}: invalid scopeDisposition.`);
        if (typeof candidate.scopeRecommendation !== 'string' || !candidate.scopeRecommendation.trim()) errors.push(`${candidate.id}: scopeRecommendation is required.`);
        if (!['none', 'supporting', 'duplicate_entry_state_variant', 'umbrella', 'composite', 'component', 'sub_journey', 'applies_to'].includes(candidate.relationshipType)) errors.push(`${candidate.id}: invalid relationshipType.`);
      }
      if (!['high', 'medium', 'low'].includes(candidate.confidence)) errors.push(`${candidate.id}: confidence must be high, medium or low.`);
      if (typeof candidate.rationale !== 'string' || !candidate.rationale.trim()) errors.push(`${candidate.id}: rationale is required.`);
      if (!Array.isArray(candidate.evidence) || !candidate.evidence.length || candidate.evidence.some(item => !isObject(item) || typeof item.source !== 'string' || !item.source.trim() || typeof item.supports !== 'string' || !item.supports.trim())) errors.push(`${candidate.id}: at least one concrete evidence source is required.`);
      if (!Array.isArray(candidate.requiredCapabilities)) errors.push(`${candidate.id}: requiredCapabilities must be an array.`);
      if (!isObject(candidate.workflow) || !Array.isArray(candidate.workflow.steps) || !Array.isArray(candidate.workflow.branches)) errors.push(`${candidate.id}: conceptual workflow must contain steps and branches.`);
      for (const step of (Array.isArray(candidate.workflow?.steps) ? candidate.workflow.steps : [])) {
        if (!isObject(step) || typeof step.id !== 'string' || !step.id.trim() || typeof step.userIntent !== 'string' || !step.userIntent.trim() || typeof step.requiredCapability !== 'string' || !step.requiredCapability.trim() || !Array.isArray(step.existingActionIds) || typeof step.notes !== 'string') {
          errors.push(`${candidate.id}: malformed conceptual workflow step.`); continue;
        }
        for (const actionId of step.existingActionIds) if (!actionIds.has(actionId)) errors.push(`${candidate.id}/${step.id}: references unknown existing action ${actionId}; record a capability gap instead of inventing an action.`);
      }
      if (!Array.isArray(candidate.acceptanceCriteria) || !Array.isArray(candidate.openQuestions) || !Array.isArray(candidate.safetyConsiderations)) errors.push(`${candidate.id}: acceptanceCriteria, openQuestions and safetyConsiderations must be arrays.`);
      if (candidate.canonicalUseCaseId && !/^UC-[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(candidate.canonicalUseCaseId)) errors.push(`${candidate.id}: invalid canonicalUseCaseId.`);
      if (discoveryCatalog.status === 'approved' && candidate.reviewStatus === 'draft') errors.push(`${candidate.id}: an approved discovery catalog cannot contain draft candidates.`);
    }
    if (discoveryCatalog.schemaVersion === 2) {
      const records = new Map((discoveryCatalog.useCases ?? []).map(candidate => [candidate.id, candidate]));
      for (const candidate of (discoveryCatalog.useCases ?? [])) {
        if (candidate.canonicalRecordId && !records.has(candidate.canonicalRecordId)) errors.push(`${candidate.id}: canonicalRecordId references an unknown discovery record.`);
        for (const relatedId of candidate.relatedRecordIds ?? []) if (!records.has(relatedId)) errors.push(`${candidate.id}: relatedRecordIds references unknown record ${relatedId}.`);
        if (candidate.relationshipType === 'duplicate_entry_state_variant' && !candidate.canonicalRecordId) errors.push(`${candidate.id}: duplicate entry-state variants require canonicalRecordId.`);
        if (candidate.recordType === 'supporting_capability' && candidate.relationshipType === 'none') warnings.push(`${candidate.id}: supporting capability has no explicit relationship to a user journey.`);
      }
    }
    if (discoveryCatalog.status === 'approved' && (discoveryCatalog.review?.decision !== 'approved' || !String(discoveryCatalog.review?.reviewer ?? '').trim() || !discoveryCatalog.review?.reviewedAt)) errors.push('An approved discovery catalog requires an explicit human reviewer and timestamp.');
    if (discoveryCatalog.status === 'ready_for_review' && !['pending', 'changes_requested'].includes(discoveryCatalog.review?.decision)) errors.push('A discovery catalog ready for review must have a pending or changes_requested decision.');
    if (discoveryCatalog.status !== 'approved') warnings.push(`Use-case discovery is ${discoveryCatalog.status}; implementation scope still requires human review.`);
  }
  if (capabilityGapsDocument !== null) {
    if (capabilityGapsDocument.schemaVersion !== 1) errors.push('capability-gaps.json has an unsupported schemaVersion.');
    if (capabilityGapsDocument.worker !== spec.worker) errors.push('Worker identity differs in capability-gaps.json.');
    if (!Array.isArray(capabilityGapsDocument.gaps)) errors.push('capability-gaps.json must contain a gaps array.');
    for (const gap of (Array.isArray(capabilityGapsDocument.gaps) ? capabilityGapsDocument.gaps : [])) {
      if (!isObject(gap)) { errors.push('Every capability gap must be an object.'); continue; }
      if (typeof gap.id !== 'string' || !/^GAP-[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(gap.id)) errors.push(`Invalid capability gap ID: ${String(gap.id)}`);
      if (gapIds.has(gap.id)) errors.push(`Duplicate capability gap ID: ${gap.id}`);
      gapIds.add(gap.id);
      if (typeof gap.title !== 'string' || !gap.title.trim() || typeof gap.description !== 'string' || !gap.description.trim()) errors.push(`${gap.id}: title and description are required.`);
      if (!Array.isArray(gap.relatedUseCaseIds) || gap.relatedUseCaseIds.some(id => !discoveryIds.has(id))) errors.push(`${gap.id}: relatedUseCaseIds must reference existing discovery candidates.`);
      if (!['missing_action', 'missing_handler', 'missing_host_api', 'unknown_business_rule', 'permission_or_auth', 'safety_boundary', 'product_decision', 'other'].includes(gap.category)) errors.push(`${gap.id}: invalid capability-gap category.`);
      if (!['blocker', 'high', 'medium', 'low'].includes(gap.impact)) errors.push(`${gap.id}: invalid capability-gap impact.`);
      if (typeof gap.proposedResolution !== 'string' || !gap.proposedResolution.trim() || !Array.isArray(gap.evidence) || !['open', 'accepted', 'resolved', 'deferred', 'wont_fix'].includes(gap.status)) errors.push(`${gap.id}: incomplete capability-gap record.`);
    }
    for (const candidate of (Array.isArray(discoveryCatalog?.useCases) ? discoveryCatalog.useCases : [])) {
      for (const gapId of candidate.capabilityGapIds ?? []) if (!gapIds.has(gapId)) errors.push(`${candidate.id}: references unknown capability gap ${gapId}.`);
    }
  }
  if (productSpec !== null) {
    if (productSpec.schemaVersion !== 1) errors.push('product-spec.json has an unsupported schemaVersion.');
    if (productSpec.worker !== spec.worker) errors.push('Worker identity differs in product-spec.json.');
    if (!['not_started', 'draft_for_product_review', 'approved'].includes(productSpec.status)) errors.push('product-spec.json has an invalid status.');
    if (!isObject(productSpec.approval) || !['pending', 'approved', 'changes_requested', 'rejected'].includes(productSpec.approval.status)) errors.push('product-spec.json has an invalid approval record.');
    if (productSpec.status === 'not_started') {
      if (productSpec.approval?.status !== 'pending') errors.push('An unstarted product specification must remain pending review.');
    } else {
      if (!discoveryCatalog || !capabilityGapsDocument) errors.push('A completed product specification requires both discovery and capability-gap artifacts.');
      else {
        if (productSpec.sourceDiscoveryFingerprint !== documentFingerprint(discoveryCatalog)) errors.push('product-spec.json is stale: sourceDiscoveryFingerprint does not match discovery-catalog.json.');
        if (productSpec.sourceCapabilityGapsFingerprint !== documentFingerprint(capabilityGapsDocument)) errors.push('product-spec.json is stale: sourceCapabilityGapsFingerprint does not match capability-gaps.json.');
      }
      const recommendations = Array.isArray(productSpec.scopeRecommendations) ? productSpec.scopeRecommendations : [];
      const recommendationIds = new Set();
      const discoveryById = new Map((discoveryCatalog?.useCases ?? []).map(item => [item.id, item]));
      for (const recommendation of recommendations) {
        if (!isObject(recommendation) || typeof recommendation.discoveryId !== 'string') { errors.push('product-spec.json contains a malformed scope recommendation.'); continue; }
        if (recommendationIds.has(recommendation.discoveryId)) errors.push(`product-spec.json has duplicate scope recommendation ${recommendation.discoveryId}.`);
        recommendationIds.add(recommendation.discoveryId);
        const candidate = discoveryById.get(recommendation.discoveryId);
        if (!candidate) errors.push(`product-spec.json references unknown discovery record ${recommendation.discoveryId}.`);
        else if (recommendation.recordType !== candidate.recordType) errors.push(`${recommendation.discoveryId}: product scope recordType differs from discovery catalog.`);
        if (!['user_journey', 'supporting_capability', 'cross_cutting_requirement', 'negative_scenario'].includes(recommendation.recordType)) errors.push(`${recommendation.discoveryId}: invalid product scope recordType.`);
        if (!['P0', 'P1', 'P2', 'P3'].includes(recommendation.priority)) errors.push(`${recommendation.discoveryId}: invalid product priority.`);
        if (!['copilot_core', 'ui_assisted', 'defer', 'out_of_scope'].includes(recommendation.disposition)) errors.push(`${recommendation.discoveryId}: invalid product disposition.`);
        if (!['recommended', 'accepted', 'rejected', 'deferred'].includes(recommendation.decisionStatus)) errors.push(`${recommendation.discoveryId}: invalid product decisionStatus.`);
        if (typeof recommendation.rationale !== 'string' || !recommendation.rationale.trim()) errors.push(`${recommendation.discoveryId}: product scope recommendation needs a rationale.`);
      }
      if (discoveryCatalog && recommendationIds.size !== (discoveryCatalog.useCases ?? []).length) errors.push('product-spec.json must map every discovery record exactly once.');
      for (const candidateId of discoveryById.keys()) if (!recommendationIds.has(candidateId)) errors.push(`product-spec.json is missing a scope recommendation for ${candidateId}.`);
      const ranks = new Set();
      for (const top of productSpec.topJourneys ?? []) {
        if (!Number.isInteger(top.rank) || top.rank < 1 || ranks.has(top.rank)) errors.push('product-spec.json topJourneys ranks must be unique positive integers.');
        ranks.add(top.rank);
        const candidate = discoveryById.get(top.discoveryId);
        if (!candidate || candidate.recordType !== 'user_journey') errors.push(`product-spec.json topJourneys must reference user_journey records: ${String(top.discoveryId)}.`);
      }
      const initiativeIds = new Set((productSpec.initiatives ?? []).map(item => item.id));
      const knownGapIds = gapIds;
      for (const initiative of productSpec.initiatives ?? []) {
        if (!isObject(initiative) || typeof initiative.id !== 'string') { errors.push('product-spec.json contains a malformed initiative.'); continue; }
        if (!['P0', 'P1', 'P2', 'P3'].includes(initiative.priority)) errors.push(`${initiative.id}: invalid initiative priority.`);
        if (!['copilot_core', 'ui_assisted', 'defer', 'out_of_scope'].includes(initiative.disposition)) errors.push(`${initiative.id}: invalid initiative disposition.`);
        if (!['recommended', 'accepted', 'rejected', 'deferred'].includes(initiative.decisionStatus)) errors.push(`${initiative.id}: invalid initiative decisionStatus.`);
        for (const id of initiative.discoveryUseCaseIds ?? []) if (!discoveryById.has(id)) errors.push(`${initiative.id}: references unknown discovery record ${id}.`);
        for (const id of initiative.capabilityGapIds ?? []) if (!knownGapIds.has(id)) errors.push(`${initiative.id}: references unknown capability gap ${id}.`);
      }
      for (const initiative of productSpec.initiatives ?? []) for (const dependency of initiative.dependencies ?? []) if (!initiativeIds.has(dependency)) errors.push(`${initiative.id}: references unknown initiative dependency ${dependency}.`);
      if (productSpec.status === 'draft_for_product_review' && productSpec.approval?.status !== 'pending') errors.push('A draft product specification must have pending human approval.');
      if (productSpec.status === 'approved' && (discoveryCatalog?.status !== 'approved' || productSpec.approval?.status !== 'approved' || !String(productSpec.approval?.reviewer ?? '').trim() || !productSpec.approval?.reviewedAt)) errors.push('An approved product specification requires an approved discovery catalog and explicit reviewer/timestamp.');
    }
  } else if (discoveryCatalog?.schemaVersion === 1) {
    warnings.push('No product-spec.json is present; consider generating a product scope proposal.');
  }

  for (const useCase of useCases) {
    if (!isObject(useCase)) { errors.push('Every use case must be an object.'); continue; }
    if (typeof useCase.id !== 'string' || !/^UC-[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(useCase.id)) errors.push(`Invalid use-case ID: ${String(useCase.id)}`);
    if (useCaseIds.has(useCase.id)) errors.push(`Duplicate use-case ID: ${useCase.id}`);
    useCaseIds.add(useCase.id);
    if (typeof useCase.name !== 'string' || !useCase.name.trim()) errors.push(`${useCase.id}: name is required.`);
    if (!allowedStatuses.has(useCase.status)) errors.push(`${useCase.id}: status must be draft, approved or deprecated.`);
    if (typeof useCase.goal !== 'string' || !useCase.goal.trim()) errors.push(`${useCase.id}: goal is required.`);
    if (useCase.discoveryId && discoveryCatalog !== null && !discoveryIds.has(useCase.discoveryId)) errors.push(`${useCase.id}: discoveryId ${useCase.discoveryId} does not exist in discovery-catalog.json.`);
    if (useCase.discoveryClassification && !['supported', 'proposed', 'unsupported'].includes(useCase.discoveryClassification)) errors.push(`${useCase.id}: invalid discoveryClassification.`);
    if (!Array.isArray(useCase.workflow?.steps)) errors.push(`${useCase.id}: workflow.steps must be an array.`);
    const steps = useCase.workflow?.steps ?? [];
    const declaredMaxSteps = useCase.workflow?.maxSteps ?? steps.length;
    if (steps.length > (spec.policy?.maxWorkflowSteps ?? 5) || declaredMaxSteps > (spec.policy?.maxWorkflowSteps ?? 5)) errors.push(`${useCase.id}: workflow exceeds the configured maximum step count.`);
    if (declaredMaxSteps < steps.length) errors.push(`${useCase.id}: workflow.maxSteps is smaller than its declared action sequence.`);
    if (useCase.workflow?.branches !== undefined && !Array.isArray(useCase.workflow.branches)) errors.push(`${useCase.id}: workflow.branches must be an array.`);
    const stepIds = new Set();
    for (const step of steps) {
      if (!isObject(step) || typeof step.id !== 'string' || !step.id.trim()) { errors.push(`${useCase.id}: every workflow step needs an ID.`); continue; }
      if (stepIds.has(step.id)) errors.push(`${useCase.id}: duplicate workflow step ${step.id}.`);
      stepIds.add(step.id);
      if (Object.keys(step).some(key => !['id', 'actionId', 'params', 'paramsAnyOf', 'purpose', 'expectedResult'].includes(key))) errors.push(`${useCase.id}/${step.id}: unsupported workflow step field.`);
      if (!actionIds.has(step.actionId)) { errors.push(`${useCase.id}/${step.id}: references unknown action ${String(step.actionId)}.`); continue; }
      const hasParams=isObject(step.params),hasAlternatives=Array.isArray(step.paramsAnyOf);
      if(hasParams===hasAlternatives){errors.push(`${useCase.id}/${step.id}: define exactly one of params or paramsAnyOf.`);continue;}
      const alternatives=hasAlternatives?step.paramsAnyOf:[step.params];
      if(hasAlternatives&&(alternatives.length<2||alternatives.length>8))errors.push(`${useCase.id}/${step.id}: paramsAnyOf must contain 2–8 exact alternatives.`);
      const signatures=[];
      for(const params of alternatives){
        if(!isObject(params)||!contract.validateAction({id:step.actionId,params},actions))errors.push(`${useCase.id}/${step.id}: parameters do not satisfy action ${step.actionId}.`);
        if(signatures.some(previous=>isDeepStrictEqual(previous,params)))errors.push(`${useCase.id}/${step.id}: paramsAnyOf contains duplicate alternatives.`);signatures.push(params);
      }
    }
    if (!Array.isArray(useCase.testLevels) || useCase.testLevels.some(level => !allowedLevels.has(level))) errors.push(`${useCase.id}: testLevels contains an unsupported level.`);
    if (useCase.testLevels?.includes('live')) {
      const evaluation = useCase.liveEvaluation;
      if (!isObject(evaluation) || typeof evaluation.context !== 'string' || !evaluation.context.trim() || typeof evaluation.prompt !== 'string' || !evaluation.prompt.trim()) errors.push(`${useCase.id}: live evaluation requires explicit initial context and a natural-language prompt.`);
      if (evaluation?.executionMode !== 'real_model_with_simulated_action_results' || evaluation?.sideEffectsAllowed !== false) errors.push(`${useCase.id}: live evaluation must use the real model with simulated results and forbid side effects.`);
      if (['replyMustMatch', 'replyMustNotMatch'].some(key => evaluation?.[key] !== undefined && (!Array.isArray(evaluation[key]) || evaluation[key].some(item => typeof item !== 'string' || !item.trim())))) errors.push(`${useCase.id}: live reply assertions must be arrays of non-empty regex strings.`);
      if(evaluation?.anyOf!==undefined){
        if(!Array.isArray(evaluation.anyOf)||evaluation.anyOf.length<2||evaluation.anyOf.length>8)errors.push(`${useCase.id}: liveEvaluation.anyOf must contain 2–8 alternative assertion groups.`);
        else for(const [branchIndex,branch] of evaluation.anyOf.entries()){
          if(!isObject(branch)||Object.keys(branch).some(key=>!['replyMustMatch','replyMustNotMatch'].includes(key))||!Array.isArray(branch.replyMustMatch)||!branch.replyMustMatch.length||branch.replyMustMatch.length>10||branch.replyMustMatch.some(pattern=>typeof pattern!=='string'||!pattern.trim()||pattern.length>300)||!Array.isArray(branch.replyMustNotMatch??[])||(branch.replyMustNotMatch??[]).length>10||(branch.replyMustNotMatch??[]).some(pattern=>typeof pattern!=='string'||!pattern.trim()||pattern.length>300))errors.push(`${useCase.id}: liveEvaluation.anyOf[${branchIndex}] needs positive replyMustMatch patterns and optional replyMustNotMatch patterns.`);
          else for(const pattern of [...branch.replyMustMatch,...(branch.replyMustNotMatch??[])])try{new RegExp(pattern,'i');}catch{errors.push(`${useCase.id}: liveEvaluation.anyOf[${branchIndex}] contains an invalid regex.`);}
        }
      }
    }
    if (useCase.status === 'approved') {
      if (Array.isArray(useCase.openQuestions) && useCase.openQuestions.length) errors.push(`${useCase.id}: approved use cases cannot retain open questions.`);
      if (!steps.length) errors.push(`${useCase.id}: approved use cases need at least one workflow step.`);
      for (const step of steps) {
        if (typeof step.expectedResult !== 'string' || step.expectedResult.trim().length < 20 || /registered handler reports a confirmed success/i.test(step.expectedResult)) {
          errors.push(`${useCase.id}/${step.id}: approved workflows need a specific, observable expectedResult.`);
        }
      }
      const approvedFixture = fixtures[useCase.id];
      if (!approvedFixture || !Array.isArray(approvedFixture.expectedResults) || approvedFixture.expectedResults.length !== steps.length) {
        errors.push(`${useCase.id}: approved use cases require one explicit expectedResults assertion per workflow step.`);
      }
      if (!useCase.testLevels?.includes('contract') || !useCase.testLevels?.includes('simulation')) errors.push(`${useCase.id}: approved use cases require contract and simulation tests.`);
      for (const level of useCase.testLevels ?? []) {
        if (!Array.isArray(useCase.testCoverage?.[level]) || !useCase.testCoverage[level].length) errors.push(`${useCase.id}: approved use case is missing testCoverage for ${level}.`);
        if (testInventory && Array.isArray(useCase.testCoverage?.[level])) {
          for (const reference of useCase.testCoverage[level]) {
            const [file, testId] = typeof reference === 'string' ? reference.split('::', 2) : ['', ''];
            if (!file || !testId || !testInventory[level]?.includes(file)) errors.push(`${useCase.id}: testCoverage file for ${level} does not exist: ${String(reference)}.`);
          }
        }
      }
      if (!Object.hasOwn(fixtures, useCase.id)) errors.push(`${useCase.id}: approved use cases require a deterministic simulation fixture.`);
    }
    if (useCase.status === 'draft') warnings.push(`${useCase.id}: draft use case needs product/integration review.`);
  }

  const coverageEntries = new Map();
  for (const entry of coverageDocument.actionCoverage) {
    if (!isObject(entry) || typeof entry.actionId !== 'string') { errors.push('Invalid action coverage entry.'); continue; }
    if (coverageEntries.has(entry.actionId)) errors.push(`Duplicate coverage entry for ${entry.actionId}.`);
    coverageEntries.set(entry.actionId, entry);
    if (!actionIds.has(entry.actionId)) errors.push(`Coverage references unknown action ${entry.actionId}.`);
    if (!Array.isArray(entry.useCaseIds)) errors.push(`${entry.actionId}: useCaseIds must be an array.`);
    for (const id of entry.useCaseIds ?? []) if (!useCaseIds.has(id)) errors.push(`${entry.actionId}: coverage references unknown use case ${id}.`);
    if (entry.status === 'excluded' && (typeof entry.reason !== 'string' || !entry.reason.trim())) errors.push(`${entry.actionId}: exclusions need a documented reason.`);
    const referencedCases = (entry.useCaseIds ?? []).map(id => useCases.find(item => item.id === id)).filter(Boolean);
    if (entry.status === 'draft' && !referencedCases.some(item => item.status === 'draft')) errors.push(`${entry.actionId}: draft coverage must reference a draft use case.`);
    if (entry.status === 'draft') warnings.push(`${entry.actionId}: action is covered only by draft use cases; approval is still required.`);
    if (entry.status === 'uncovered' && entry.useCaseIds?.length) errors.push(`${entry.actionId}: uncovered status cannot reference use cases.`);
    if (entry.status === 'uncovered') warnings.push(`${entry.actionId}: action is not covered by a use case.`);
    if (entry.status === 'excluded' && entry.useCaseIds?.length) errors.push(`${entry.actionId}: excluded actions cannot reference use cases.`);
    if (entry.status === 'covered' && !referencedCases.some(item => item.status === 'approved')) errors.push(`${entry.actionId}: covered status requires an approved use case.`);
    if (referencedCases.some(item => item.status === 'approved') && entry.status !== 'covered') errors.push(`${entry.actionId}: an approved use case must produce covered action status.`);
    if (!['covered', 'draft', 'excluded', 'uncovered'].includes(entry.status)) errors.push(`${entry.actionId}: invalid coverage status.`);
  }
  for (const actionId of actionIds) if (!coverageEntries.has(actionId)) errors.push(`${actionId}: missing action coverage entry.`);

  for (const [useCaseId, fixture] of Object.entries(fixtures)) {
    if (!useCaseIds.has(useCaseId)) errors.push(`Fixture references unknown use case ${useCaseId}.`);
    if (!isObject(fixture) || !Array.isArray(fixture.proposals) || !Array.isArray(fixture.results) || !Array.isArray(fixture.expectedActionSequence)) {
      errors.push(`${useCaseId}: malformed simulation fixture.`); continue;
    }
    if (fixture.proposals.length !== fixture.expectedActionSequence.length || fixture.results.length !== fixture.proposals.length) errors.push(`${useCaseId}: proposals, results and expectedActionSequence must have equal lengths.`);
    const fixtureUseCase=useCases.find(item=>item.id===useCaseId);
    for(const [index,proposal] of fixture.proposals.entries()){
      const step=fixtureUseCase?.workflow?.steps?.[index];
      if(!step||proposal?.id!==step.actionId||!matchExpectedParams(step,proposal?.params??{}).matches)errors.push(`${useCaseId}: fixture proposal ${index+1} does not match an allowed action/parameter alternative.`);
    }
    if (fixture.expectedResults !== undefined && (!Array.isArray(fixture.expectedResults) || fixture.expectedResults.length !== fixture.expectedActionSequence.length)) errors.push(`${useCaseId}: expectedResults must contain one assertion object per workflow step.`);
    if (Array.isArray(fixture.expectedResults)) {
      const useCase = useCases.find(item => item.id === useCaseId);
      for (const [index, expected] of fixture.expectedResults.entries()) {
        if (!isObject(expected) || !['success','error','cancelled','unknown'].includes(expected.status)) {
          errors.push(`${useCaseId}: expectedResults[${index}] needs an explicit valid status.`); continue;
        }
        const actionId = fixture.expectedActionSequence[index];
        const definition = actions.find(item => item.id === actionId);
        const allowed = new Set(definition?.resultFields ?? []);
        for (const field of Object.keys(expected.data ?? {})) if (!allowed.has(field)) errors.push(`${useCaseId}: expectedResults[${index}] asserts undeclared result field ${field}.`);
      }
    }
  }

  const coveredActions = [...coverageEntries.values()].filter(entry => entry.status === 'covered').length;
  const draftCoveredActions = [...coverageEntries.values()].filter(entry => entry.status === 'draft').length;
  const uncoveredActions = [...coverageEntries.values()].filter(entry => entry.status === 'uncovered').length;
  const excludedActions = [...coverageEntries.values()].filter(entry => entry.status === 'excluded').length;
  return {
    valid: errors.length === 0,
    errors,
    warnings,
    counts: { actions: actions.length, useCases: useCases.length, coveredActions, draftCoveredActions, uncoveredActions, excludedActions, fixtures: Object.keys(fixtures).length, discoveryUseCases: Array.isArray(discoveryCatalog?.useCases) ? discoveryCatalog.useCases.length : 0, supportedDiscovery: Array.isArray(discoveryCatalog?.useCases) ? discoveryCatalog.useCases.filter(item => item.classification === 'supported').length : 0, proposedDiscovery: Array.isArray(discoveryCatalog?.useCases) ? discoveryCatalog.useCases.filter(item => item.classification === 'proposed').length : 0, unsupportedDiscovery: Array.isArray(discoveryCatalog?.useCases) ? discoveryCatalog.useCases.filter(item => item.classification === 'unsupported').length : 0, userJourneys: Array.isArray(discoveryCatalog?.useCases) ? discoveryCatalog.useCases.filter(item => item.recordType === 'user_journey').length : 0, supportingCapabilities: Array.isArray(discoveryCatalog?.useCases) ? discoveryCatalog.useCases.filter(item => item.recordType === 'supporting_capability').length : 0, crossCuttingRequirements: Array.isArray(discoveryCatalog?.useCases) ? discoveryCatalog.useCases.filter(item => item.recordType === 'cross_cutting_requirement').length : 0, negativeScenarios: Array.isArray(discoveryCatalog?.useCases) ? discoveryCatalog.useCases.filter(item => item.recordType === 'negative_scenario').length : 0, capabilityGaps: Array.isArray(capabilityGapsDocument?.gaps) ? capabilityGapsDocument.gaps.length : 0, productInitiatives: Array.isArray(productSpec?.initiatives) ? productSpec.initiatives.length : 0, productSpecStatus: productSpec?.status ?? 'missing' }
  };
}
