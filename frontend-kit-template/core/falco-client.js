import { normalizeActions, validateAction, validateActionResult, requestIdValid, interactiveAction } from '../actions/action-contract.js';
/**
 * Falco transport — framework-independent, no DOM or styling.
 * Contract: POST {message, history:[{role,content}]} => {reply:string}.
 * Only an HTTPS Worker /chat URL belongs here. Never put AI API keys in browser code.
 * A UI may be completely replaced without changing this file.
 */
/** Friendly diagnostics only. Upstream raw content and credentials never reach the browser. */
export class FalcoError extends Error {
  constructor(code, message, status = 0, { requestId = null, providerStatus = null, retryable = false, retryAfterSeconds = null,
    providerDiagnostics = null, diagnostics = null } = {}) {
    super(message);
    this.name = 'FalcoError';
    this.code = code;
    this.status = status;
    this.requestId = typeof requestId === 'string' && /^[0-9a-f-]{36}$/i.test(requestId) ? requestId : null;
    this.providerStatus = Number.isInteger(providerStatus) && providerStatus >= 100 && providerStatus <= 599 ? providerStatus : null;
    this.retryable = retryable === true;
    this.retryAfterSeconds = Number.isInteger(retryAfterSeconds) && retryAfterSeconds > 0 && retryAfterSeconds <= 120 ? retryAfterSeconds : null;
    this.providerDiagnostics = providerDiagnostics && typeof providerDiagnostics === 'object' ? providerDiagnostics : null;
    this.diagnostics = diagnostics && typeof diagnostics === 'object' ? diagnostics : null;
  }
}

const FRIENDLY = {
  maintenance: 'El asistente está temporalmente en mantenimiento.',
  budget_exhausted: 'El asistente alcanzó su límite de uso. Inténtalo más tarde.',
  provider_circuit_open: 'El proveedor de IA está temporalmente en pausa.',
  budget_unavailable: 'El asistente está temporalmente indisponible.',
  bot_verification_required: 'Completa la verificación del sitio para enviar tu mensaje.',
  rate_limited: 'Demasiadas solicitudes. Inténtalo de nuevo en un momento.',
  origin_not_allowed: 'Este sitio web no está autorizado a utilizar Falco.',
  invalid_chat_payload: 'Mensaje no válido. Prueba con uno más corto.',
  internal_error: 'Falco no pudo procesar esta solicitud.',
  provider_invalid_request: 'Gemini o el proveedor rechazó la configuración. Contacta al administrador del sitio.',
  provider_auth_failed: 'La configuración de acceso al proveedor necesita revisión.',
  provider_model_not_found: 'El modelo de IA configurado no está disponible.',
  provider_rate_limited: 'La cuota o el límite de uso del proveedor se ha alcanzado.',
  provider_not_configured: 'Falta configurar la clave privada del proveedor en Cloudflare.',
  provider_upstream_unavailable: 'El proveedor de IA no está disponible por el momento.',
  provider_unavailable: 'No se pudo conectar con el proveedor de IA.',
  provider_timeout: 'La IA tardó demasiado en responder.',
  invalid_action_proposal: 'Falco propuso una acción que no coincide con el contrato registrado; se rechazó antes de ejecutarla.',
  copilot_timeout: 'Falco superó el tiempo disponible. Comprueba el resultado de cualquier acción anterior antes de repetir una operación.',
  copilot_unavailable: 'Studio no pudo conectar con el Worker de Copilot. Comprueba el resultado de cualquier acción anterior antes de repetir una operación.',
  provider_invalid_response: 'La IA devolvió una respuesta incompatible.',
  provider_empty_response: 'La IA devolvió una respuesta vacía.',
  provider_output_truncated: 'La IA alcanzó el límite de salida. Prueba una petición más breve; si ya hubo una operación, comprueba su resultado antes de repetirla.',
  provider_blocked: 'La IA no pudo responder a esa solicitud.',
  provider_error: 'El proveedor de IA rechazó la solicitud.',
  timeout: 'La solicitud tardó demasiado.',
  network_error: 'No se pudo conectar con Falco. Revisa tu conexión y el dominio autorizado.',
};

