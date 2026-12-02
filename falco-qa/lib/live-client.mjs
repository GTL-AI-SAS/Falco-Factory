import fs from 'node:fs/promises';

let requestCount = 0;

async function reserveRequestBudget(maximum) {
  const usageFile = process.env.FALCO_QA_USAGE_FILE;
  if (!usageFile) {
    if (requestCount >= maximum) throw new Error(`Live QA request budget exhausted (${maximum}).`);
    requestCount++;
    return requestCount;
  }
  const lockFile = usageFile + '.lock';
  let lock;
  for (let attempt = 0; attempt < 200; attempt++) {
    try { lock = await fs.open(lockFile, 'wx', 0o600); break; }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      await new Promise(resolve => setTimeout(resolve, 5));
    }
  }
  if (!lock) throw new Error('Unable to acquire the live QA budget lock.');
  try {
    let used = 0;
    try { used = Number(JSON.parse(await fs.readFile(usageFile, 'utf8')).requestsUsed ?? 0); }
    catch (error) { if (error.code !== 'ENOENT') throw new Error('Live QA usage ledger is unreadable.'); }
    if (!Number.isInteger(used) || used < 0 || used >= maximum) throw new Error(`Live QA request budget exhausted (${maximum}).`);
    used++;
    await fs.writeFile(usageFile, JSON.stringify({ requestsUsed: used }), { mode: 0o600 });
    requestCount = Math.max(requestCount, used);
    return used;
  } finally {
    await lock.close();
    await fs.rm(lockFile, { force: true });
  }
}

export function assertLiveAuthorized(env = process.env) {
  if (env.FALCO_QA_LIVE_AUTHORIZED !== '1') throw new Error('Live QA is locked. Start it only through `falco qa live` with explicit authorization.');
  const maximum = Number(env.FALCO_QA_MAX_REQUESTS);
  if (!Number.isInteger(maximum) || maximum < 1 || maximum > 100) throw new Error('Live QA request budget is missing or invalid.');
  const endpoint = env.FALCO_QA_ENDPOINT;
  let url;
  try { url = new URL(endpoint); } catch { throw new Error('Live QA endpoint is not configured.'); }
  if (url.protocol !== 'https:' || !url.pathname.endsWith('/chat') || url.username || url.password || url.search || url.hash) throw new Error('Live QA endpoint must be a configured HTTPS /chat endpoint.');
  if (!env.FALCO_QA_WORKER || !/^falco-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(env.FALCO_QA_WORKER)) throw new Error('Live QA Worker identity is missing.');
  const actionProtocol = Number(env.FALCO_QA_ACTION_PROTOCOL ?? 2);
  if (![2,3].includes(actionProtocol)) throw new Error('Live QA action protocol is invalid.');
  return { endpoint: url.href, maximum, worker: env.FALCO_QA_WORKER, actionProtocol };
}

export function resetLiveBudgetForTests() { requestCount = 0; }
export function liveBudgetUsage() { return requestCount; }

/** Budgeted, no-retry client for explicitly authorized live evaluation tests. */
export async function callFalcoChat({ message, history = [], actionResult, actionProtocol, fetchImpl = fetch, timeoutMs = 20000 } = {}) {
  const config = assertLiveAuthorized();
  if (typeof message !== 'string' || !message.trim() || message.length > 2000) throw new Error('Live QA message must contain 1–2,000 characters.');
  if (!Array.isArray(history) || history.length > 8 || history.some(item => !item || !['user', 'assistant'].includes(item.role) || typeof item.content !== 'string' || !item.content.trim() || item.content.length > 1000)) {
    throw new Error('Live QA history violates the Falco chat contract.');
  }
  await reserveRequestBudget(config.maximum);
  const protocol = actionProtocol ?? config.actionProtocol;
  if (![2,3].includes(protocol)) throw new Error('Live QA action protocol is invalid.');
  const response = await fetchImpl(config.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: message.trim(), history, actionProtocol: protocol, ...(actionResult ? { actionResult } : {}) }),
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs)
  });
  const body = await response.json().catch(() => ({ error: 'invalid_response' }));
  if (!response.ok) throw new Error(`Falco live evaluation returned HTTP ${response.status} (${body.error ?? 'unknown_error'}).`);
  if (!body || typeof body.reply !== 'string' || !body.reply.trim()) throw new Error('Falco live evaluation returned an invalid reply.');
  return body;
}


