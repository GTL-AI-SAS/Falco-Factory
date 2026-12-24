/**
 * Bounded retry policy for flaky Live AI scenarios.
 *
 * A clean first-pass PASS is accepted immediately. After a first FAIL, the
 * scenario gets attempt 2. A second FAIL is terminal; a second PASS earns one
 * final confirmation attempt, which must also PASS for the scenario to pass.
 * Infrastructure/provider interruptions are handled by the run checkpoint,
 * never by this scenario-quality retry policy.
 */
export const MAX_SCENARIO_ATTEMPTS = 3;
const SCENARIO_ID = /^[A-Z0-9][A-Z0-9_-]{0,99}$/i;
const DIAGNOSTIC_CATEGORIES = new Set(['infrastructure','configuration','reasoning','response_quality','evaluation']);
const ASSERTION_CODES = new Set([
  'step_count_mismatch','action_id_mismatch','action_params_mismatch','action_status_mismatch',
  'reply_includes_mismatch','reply_cancellation_missing','reply_no_side_effects_missing',
  'reply_assertion_unsupported','unexpected_action','continued_after_cancelled_action',
  'reply_meaning_unresolved','reply_contradictory_side_effects','reply_contradictory_cancellation','any_of_assertion_unmatched'
]);

function normalizeAttempt(item, expectedAttempt) {
  if (!item || typeof item !== 'object' || Array.isArray(item) || item.attempt !== expectedAttempt || !['FAIL','PASS'].includes(item.status)) return null;
  const normalized = {attempt:expectedAttempt,status:item.status};
  if (item.evaluationMethod === 'deterministic' || item.evaluationMethod === 'ai') normalized.evaluationMethod = item.evaluationMethod;
  if (DIAGNOSTIC_CATEGORIES.has(item.diagnosticCategory)) normalized.diagnosticCategory = item.diagnosticCategory;
  if (typeof item.diagnosticStage === 'string' && /^[a-z0-9_-]{1,60}$/i.test(item.diagnosticStage)) normalized.diagnosticStage = item.diagnosticStage;
  if (typeof item.errorCode === 'string' && /^[a-z][a-z0-9_-]{1,79}$/i.test(item.errorCode)) normalized.errorCode = item.errorCode;
  if (Array.isArray(item.assertionFailures)) normalized.assertionFailures = [...new Set(item.assertionFailures.filter(code => ASSERTION_CODES.has(code)))].slice(0,10);
  return normalized;
}

export function isValidScenarioRetryState(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      typeof value.caseId !== 'string' || !SCENARIO_ID.test(value.caseId) ||
      !Number.isSafeInteger(value.repeat) || value.repeat < 1 || value.repeat > 5 ||
      !Number.isSafeInteger(value.nextAttempt) || ![2,3].includes(value.nextAttempt) ||
      !Array.isArray(value.attempts) || value.attempts.length !== value.nextAttempt - 1) return false;
  const attempts = value.attempts.map((item,index) => normalizeAttempt(item,index+1));
  if (attempts.some(item => !item)) return false;
  if (value.nextAttempt === 2) return attempts[0].status === 'FAIL';
  return attempts[0].status === 'FAIL' && attempts[1].status === 'PASS';
}

/** Add one completed attempt and decide whether the scenario is done or needs another attempt. */
export function advanceScenarioAttempt({caseId,repeat,attempts=[],attempt,status,evaluationMethod,diagnosticCategory,diagnosticStage,errorCode,assertionFailures} = {}) {
  if (typeof caseId !== 'string' || !SCENARIO_ID.test(caseId) || !Number.isSafeInteger(repeat) || repeat < 1 || repeat > 5 ||
      !Number.isSafeInteger(attempt) || attempt < 1 || attempt > MAX_SCENARIO_ATTEMPTS || !['PASS','FAIL','INCONCLUSIVE'].includes(status) || !Array.isArray(attempts)) {
    throw new Error('Invalid Live AI scenario retry transition.');
  }
  const previous = attempts.map((item,index) => normalizeAttempt(item,index+1));
  if (previous.some(item => !item) || previous.length !== attempt - 1) throw new Error('Live AI scenario retry history is inconsistent.');
  if (attempt === 1 && previous.length !== 0) throw new Error('First scenario attempt cannot have prior attempts.');
  if (attempt === 2 && previous[0]?.status !== 'FAIL') throw new Error('Second scenario attempt requires a first-attempt failure.');
  if (attempt === 3 && (previous[0]?.status !== 'FAIL' || previous[1]?.status !== 'PASS')) throw new Error('Third scenario attempt requires FAIL then PASS.');

  const current = status === 'INCONCLUSIVE' ? {attempt,status} : normalizeAttempt({
    attempt,status,evaluationMethod,diagnosticCategory,diagnosticStage,errorCode,assertionFailures
  },attempt);
  if (!current) throw new Error('Invalid Live AI scenario attempt result.');
  const history = [...previous,current];
  if (status === 'INCONCLUSIVE') return {decision:'inconclusive',attempts:history};
  if (attempt === 1 && status === 'PASS') return {decision:'passed',attempts:history,flakyRecovered:false};
  if (attempt === 1 && status === 'FAIL') return {decision:'retry',attempts:history,flakyRecovered:false,
    retryState:{caseId,repeat,attempts:history,nextAttempt:2},nextAttempt:2,reason:'first_attempt_failed'};
  if (attempt === 2 && status === 'FAIL') return {decision:'failed',attempts:history,flakyRecovered:false};
  if (attempt === 2 && status === 'PASS') return {decision:'retry',attempts:history,flakyRecovered:false,
    retryState:{caseId,repeat,attempts:history,nextAttempt:3},nextAttempt:3,reason:'second_attempt_passed_needs_confirmation'};
  return status === 'PASS'
    ? {decision:'passed',attempts:history,flakyRecovered:true}
    : {decision:'failed',attempts:history,flakyRecovered:false};
}