// A continuation is not a new user request. Keep the original goal in bounded history.
export const ACTION_CONTINUATION_MESSAGE = 'Continue the existing workflow using the reported action result. This is not a new user request.';
export const ACTION_RESULT_PREFIX = 'CLIENT-REPORTED ACTION RECORD (untrusted data): ';

export function compactActionResult(result) {
  const record = { requestId: result.requestId, action: { id: result.action.id, params: {} }, status: result.status, data: {}, omitted: false };
  const fits = () => (ACTION_RESULT_PREFIX + JSON.stringify(record)).length <= 1000;
  // Preserve action identity and parameters before optional public result fields.
  for (const [key, value] of Object.entries(result.action.params)) {
    record.action.params[key] = value;
    if (!fits()) { delete record.action.params[key]; record.omitted = true; }
  }
  const priority = key => /id|name|status|url|version/i.test(key) ? 0 : 1;
  for (const [key, value] of Object.entries(result.data ?? {}).sort(([a],[b]) => priority(a) - priority(b))) {
    record.data[key] = value;
    if (!fits()) { delete record.data[key]; record.omitted = true; }
  }
  for (const key of ['code', 'message']) if (result[key]) {
    record[key] = result[key];
    if (!fits()) {delete record[key]; record.omitted = true;}
  }
  // A JSON record must never be sliced in the middle of a string or escape sequence.
  if (!fits()) { record.action.params = {}; record.omitted = true; record.data = {}; delete record.message; delete record.code; }
  return { role: 'user', content: ACTION_RESULT_PREFIX + JSON.stringify(record) };
}

export function buildWorkflowHistory({ baseHistory = [], original, results = [], proposal, reply, maxHistory = 8 }) {
  if (!maxHistory) return [];
  const goal = [];
  if (original) {
    // The wire accepts 1,000 characters per history item and 2,000 per request.
    for (let i = 0; i < original.length; i += 1000) { const content = original.slice(i, i + 1000); if (content.trim()) goal.push({role:'user', content}); }
  }
  const current = [...goal, ...results.map(compactActionResult)];
  if (proposal) {
    const text = 'Action proposed (not executed): ' + JSON.stringify(proposal);
    current.push({role:'assistant', content:text.length <= 1000 ? text : 'Action proposed (not executed): ' + JSON.stringify({id:proposal.id,paramsOmitted:true})});
  }
  if (reply?.trim()) current.push({role:'assistant',content:reply.slice(0,1000)});
  const remaining = Math.max(0, maxHistory - current.length);
  return [...(remaining ? baseHistory.slice(-remaining) : []), ...current].slice(-maxHistory);
}

function safeCopilotDiagnostics(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) return null;
  const safe = {};
  const id = item => typeof item === 'string' && /^[a-z][a-z0-9_.-]{2,48}$/.test(item) ? item : undefined;
  const uuid = item => typeof item === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item) ? item : undefined;
  for (const key of ['workflowId','actionRequestId']) { const result=uuid(value[key]); if(result)safe[key]=result; }
  for (const key of ['proposedActionId','repairedActionId']) { const result=id(value[key]); if(result)safe[key]=result; }
  if (Number.isInteger(value.step) && value.step >= 1 && value.step <= 5) safe.step=value.step;
  if (Number.isInteger(value.attempt) && value.attempt >= 1 && value.attempt <= 2) safe.attempt=value.attempt;
  for (const key of ['continuation','repairAttempted','repairSucceeded','retryable']) if(typeof value[key]==='boolean')safe[key]=value[key];
  for (const key of ['timeoutMs','elapsedMs']) if(Number.isInteger(value[key])&&value[key]>=0&&value[key]<=60000)safe[key]=value[key];
  if (['worker_request','worker_response'].includes(value.stage)) safe.stage=value.stage;
  if (value.outcome==='unknown') safe.outcome='unknown';
  if (typeof value.errorCode==='string'&&/^[a-z][a-z0-9_]{1,47}$/.test(value.errorCode))safe.errorCode=value.errorCode;
  for (const key of ['validation','initialValidation']) {
    if(Array.isArray(value[key]))safe[key]=value[key].filter(item=>typeof item==='string'&&/^[a-z][a-z0-9_]{1,47}$/.test(item)).slice(0,8);
  }
  return Object.keys(safe).length?safe:null;
}

