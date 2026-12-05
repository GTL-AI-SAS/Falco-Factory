import { validateAction } from '../../templates/worker/src/action-contract.mjs';
import { validateOrigin } from '../runtime/origins.mjs';

function safeBase(url) {
  const base = new URL(url);
  const local = ['localhost', '127.0.0.1'].includes(base.hostname);
  if ((base.protocol !== 'https:' && !(local && base.protocol === 'http:')) || base.username || base.password || base.search || base.hash) {
    throw new Error('Smoke URL must be HTTPS (or local HTTP) without credentials, query, or fragment.');
  }
  return base;
}

function initialVerification({ origins, chat, action, actionConfigured, actionSupported, knowledgeRevision }) {
  const requestAuthorized = chat === true || Boolean(action);
  return {
    health: null,
    cors: origins.length ? null : null,
    chat: null,
    action: null,
    knowledge: null,
    healthStatus: 'pending',
    corsStatus: origins.length ? 'pending' : 'not_configured',
    chatStatus: requestAuthorized ? 'pending' : 'not_authorized',
    actionStatus: action ? 'pending' : !actionConfigured ? 'not_configured' : !actionSupported ? 'unsupported_provider' : 'not_authorized',
    knowledgeStatus: knowledgeRevision ? 'pending' : 'not_configured',
    ...(action ? { actionId: action.id } : {})
  };
}

