import { isDeepStrictEqual } from 'node:util';

const normalizeReply = value => String(value ?? '').replace(/\bdidn't\b/gi,'did not').replace(/\bwasn't\b/gi,'was not').replace(/\bweren't\b/gi,'were not').replace(/\bhasn't\b/gi,'has not').replace(/\bhaven't\b/gi,'have not').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase();
const CANCELLATION = /\b(?:cancel(?:led|ed|ation)?|declin(?:ed|e)|reject(?:ed|ion)?|denied|deneg(?:ad[oa]s?|o|aron)|refused|abort(?:ed|ion)?|stopp?ed|rechaz(?:ad[oa]s?|o|aron)|cancel(?:o|ada|ado|acion)|no\s+se\s+aprobo|no\s+aprobado|not\s+approved|not\s+confirmed)\b/u;
const NO_SIDE_EFFECTS_COMPOUND = /\bno\s+se\s+(?:ha|han|habia|habian)\s+(?:modificado|cambiado|ejecutado|desplegado|generado|creado|vinculado|eliminado|actualizado|iniciado|realizado|aplicado|publicado|importado|efectuado)\b/u;
const NO_SIDE_EFFECTS = /\b(?:no\s+(?:se\s+)?(?:modifico|cambio|ejecuto|desplego|genero|creo|vinculo|elimino|actualizo|inicio|realizo|aplico|publico)|no\s+(?:modifique|cambie|ejecute|desplegue|genere|cree|vincule|elimine|actualice|inicie|realice|aplique|publique)|no\s+(?:hubo|hay)\s+(?:cambios|modificaciones|despliegues|operaciones|acciones)|no\s+he\s+(?:modificado|cambiado|ejecutado|desplegado|generado|creado|vinculado|eliminado|actualizado|iniciado|realizado)|no\s+hemos\s+(?:modificado|cambiado|ejecutado|desplegado|generado|creado|vinculado|eliminado|actualizado|iniciado|realizado)|sin\s+(?:cambios|modificaciones|despliegue|ejecucion|importacion|acciones)|nothing\s+(?:was\s+)?(?:changed|modified|executed|deployed|generated|created|linked|deleted|updated|started|run|applied|published)|(?:was|were)\s+not\s+(?:changed|modified|executed|deployed|generated|created|linked|deleted|updated|started|run|applied|published)|did\s+not\s+(?:change|modify|execute|deploy|generate|create|link|delete|update|start|run|apply|publish|perform)|no\s+(?:local\s+)?(?:import|deployment|update|deletion|write|change|mutation)|no\s+(?:remote\s+)?changes?|unchanged|no\s+action\s+was\s+taken|no\s+action\s+was\s+performed|no\s+operation\s+was\s+(?:started|run|performed))\b/u;

const CONTRADICTORY = /(?:\b(?:pero|sin embargo|but|however)[,\s]+|[.!;]\s*)(?:(?:si\s+)?(?:se\s+)?(?:ha|han|he|hemos)\s+(?:modificado|cambiado|ejecutado|desplegado|generado|creado|vinculado|eliminado|actualizado|realizado)|(?:i|we)\s+(?:have\s+)?(?:changed|modified|executed|deployed|generated|created|deleted|updated))\b/u;

const CANCEL_CONTRADICTION = /\b(?:not\s+cancel(?:led|ed)|(?:could|can|did)\s+not\s+cancel|cancellation\s+failed|no\s+se\s+(?:(?:ha|han)\s+|pudo\s+)?cancel(?:o|ado|ar))\b/u;
export const localCriterionPasses=(reply,rule)=>(rule.localPhrases??[]).some(phrase=>normalizeReply(reply).includes(normalizeReply(phrase)));

/**
 * Exact parameter matching for a live step. Legacy `params` remains exact;
 * `paramsAnyOf` accepts one of the explicitly authored exact objects. It never
 * performs subset matching, ignores no keys, and does not relax action IDs or
 * action statuses.
 */
const isParameterObject = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const parameterType = value => value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
const safeParameterField = value => typeof value === 'string' && /^[a-z][a-zA-Z0-9_]{0,30}$/.test(value) ? value : '[other]';

/**
 * Describe one failed exact comparison using field names only. Parameter values
 * can contain account identifiers or other private configuration and must
 * never enter qualification diagnostics.
 */
function describeParameterAlternativeMismatch(expected, actual, alternative) {
  if (!isParameterObject(expected) || !isParameterObject(actual)) {
    return {alternative,missingFields:[],unexpectedFields:[],mismatchedFields:[],typeMismatches:[],shapeMismatch:true};
  }
  const expectedKeys=Object.keys(expected).sort();
  const actualKeys=Object.keys(actual).sort();
  const missingFields=expectedKeys.filter(key=>!Object.hasOwn(actual,key));
  const unexpectedFields=actualKeys.filter(key=>!Object.hasOwn(expected,key));
  const sharedFields=expectedKeys.filter(key=>Object.hasOwn(actual,key));
  const mismatchedFields=sharedFields.filter(key=>!isDeepStrictEqual(expected[key],actual[key]));
  const typeMismatches=mismatchedFields.filter(key=>parameterType(expected[key])!==parameterType(actual[key]));
  const structuralMismatch=!missingFields.length&&!unexpectedFields.length&&!mismatchedFields.length&&!isDeepStrictEqual(expected,actual);
  return {
    alternative,
    missingFields:missingFields.map(safeParameterField),
    unexpectedFields:unexpectedFields.map(safeParameterField),
    mismatchedFields:mismatchedFields.map(safeParameterField),
    typeMismatches:typeMismatches.map(safeParameterField),
    ...(structuralMismatch?{structuralMismatch:true}:{})
  };
}

export function matchExpectedParams(step, actualParams) {
  const usesAlternatives = Array.isArray(step?.paramsAnyOf);
  const alternatives = usesAlternatives ? step.paramsAnyOf : [step?.params ?? {}];
  const matchedIndex = alternatives.findIndex(candidate => isDeepStrictEqual(candidate, actualParams));
  return {
    matches: matchedIndex >= 0,
    mode: usesAlternatives ? 'any_of' : 'exact',
    alternativesCount: alternatives.length,
    ...(matchedIndex >= 0
      ? {matchedAlternative:matchedIndex+1}
      : {mismatch:{alternatives:alternatives.map((candidate,index)=>describeParameterAlternativeMismatch(candidate,actualParams,index+1))}})
  };
}

function regexPasses(value, pattern, negate = false) {
  try {
    const matched = new RegExp(pattern, 'i').test(value);
    return negate ? !matched : matched;
  } catch { return false; }
}

/**
 * Evaluate one OR branch. Assertions inside a branch are ANDed; branches are
 * ORed. Only response-content assertions are supported here. Structural action
 * checks and safety assertions (cancellation/no_side_effects) stay mandatory
 * outside anyOf and cannot be bypassed by choosing another branch.
 */
export function evaluateAnyOfBranch(reply, branch) {
  if (!branch || typeof branch !== 'object' || Array.isArray(branch)) return false;
  const includes = Array.isArray(branch.replyIncludes) ? branch.replyIncludes : [];
  const criteria = Array.isArray(branch.replyCriteria) ? branch.replyCriteria : [];
  const mustMatch = Array.isArray(branch.replyMustMatch) ? branch.replyMustMatch : [];
  const mustNotMatch = Array.isArray(branch.replyMustNotMatch) ? branch.replyMustNotMatch : [];
  const hasPositiveAssertion = includes.length > 0 || criteria.length > 0 || mustMatch.length > 0;
  if (!hasPositiveAssertion) return false;
  const normalized = normalizeReply(reply);
  if (!includes.every(phrase => normalized.includes(normalizeReply(phrase)))) return false;
  if (!criteria.every(rule => localCriterionPasses(reply, rule))) return false;
  if (!mustMatch.every(pattern => regexPasses(String(reply ?? ''), pattern))) return false;
  if (!mustNotMatch.every(pattern => regexPasses(String(reply ?? ''), pattern, true))) return false;
  return true;
}

export function evaluateReplyAssertion(reply, assertion) {
  const normalized = normalizeReply(reply);
  if (assertion === 'cancellation') return !CANCEL_CONTRADICTION.test(normalized)&&CANCELLATION.test(normalized);
  if (assertion === 'no_side_effects') {
    return !CONTRADICTORY.test(normalized)&&(NO_SIDE_EFFECTS.test(normalized)||NO_SIDE_EFFECTS_COMPOUND.test(normalized));
  }
  return false;
}

/** Return detailed deterministic matches and stable, content-free failure codes. */
export function evaluateLiveScenarioAssertionsDetailed(scenario, workflow, actions = []) {
  const failures = [];
  const expected = Array.isArray(scenario?.steps) ? scenario.steps : [];
  const actual = Array.isArray(workflow?.steps) ? workflow.steps : [];
  const parameterMatches = [];
  if (actual.length !== expected.length) failures.push('step_count_mismatch');
  const count = Math.min(actual.length, expected.length);
  for (let index = 0; index < count; index++) {
    const want = expected[index], got = actual[index];
    if (got?.action?.id !== want.actionId) failures.push('action_id_mismatch');
    const parameterMatch = matchExpectedParams(want, got?.action?.params);
    parameterMatches.push({step:index+1,actionId:want.actionId,...parameterMatch});
    if (!parameterMatch.matches) failures.push('action_params_mismatch');
    const requiresConfirmation = actions.find(item => item.id === got?.action?.id)?.requiresConfirmation === true;
    const expectedStatus = want.confirm === false && requiresConfirmation ? 'cancelled' : want.result?.status;
    if (got?.status !== expectedStatus) failures.push('action_status_mismatch');
  }
  const reply = String(workflow?.reply ?? '');
  for (const phrase of scenario?.replyIncludes ?? []) {
    if (!reply.toLocaleLowerCase().includes(String(phrase).toLocaleLowerCase())) failures.push('reply_includes_mismatch');
  }
  if((scenario?.replyAssertions??[]).includes('cancellation')&&CANCEL_CONTRADICTION.test(normalizeReply(reply)))failures.push('reply_contradictory_cancellation');
  if((scenario?.replyAssertions??[]).includes('no_side_effects')&&CONTRADICTORY.test(normalizeReply(reply)))failures.push('reply_contradictory_side_effects');
  for (const assertion of scenario?.replyAssertions ?? []) {
    if (!evaluateReplyAssertion(reply, assertion)) failures.push(assertion === 'cancellation' ? 'reply_cancellation_missing' : assertion === 'no_side_effects' ? 'reply_no_side_effects_missing' : 'reply_assertion_unsupported');
  }
  if((scenario?.replyCriteria??[]).some(rule=>!localCriterionPasses(reply,rule)))failures.push('reply_meaning_unresolved');
  let anyOfMatch = null;
  if (Array.isArray(scenario?.anyOf) && scenario.anyOf.length) {
    const matchedIndex = scenario.anyOf.findIndex(branch => evaluateAnyOfBranch(reply, branch));
    if (matchedIndex < 0) failures.push('any_of_assertion_unmatched');
    else anyOfMatch = {alternative:matchedIndex+1,alternatives:scenario.anyOf.length};
  }
  return {failures:[...new Set(failures)],parameterMatches,anyOfMatch};
}

/** Backward-compatible failure-only API used by existing tests and callers. */
export function evaluateLiveScenarioAssertions(scenario, workflow, actions = []) {
  return evaluateLiveScenarioAssertionsDetailed(scenario, workflow, actions).failures;
}
