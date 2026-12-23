const RESUMABLE_PROVIDER_CODES = new Set([
  'provider_timeout',
  'provider_upstream_unavailable',
  'provider_unavailable',
  'provider_rate_limit_retry_exhausted',
  'provider_quota_exhausted',
  'request_budget_exhausted',
  'provider_auth_failed'
]);

/**
 * Classify an interruption independently from completed scenario outcomes.
 * A terminal FAIL/INCONCLUSIVE remains part of the qualification result, but
 * must not prevent the operator from resuming the scenarios that remain.
 */
export function classifyLiveInterruption(error) {
  const cancelled = error?.code === 'cancelled';
  const infrastructure = ['provider','scheduler'].includes(error?.source);
  const resumeEligible = cancelled || infrastructure;
  const retryable = !cancelled && infrastructure && RESUMABLE_PROVIDER_CODES.has(error?.code);
  return {
    status: cancelled ? 'CANCELLED' : resumeEligible ? 'INTERRUPTED' : 'ERROR',
    cancelled,
    resumeEligible,
    retryable,
    reason: retryable ? 'provider_outage' : cancelled ? 'operator_cancelled' : resumeEligible ? 'infrastructure_interruption' : 'qualification_failure'
  };
}

/** Preserve structured chat errors instead of converting model failures into provider outages. */
export function preserveLiveRequestError(error, schedulerFailure = null) {
  if (schedulerFailure && typeof schedulerFailure === 'object' && typeof schedulerFailure.code === 'string') {
    return Object.assign(schedulerFailure,{source:schedulerFailure.source??'provider'});
  }
  if (error && typeof error === 'object' && typeof error.code === 'string') {
    return Object.assign(error,{source:error.source??'provider'});
  }
  return Object.assign(new Error('Local runtime or provider transport failed.'),{
    code:'local_runtime_failure',source:'runtime',cause:error
  });
}


const TRANSIENT_PROVIDER_RETRY_DELAYS_MS = Object.freeze([1_500,4_000]);
const TRANSIENT_PROVIDER_CODES = new Set(['provider_timeout','provider_upstream_unavailable','provider_unavailable']);

/** Retry only transient transport/availability failures; quota and configuration errors use their own policies. */
export function transientProviderRetry(errorCode, completedRetries = 0) {
  if (!TRANSIENT_PROVIDER_CODES.has(errorCode) || !Number.isSafeInteger(completedRetries) ||
      completedRetries < 0 || completedRetries >= TRANSIENT_PROVIDER_RETRY_DELAYS_MS.length) return null;
  return {retryAttempt:completedRetries+1,maxRetries:TRANSIENT_PROVIDER_RETRY_DELAYS_MS.length,
    waitMs:TRANSIENT_PROVIDER_RETRY_DELAYS_MS[completedRetries],errorCode};
}

const MODEL_RESPONSE_RETRY_DELAY_MS = 1_500;

/** A malformed model completion is not a scenario-quality FAIL. After the
 * Worker has exhausted its schema-repair/fallback path, retry the same
 * side-effect-free qualification chat request once. */
export function modelResponseRetry(errorCode, completedRetries = 0) {
  if (!['provider_invalid_response','provider_empty_response'].includes(errorCode) || !Number.isSafeInteger(completedRetries) || completedRetries !== 0) return null;
  return {retryAttempt:1,maxRetries:1,waitMs:MODEL_RESPONSE_RETRY_DELAY_MS,errorCode};
}

/**
 * Retry provider transport failures and one invalid model completion without
 * consuming scenario-quality attempts. The caller owns pacing, accounting,
 * cancellation and diagnostics; this helper only decides whether to repeat
 * the exact same side-effect-free Worker chat request.
 */
export async function runWithLiveProviderRetries(send, {wait = async () => {}, onRetry = () => {}} = {}) {
  if (typeof send !== 'function') throw new TypeError('A Live AI chat request callback is required.');
  if (typeof wait !== 'function' || typeof onRetry !== 'function') throw new TypeError('Live AI retry callbacks must be functions.');
  let transportRetries = 0;
  let responseRetries = 0;
  for (;;) {
    let result;
    try {
      result = await send();
    } catch (error) {
      const transport = transientProviderRetry(error?.code, transportRetries);
      const response = transport ? null : modelResponseRetry(error?.code, responseRetries);
      const retry = transport ? {...transport,retryKind:'transport'} : response ? {...response,retryKind:'model_response'} : null;
      if (!retry) throw error;
      if (retry.retryKind === 'transport') transportRetries = retry.retryAttempt;
      else responseRetries = retry.retryAttempt;
      try { onRetry(retry, {error}); } catch { /* Diagnostics cannot change retry behavior. */ }
      await wait(retry);
      continue;
    }

    if (result?.httpStatus === 200) return result;
    const code = typeof result?.body?.error === 'string' ? result.body.error : 'provider_runtime_error';
    const transport = transientProviderRetry(code, transportRetries);
    const response = transport ? null : modelResponseRetry(code, responseRetries);
    const retry = transport ? {...transport,retryKind:'transport'} : response ? {...response,retryKind:'model_response'} : null;
    if (!retry) return result;
    if (retry.retryKind === 'transport') transportRetries = retry.retryAttempt;
    else responseRetries = retry.retryAttempt;
    try { onRetry(retry, {result}); } catch { /* Diagnostics cannot change retry behavior. */ }
    await wait(retry);
  }
}
