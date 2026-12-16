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


const TRANSIENT_PROVIDER_RETRY_DELAYS_MS = Object.freeze([1_500,4_000]);
const TRANSIENT_PROVIDER_CODES = new Set(['provider_timeout','provider_upstream_unavailable','provider_unavailable']);

/** Retry only transient transport/availability failures; quota and configuration errors use their own policies. */
export function transientProviderRetry(errorCode, completedRetries = 0) {
  if (!TRANSIENT_PROVIDER_CODES.has(errorCode) || !Number.isSafeInteger(completedRetries) ||
      completedRetries < 0 || completedRetries >= TRANSIENT_PROVIDER_RETRY_DELAYS_MS.length) return null;
  return {retryAttempt:completedRetries+1,maxRetries:TRANSIENT_PROVIDER_RETRY_DELAYS_MS.length,
    waitMs:TRANSIENT_PROVIDER_RETRY_DELAYS_MS[completedRetries],errorCode};
}