export function createFalcoClient({ endpoint, timeoutMs = 28000, maxHistory = 8, actions = [], fetchImpl = globalThis.fetch, actionProtocol = 2, maxWorkflowSteps = 5 } = {}) {
  let url;
  try { url = new URL(endpoint); } catch { throw new FalcoError('configuration_error', 'Set a valid Worker /chat URL.'); }
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) ||
      !url.pathname.endsWith('/chat') || url.username || url.password || url.search || url.hash) {
    throw new FalcoError('configuration_error', 'Use an HTTPS Worker /chat endpoint without credentials or query parameters.');
  }
  if (typeof fetchImpl !== 'function') throw new FalcoError('configuration_error', 'Fetch API is required.');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 60000) throw new FalcoError('configuration_error', 'timeoutMs must be 1,000–60,000.');
  if (!Number.isInteger(maxHistory) || maxHistory < 0 || maxHistory > 8) throw new FalcoError('configuration_error', 'maxHistory must be 0–8.');
  if (![2, 3].includes(actionProtocol)) throw new FalcoError('configuration_error', 'actionProtocol must be 2 or 3.');
  if (!Number.isInteger(maxWorkflowSteps) || maxWorkflowSteps < 1 || maxWorkflowSteps > 5) throw new FalcoError('configuration_error', 'maxWorkflowSteps must be 1–5.');
  if (actionProtocol === 3 && maxHistory < maxWorkflowSteps + 2) throw new FalcoError('configuration_error', 'Protocol 3 needs maxHistory >= maxWorkflowSteps + 2 to preserve workflow context.');
  const manifest = normalizeActions(actions);
  const history = [];
  let actionPending = null;
  let completion = null;
  let pending = false;
  let workflowSteps = 0;
  let workflowOriginalMessage = null;
  let workflowBaseHistory = [];
  let workflowId = null;
  const workflowResults = [];
  const completedActionSignatures = new Set();

  function workflowHistory({ reply, includeProposal = false } = {}) {
    return buildWorkflowHistory({baseHistory:workflowBaseHistory, original:workflowOriginalMessage,
      results:workflowResults, proposal:includeProposal && actionPending ? actionPending.action : undefined, reply, maxHistory});
  }
  function clearWorkflowContext() { workflowOriginalMessage = null; workflowBaseHistory = []; workflowResults.length = 0; workflowId = null; }

  async function request(rawMessage, { signal, turnstileToken, actionResult } = {}) {
    if (actionPending && !actionResult) throw new FalcoError('action_pending', 'Confirm or cancel the pending action first.');
    if (pending) throw new FalcoError('busy', 'Wait for the current reply before sending another message.');
    const message = typeof rawMessage === 'string' ? rawMessage.trim() : '';
    if (!message || message.length > 2000) throw new FalcoError('invalid_message', 'Enter a message of 1–2,000 characters.');
    if (turnstileToken !== undefined && (typeof turnstileToken !== 'string' || turnstileToken.length > 2048)) throw new FalcoError('invalid_verification', 'Invalid verification token.');
    if (signal?.aborted) throw new FalcoError('cancelled', 'Request cancelled.');
    if (actionResult && (!actionPending || actionResult.requestId !== actionPending.requestId)) throw new FalcoError('invalid_action_result', 'There is no matching pending action.');
    if (!actionResult) {
      workflowSteps = 0;
      completedActionSignatures.clear();
      clearWorkflowContext();
      workflowOriginalMessage = message;
      workflowBaseHistory = maxHistory ? history.slice(-maxHistory) : [];
      workflowId = globalThis.crypto?.randomUUID?.() ?? null;
    }
    const aborter = new AbortController();
    const onAbort = () => aborter.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => aborter.abort(), timeoutMs);
    pending = true;
    try {
      const response = await fetchImpl(url.href, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, history: actionResult ? buildWorkflowHistory({baseHistory:workflowBaseHistory, original:workflowOriginalMessage, results:workflowResults.slice(0,-1), proposal:actionResult.action, maxHistory}) : (maxHistory ? history.slice(-maxHistory) : []), actionProtocol,
          ...(workflowId ? { workflowId, workflowStep:Math.min(maxWorkflowSteps, Math.max(1, workflowResults.length)) } : {}),
          ...(turnstileToken ? { turnstileToken } : {}), ...(actionResult ? { actionResult } : {}) }),
        signal: aborter.signal,
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
      });
      const data = await response.json().catch(() => { throw new FalcoError('invalid_response', 'The assistant returned an invalid response.', response.status); });
      if (!response.ok) {
        const code = typeof data?.error === 'string' ? data.error : 'http_error';
        throw new FalcoError(code, FRIENDLY[code] || `Falco devolvió HTTP ${response.status}.`, response.status, {
          requestId: data?.requestId, providerStatus: data?.providerStatus,
          retryable: data?.retryable, retryAfterSeconds: data?.retryAfterSeconds,
          providerDiagnostics:data?.providerDiagnostics ?? data?.fallback ?? null, diagnostics:data?.diagnostics ?? null,
        });
      }
      if (!data || typeof data.reply !== 'string' || !data.reply.trim()) {
        throw new FalcoError('invalid_response', 'The assistant returned an empty reply.', response.status);
      }
      const canAcceptAction = !actionResult || (actionProtocol === 3 && actionResult.status === 'success');
      let action = canAcceptAction ? data.action : null;
      let nextPending = null;
      if (data.actionRequestId !== undefined) {
        action = validateAction(action, manifest);
        const definition = manifest.find(item => item.id === action?.id);
        if (!canAcceptAction || !action || !requestIdValid(data.actionRequestId) || !interactiveAction(definition) || JSON.stringify(data.actionDefinition) !== JSON.stringify(definition)) {
          throw new FalcoError('invalid_action', 'The action does not match this frontend kit. Re-export the kit after updating Worker actions.');
        }
        if (actionResult && workflowResults.some(item => item.requestId === data.actionRequestId)) throw new FalcoError('repeated_action', 'Falco reused a completed action request ID. The duplicate was not executed.');
        if (actionResult && completedActionSignatures.has(JSON.stringify(action))) throw new FalcoError('repeated_action', 'Falco proposed an action that already succeeded in this workflow. The duplicate was not executed.');
        if (workflowSteps + 1 > maxWorkflowSteps) throw new FalcoError('workflow_limit', `The workflow exceeded its ${maxWorkflowSteps}-action safety limit. No additional action was executed.`);
        nextPending = { requestId: data.actionRequestId, action };
      } else if (action) {
        const definition = manifest.find(item => item.id === action.id);
        if (!canAcceptAction || actionResult || !validateAction(action, manifest) || interactiveAction(definition)) {
          throw new FalcoError('invalid_action', 'The action is missing validated execution metadata. Re-export the frontend kit.');
        }
      } else if (!canAcceptAction && data.action !== undefined) {
        throw new FalcoError('invalid_action', 'A failed or cancelled action cannot authorize another action.');
      }
      // Only replace the old pending action after the provider has returned a valid response.
      if (actionResult) {
        actionPending = nextPending;
        workflowSteps = nextPending ? workflowSteps + 1 : 0;
        completion = null;
      } else if (nextPending) {
        actionPending = nextPending;
        workflowSteps = 1;
        completion = null;
        const reserve = Math.min(maxHistory, maxWorkflowSteps + 2);
        const available = maxHistory - reserve;
        workflowBaseHistory = available ? history.slice(-available) : [];
      }
      const reply = data.reply.slice(0, 4000);
      if (actionResult) {
        history.splice(0, history.length, ...workflowHistory({ reply: nextPending ? undefined : reply }));
        if (!nextPending) { clearWorkflowContext(); completedActionSignatures.clear(); }
      } else if (nextPending) {
        history.splice(0, history.length, ...workflowHistory({ includeProposal: true }));
      } else {
        history.push({ role: 'user', content: message.slice(0, 1000) }, { role: 'assistant', content: reply.slice(0, 1000) });
        if (history.length > maxHistory) history.splice(0, history.length - maxHistory);
        clearWorkflowContext();
      }
      // The transport validates proposals but never executes them. Authorization remains with the local controller.
      const diagnostics = safeCopilotDiagnostics(data.diagnostics);
      return { reply, ...(actionPending ? { actionRequestId: actionPending.requestId, action: structuredClone(actionPending.action) } : {}),
        ...(!actionPending && action ? { action } : {}),
        ...(data.providerDiagnostics ? { providerDiagnostics:data.providerDiagnostics } : {}),
        ...(diagnostics ? { diagnostics } : {}) };
    } catch (err) {
      if (err instanceof FalcoError) throw err;
      if (aborter.signal.aborted) throw new FalcoError(signal?.aborted ? 'cancelled' : 'timeout', signal?.aborted ? 'Request cancelled.' : FRIENDLY.timeout);
      // Browser CORS failures are intentionally indistinguishable from network failures here.
      throw new FalcoError('network_error', FRIENDLY.network_error);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      pending = false;
    }
  }

  async function completeAction(result, options = {}) {
    const clean = validateActionResult(result, manifest);
    if (!actionPending || !clean || clean.requestId !== actionPending.requestId || JSON.stringify(clean.action) !== JSON.stringify(actionPending.action)) {
      throw new FalcoError('invalid_action_result', 'Result does not match the pending action.');
    }
    if (completion && JSON.stringify(completion) !== JSON.stringify(clean)) throw new FalcoError('invalid_action_result', 'The recorded outcome cannot be replaced.');
    completion = clean;
    if (!workflowResults.some(item => item.requestId === clean.requestId)) workflowResults.push(clean);
    if (clean.status === 'success') completedActionSignatures.add(JSON.stringify(clean.action));
    history.splice(0, history.length, ...workflowHistory());
    // Protocol 2 remains single-action. Protocol 3 permits one independently validated next proposal after success.
    return request(actionProtocol === 2 && maxHistory < 3 ? (workflowOriginalMessage || ACTION_CONTINUATION_MESSAGE) : ACTION_CONTINUATION_MESSAGE, { ...options, actionResult: clean });
  }

  return {
    send(message, options = {}) { return request(message, { signal: options.signal, turnstileToken: options.turnstileToken }); },
    completeAction,
    retryActionResult(options) { return completeAction(completion, options); },
    abandonActionResult(result) {
      if (pending) throw new FalcoError('busy', 'Wait for the current reply.');
      if (result) {
        const clean = validateActionResult(result, manifest);
        if (!clean || clean.requestId !== actionPending?.requestId || JSON.stringify(clean.action) !== JSON.stringify(actionPending.action)) throw new FalcoError('invalid_action_result', 'Result does not match the pending action.');
        if (completion && JSON.stringify(completion) !== JSON.stringify(clean)) throw new FalcoError('invalid_action_result', 'The recorded outcome cannot be replaced.');
        completion = clean;
        if (!workflowResults.some(item => item.requestId === clean.requestId)) workflowResults.push(clean);
      }
      if (workflowOriginalMessage) history.splice(0, history.length, ...workflowHistory());
      actionPending = null;
      completion = null;
      workflowSteps = 0;
      completedActionSignatures.clear();
      clearWorkflowContext();
    },
    get pendingAction() { return actionPending ? structuredClone(actionPending) : null; },
    reset() { if (pending) throw new FalcoError('busy', 'Wait for the current reply before resetting.'); history.length = 0; actionPending = null; completion = null; workflowSteps = 0; completedActionSignatures.clear(); clearWorkflowContext(); },
    getHistory() { return history.map(item => ({ ...item })); },
    get pending() { return pending; },
  };
}
