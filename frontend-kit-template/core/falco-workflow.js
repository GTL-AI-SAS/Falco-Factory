// Only a host confirmation callback can approve execution. A change in the
// exact proposal, request ID or local operation context invalidates approval.
export async function confirmBoundAction({action, requestId, getContext = () => null, confirm}) {
  const snapshot = () => JSON.stringify([requestId, action, getContext(action)]);
  let before;
  try { before = snapshot(); } catch { return false; }
  if (await confirm(action) !== true) return false;
  try { return before === snapshot(); } catch { return false; }
}

/** Sequential, bounded action-result orchestration. This module never executes a handler itself. */
export async function runSequentialActionWorkflow({ action, requestId, execute, complete, abandon = async () => {}, maxSteps = 5, onStep = () => {} } = {}) {
  if (!action || typeof action.id !== 'string' || typeof requestId !== 'string') throw new Error('A validated initial action and request ID are required.');
  if (typeof execute !== 'function' || typeof complete !== 'function' || typeof abandon !== 'function') throw new Error('Workflow callbacks are required.');
  if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 5) throw new Error('maxSteps must be between 1 and 5.');
  let currentAction = action;
  let currentRequestId = requestId;
  let steps = 0;
  const results = [];
  const completed = new Set(), requestIds = new Set();
  const signature = action => JSON.stringify([action.id, Object.entries(action.params ?? {}).sort(([a],[b]) => a.localeCompare(b))]);
  while (currentAction && currentRequestId) {
    if (steps >= maxSteps) {
      await abandon();
      return { status: 'limit', steps, results };
    }
    if (completed.has(signature(currentAction)) || requestIds.has(currentRequestId)) {
      await abandon();
      return { status: 'repeated_action', steps, results };
    }
    requestIds.add(currentRequestId);
    onStep({ phase: 'execute', step: steps + 1, action: currentAction });
    let execution;
    try { execution = await execute(currentAction, currentRequestId, steps); }
    catch (error) { await abandon(); return { status: 'execution_error', error, steps, results }; }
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
    if (execution.result.status === 'success') completed.add(signature(currentAction));
    results.push(execution.result);
    onStep({ phase: 'result', step: steps + 1, action: currentAction, result: execution.result });
    let response;
    try { response = await complete(execution.result, steps); }
    catch (error) {
      await abandon(execution.result);
      if (error?.code === 'workflow_limit') return { status: 'limit', error, steps: steps + 1, results };
      if (error?.code === 'repeated_action') return { status: 'repeated_action', error, steps: steps + 1, results };
      return { status: 'completion_error', error, steps: steps + 1, results };
    }
    steps++;
    if (execution.result.status !== 'success') return { status: 'stopped', reply: response?.reply ?? '', steps, results };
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
