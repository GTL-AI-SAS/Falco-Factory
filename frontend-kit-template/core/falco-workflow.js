// Only a host confirmation callback can approve execution. A change in the
// exact proposal, request ID or local operation context invalidates approval.
function canonicalize(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(canonicalize);
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw new Error('Confirmation context must contain plain data.');
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalize(value[key])]));
}

function confirmationReason(value) {
  return typeof value === 'string' && /^[a-z][a-z0-9_]{1,47}$/.test(value) ? value : 'confirmation_invalid';
}

/**
 * Detailed, fail-closed confirmation gate. The reason is diagnostic metadata;
 * it never grants permission. The original request ID and proposal are bound
 * to a stable serialization of the local target context.
 */
export async function confirmBoundActionDetailed({ action, requestId, getContext = () => null, confirm,
  maxAgeMs = 120000, now = () => Date.now() } = {}) {
  if (!action || typeof action.id !== 'string' || typeof requestId !== 'string' || typeof confirm !== 'function' ||
      !Number.isInteger(maxAgeMs) || maxAgeMs < 1 || maxAgeMs > 600000 || typeof now !== 'function') {
    return { approved:false, reason:'confirmation_invalid' };
  }
  const startedAt = now();
  const snapshot = () => JSON.stringify(canonicalize([requestId, action, getContext(action)]));
  let before;
  try { before = snapshot(); }
  catch { return { approved:false, reason:'context_unavailable_before' }; }

  let response;
  try { response = await confirm(action); }
  catch { return { approved:false, reason:'confirmation_error' }; }

  if (response !== true && !(response && typeof response === 'object' && response.approved === true)) {
    const reason = response && typeof response === 'object' && response.approved === false
      ? confirmationReason(response.reason) : 'user_declined';
    return { approved:false, reason };
  }
  if (now() - startedAt > maxAgeMs) return { approved:false, reason:'confirmation_expired' };

  let after;
  try { after = snapshot(); }
  catch { return { approved:false, reason:'context_unavailable_after' }; }
  if (before !== after) return { approved:false, reason:'context_changed' };
  return { approved:true, reason:'approved' };
}

// Backwards-compatible boolean API for existing integrations.
export async function confirmBoundAction(options) {
  return (await confirmBoundActionDetailed(options)).approved;
}

/**
 * Sequential, bounded action-result orchestration.
 *
 * A continuation/model error is deliberately NOT an abandonment. The host
 * action has already run; the client must retain its immutable result so the
 * model continuation can be retried without invoking the host handler again.
 * `initialResult`/`previousResults` resume that continuation after a user retry.
 * `initialSteps` counts completed actions before `initialResult`; the result itself
 * is counted only after its continuation succeeds.
 */
export async function runSequentialActionWorkflow({
  action, requestId, initialResult = null, previousResults = [], initialSteps,
  execute, complete, abandon = async () => {}, maxSteps = 5, onStep = () => {}
} = {}) {
  if ((!initialResult && (!action || typeof action.id !== 'string' || typeof requestId !== 'string')) ||
      (initialResult && (!initialResult.action || typeof initialResult.action.id !== 'string' || typeof initialResult.requestId !== 'string'))) {
    throw new Error('A validated initial action or action result is required.');
  }
  if (typeof execute !== 'function' || typeof complete !== 'function' || typeof abandon !== 'function') throw new Error('Workflow callbacks are required.');
  if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 5) throw new Error('maxSteps must be between 1 and 5.');
  if (!Array.isArray(previousResults) || previousResults.length > 5) throw new Error('Previous workflow results are invalid.');

  let currentAction = initialResult ? null : action;
  let currentRequestId = initialResult ? null : requestId;
  let currentResult = initialResult;
  let steps = Number.isInteger(initialSteps) ? initialSteps : previousResults.length;
  const results = [...previousResults];
  const completed = new Set(), requestIds = new Set();
  const signature = value => JSON.stringify([value.id, Object.entries(value.params ?? {}).sort(([a],[b]) => a.localeCompare(b))]);
  for (const result of results) {
    if (!result?.action || typeof result.requestId !== 'string') continue;
    requestIds.add(result.requestId);
    if (result.status === 'success') completed.add(signature(result.action));
  }
  if (currentResult && !results.some(item => item.requestId === currentResult.requestId)) results.push(currentResult);

  while (currentAction || currentResult) {
    if (!currentResult) {
      if (steps >= maxSteps) {
        await abandon();
        return { status: 'limit', steps, results };
      }
      if (completed.has(signature(currentAction)) || requestIds.has(currentRequestId)) {
        await abandon();
        return { status: 'repeated_action', steps, results };
      }
      requestIds.add(currentRequestId);
      onStep({ phase: 'execute', step: steps + 1, action: currentAction, requestId:currentRequestId });
      let execution;
      try { execution = await execute(currentAction, currentRequestId, steps); }
      catch (error) {
        await abandon();
        return { status: 'execution_error', error, steps, results };
      }
      if (execution?.stop) {
        await abandon();
        return { status: 'aborted', steps, results };
      }
      if (!execution?.result) {
        await abandon();
        return { status: 'missing_result', steps, results };
      }
      if (!['success', 'error', 'cancelled', 'unknown'].includes(execution.result.status)) {
        await abandon();
        return { status: 'invalid_result', steps, results };
      }
      if (execution.result.requestId !== currentRequestId || !execution.result.action || signature(execution.result.action) !== signature(currentAction)) {
        await abandon();
        return { status:'invalid_result', steps, results };
      }
      currentResult = execution.result;
      if (currentResult.status === 'success') completed.add(signature(currentAction));
      results.push(currentResult);
      onStep({ phase: 'result', step: steps + 1, action: currentAction, requestId:currentRequestId, result: currentResult });
    }

    if (currentResult.status === 'cancelled') {
      await abandon(currentResult);
      return {status:'stopped',reply:currentResult.message || 'Action cancelled; no action was executed.',steps:steps+1,results};
    }

    let response;
    try {
      response = await complete(currentResult, steps);
    } catch (error) {
      // Only terminal client-side guards discard the pending proposal. Network,
      // provider and validation errors keep the result available for continuation retry.
      if (error?.code === 'workflow_limit' || error?.code === 'repeated_action') {
        await abandon(currentResult);
        return { status: error.code === 'workflow_limit' ? 'limit' : 'repeated_action',
          error, steps: steps + 1, results };
      }
      return { status: 'completion_error', error, steps: steps + 1, results,
        retryable: error?.retryable === true };
    }

    steps++;
    const completedResult = currentResult;
    currentResult = null;
    if (completedResult.status !== 'success') {
      return { status: 'stopped', reply: response?.reply ?? '', steps, results };
    }
    if (response?.action && response?.actionRequestId) {
      currentAction = response.action;
      currentRequestId = response.actionRequestId;
      continue;
    }
    if (response?.action && !response?.actionRequestId) {
      return { status: 'unvalidated_next_action', reply: response.reply ?? '', steps, results };
    }
    return { status: 'complete', reply: response?.reply ?? '', steps, results };
  }
  return { status: 'complete', reply: '', steps, results };
}