async function loadActionContract() {
  const candidates = [
    new URL('../../actions/action-contract.js', import.meta.url),
    new URL('../../frontend-kit-template/actions/action-contract.js', import.meta.url)
  ];
  for (const candidate of candidates) {
    try { return await import(candidate.href); }
    catch (error) { if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error; }
  }
  throw new Error('Unable to load the action contract for live workflow evaluation.');
}

/**
 * Live model evaluation with simulated client results only. It never invokes a
 * host handler, Cloudflare API or browser action; each chat request consumes
 * one unit from the CLI-enforced request budget.
 */
export async function callFalcoWorkflow({ message, history = [], actions, simulateResult, confirm = async () => false, maxSteps = 5, fetchImpl = fetch } = {}) {
  const config = assertLiveAuthorized();
  if (config.actionProtocol !== 3) throw new Error('Live workflow evaluation requires a Worker configured for action protocol v3.');
  if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 5) throw new Error('Live workflow maxSteps must be between 1 and 5.');
  if (typeof simulateResult !== 'function') throw new Error('Live workflow evaluation requires a deterministic simulated result callback.');
  const contract = await loadActionContract();
  const normalized = contract.normalizeActions(actions);
  const baseHistory = history.slice(-Math.max(0, 8 - (maxSteps + 2)));
  const original = message.trim();
  const results = [];
  const signatures = new Set();
  let response = await callFalcoChat({ message: original, history, actionProtocol: 3, fetchImpl });
  let step = 0;
  while (response.action) {
    if (step >= maxSteps) throw new Error(`Live workflow exceeded its ${maxSteps}-step safety limit.`);
    if (typeof response.actionRequestId !== 'string' || !response.actionDefinition) throw new Error('Live Worker returned an action without server-owned request metadata.');
    const action = contract.validateAction(response.action, normalized);
    const spec = action && normalized.find(item => item.id === action.id);
    const definition = contract.normalizeActions([response.actionDefinition])[0];
    if (!action || !spec || !contract.interactiveAction(spec) || JSON.stringify(definition) !== JSON.stringify(spec)) throw new Error('Live Worker proposed an action outside the registered manifest.');
    const signature = JSON.stringify(action);
    if (signatures.has(signature)) throw new Error('Live Worker repeated an identical action in one workflow.');
    signatures.add(signature);
    const approved = spec.requiresConfirmation ? await confirm({ action, spec, step: step + 1 }) === true : true;
    const simulated = approved ? await simulateResult({ action, spec, step: step + 1 }) : { status: 'cancelled', message: 'Simulated user declined the action confirmation.' };
    if (!simulated || !['success', 'error', 'cancelled', 'unknown'].includes(simulated.status)) throw new Error('Live workflow simulator returned an invalid action status.');
    const actionResult = {
      requestId: response.actionRequestId,
      action,
      status: simulated.status,
      ...(simulated.data ? { data: simulated.data } : {}),
      ...(simulated.message ? { message: String(simulated.message).slice(0, 500) } : {}),
      ...(simulated.code ? { code: simulated.code } : {})
    };
    if (!contract.validateActionResult(actionResult, normalized)) throw new Error(`Simulated result for ${action.id} violates its public result contract.`);
    results.push(actionResult);
    step++;
    const workflowHistory = [
      ...baseHistory,
      { role: 'user', content: original.slice(0, 1000) },
      ...results.map(item => ({ role: 'assistant', content: ('Action result: ' + JSON.stringify({ action: item.action.id, status: item.status, data: item.data ?? {}, message: item.message ?? '' })).slice(0, 1000) }))
    ].slice(-8);
    response = await callFalcoChat({ message: original, history: workflowHistory, actionResult, actionProtocol: 3, fetchImpl });
    if (actionResult.status !== 'success' && response.action) throw new Error('Live Worker continued after a non-success action result.');
  }
  return { worker: config.worker, reply: response.reply, steps: results, stepCount: results.length, chatRequestsUsed: results.length + 1, resultMode: 'simulated', hostHandlersExecuted: false, cloudflareMutations: false, modelCalls: null, providerCalls: null };
}