export async function smoke(url, { business, expectedRuntime, chat = false, origin, origins = origin ? [origin] : [],
  action, actionConfigured = false, actionSupported = true, knowledgeRevision, headers: additionalHeaders = {}, fetcher = fetch, attempts = 5,
  pause = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  const base = safeBase(url);
  const corsOrigins = [...new Set(origins)].map(value => validateOrigin(value));
  const configuredAction = actionConfigured || Boolean(action);
  const verification = initialVerification({ origins: corsOrigins, chat, action, actionConfigured: configuredAction, actionSupported, knowledgeRevision });
  const get = (route, options = {}) => fetcher(new URL(route, base), {
    ...options, redirect: 'error', signal: AbortSignal.timeout(options.method === 'POST' ? 28000 : 8000),
    headers: { ...additionalHeaders, ...options.headers }
  });
  let health, lastError;
  for (let i = 0; i < attempts; i++) {
    try {
      const response = await get('/health');
      const body = await response.json();
      if (!response.ok || body.status !== 'ok' || body.service !== 'falco' || (business && body.business !== business) ||
          (expectedRuntime && body.runtimeVersion !== expectedRuntime)) throw new Error(`Unexpected /health response (HTTP ${response.status}).`);
      health = body;
      verification.health = true;
      verification.healthStatus = 'pass';
      break;
    } catch (error) {
      lastError = error;
      if (i + 1 < attempts) await pause(1200 * (i + 1));
    }
  }
  if (!health) {
    verification.health = false;
    verification.healthStatus = 'failed';
    verification.corsStatus = corsOrigins.length ? 'skipped' : 'not_configured';
    verification.chatStatus = 'skipped';
    verification.actionStatus = configuredAction ? 'skipped' : 'not_configured';
    verification.knowledgeStatus = knowledgeRevision ? 'skipped' : 'not_configured';
    throw Object.assign(new Error('Health check failed: ' + lastError?.message), { verification });
  }
  try {
    for (const allowed of corsOrigins) {
      const preflight = await get('/chat', { method: 'OPTIONS', headers: {
        Origin: allowed, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type'
      } });
      const methods = preflight.headers.get('access-control-allow-methods')?.split(',').map(method => method.trim()) ?? [];
      const headers = preflight.headers.get('access-control-allow-headers')?.toLowerCase().split(',').map(header => header.trim()) ?? [];
      if (preflight.status !== 204 || preflight.headers.get('access-control-allow-origin') !== allowed ||
        !methods.includes('POST') || !headers.includes('content-type')) {
        let detail = `CORS preflight failed for ${allowed} (HTTP ${preflight.status}).`;
        let remoteCode = '';
        try {
          const body = await preflight.clone().json();
          if (typeof body?.error === 'string' && /^[a-z_]{2,48}$/.test(body.error)) remoteCode = body.error;
        } catch { /* Non-JSON edge responses are deliberately not copied into diagnostics. */ }
        if (preflight.status === 403 && remoteCode === 'origin_not_allowed') {
          detail += ' The deployed Worker rejected this exact origin; update the allowed-origin list in Manage and deploy the change.';
        } else if (preflight.status === 404) {
          let healthPreflightStatus = 'unavailable';
          let chatRouteStatus = 'unavailable';
          let chatAllow = '';
          try {
            const probe = await get('/health', { method: 'OPTIONS', headers: {
              Origin: allowed, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'content-type'
            } });
            healthPreflightStatus = String(probe.status);
          } catch { /* Keep the diagnostic bounded if the second probe also fails. */ }
          try {
            // A GET is safe: the Falco chat route responds 405 without invoking the provider.
            const routeProbe = await get('/chat', { method: 'GET', headers: { Origin: allowed } });
            chatRouteStatus = String(routeProbe.status);
            chatAllow = routeProbe.headers.get('allow') || '';
          } catch { /* Keep the diagnostic bounded if the route probe also fails. */ }
          const routeDetail = chatRouteStatus === '405'
            ? ` GET /chat returned HTTP 405${chatAllow ? ` (Allow: ${chatAllow})` : ''}, which confirms the route exists but its OPTIONS handling differs.`
            : chatRouteStatus === '404'
              ? ' GET /chat also returned HTTP 404, which suggests /chat is not routed to the same Falco handler as /health.'
              : ` GET /chat returned HTTP ${chatRouteStatus}.`;
          const version = typeof health?.runtimeVersion === 'string'
            ? ` Health reports runtime ${health.runtimeVersion}; this label is not a unique source-build identifier.` : '';
          detail += ` The Worker returned 404 for OPTIONS /chat; OPTIONS /health returned HTTP ${healthPreflightStatus}.${routeDetail}${version} The expected Falco runtime returns 204 for both preflights. This is a route/runtime mismatch, not a normal origin-allowlist rejection.`;
        } else if (remoteCode) detail += ` Worker error: ${remoteCode}.`;
        throw new Error(detail);
      }
    }
    if (corsOrigins.length) {
      const deny = await get('/chat', { method: 'OPTIONS', headers: { Origin: 'null', 'Access-Control-Request-Method': 'POST' } });
      if (deny.status !== 403 || deny.headers.has('access-control-allow-origin')) throw new Error('CORS denial check failed.');
      verification.cors = true;
      verification.corsStatus = 'pass';
    }
  } catch (error) {
    if (verification.corsStatus === 'pending') {
      verification.cors = false;
      verification.corsStatus = 'failed';
    }
    if (verification.chatStatus === 'pending') verification.chatStatus = 'skipped';
    if (verification.actionStatus === 'pending') verification.actionStatus = 'skipped';
    if (verification.knowledgeStatus === 'pending') verification.knowledgeStatus = 'skipped';
    throw Object.assign(error, { verification });
  }

  if (knowledgeRevision) {
    try {
      const response = await get('/knowledge-status');
      const body = await response.json();
      if (!response.ok || body.revision !== knowledgeRevision) throw new Error('The expected KV revision is still propagating or unavailable.');
      verification.knowledge = true;
      verification.knowledgeStatus = 'pass';
    } catch (error) {
      verification.knowledge = false;
      verification.knowledgeStatus = 'failed';
      if (verification.chatStatus === 'pending') verification.chatStatus = 'skipped';
      if (verification.actionStatus === 'pending') verification.actionStatus = 'skipped';
      throw Object.assign(error, { verification });
    }
  }

  // An action proposal test is itself one /chat request and also validates the chat contract.
  // No website handler is executed; the test only inspects the JSON proposal returned by Falco.
  if (!chat && !action) return { health, chat: null, verification };

  let requestAttempted = false;
  try {
    const chatOrigin = origin ?? corsOrigins[0];
    verification.chat = false;
    if (action) verification.action = false;
    requestAttempted = true;
    const response = await get('/chat', { method: 'POST', headers: {
      'Content-Type': 'application/json', ...(chatOrigin ? { Origin: chatOrigin } : {})
    }, body: JSON.stringify({ message: action?.message ?? 'Hola. Responde con un saludo breve sin ejecutar ninguna acción.', history: [], actionProtocol:2 }) });
    const body = await response.json();
    if (!response.ok || typeof body?.reply !== 'string' || !body.reply.trim()) {
      const code = /^[a-z_]{2,48}$/.test(body?.error ?? '') ? ' ' + body.error : '';
      throw new Error(`Chat check failed (HTTP ${response.status}${code}).`);
    }
    if (chatOrigin && response.headers.get('access-control-allow-origin') !== chatOrigin) throw new Error('CORS header missing on the chat response.');
    verification.chat = true;
    verification.chatStatus = 'pass';
    if (action) {
      verification.action = action.parameters ? Boolean(validateAction(body.action,[{id:action.id,parameters:action.parameters}])) : body.action?.id === action.id &&
        JSON.stringify(Object.entries(body.action?.params ?? {}).sort()) === JSON.stringify(Object.entries(action.params ?? {}).sort());
      verification.actionStatus = verification.action ? 'pass' : 'failed';
      if (!verification.action) throw new Error(`Chat reply succeeded, but the expected action "${action.id}" was not proposed.`);
    }
    return { health, chat: body, verification };
  } catch (error) {
    if (requestAttempted) {
      if (verification.chatStatus === 'pending') verification.chatStatus = 'failed';
      if (action && verification.actionStatus === 'pending') verification.actionStatus = 'failed';
    } else {
      if (verification.chatStatus === 'pending') verification.chatStatus = 'skipped';
      if (verification.actionStatus === 'pending') verification.actionStatus = 'skipped';
    }
    throw Object.assign(error, { verification });
  }
}
