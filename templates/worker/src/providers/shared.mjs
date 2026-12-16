/** Falco v1.2: stable, safe diagnostics. NEVER log upstream bodies, prompts or credentials. */
export const PROVIDER_MESSAGES = Object.freeze({
  provider_not_configured: 'El proveedor de IA no está configurado. Revisa el secreto de Cloudflare.',
  provider_not_supported: 'El proveedor de IA configurado no es compatible.',
  provider_invalid_request: 'El proveedor rechazó la solicitud. Revisa el modelo y las opciones de generación.',
  provider_auth_failed: 'El proveedor rechazó las credenciales. Comprueba el secreto y los permisos de la API.',
  provider_model_not_found: 'El modelo configurado no existe o no está disponible para este proyecto.',
  provider_rate_limited: 'Se alcanzó un límite o una cuota del proveedor. Comprueba las cuotas del proyecto.',
  provider_upstream_unavailable: 'El proveedor de IA está temporalmente indisponible.',
  provider_unavailable: 'No se pudo establecer conexión con el proveedor de IA.',
  provider_timeout: 'El proveedor de IA tardó demasiado en responder.',
  provider_invalid_response: 'El proveedor devolvió un formato de respuesta no válido.',
  provider_empty_response: 'El proveedor devolvió una respuesta vacía.',
  provider_output_truncated: 'El proveedor alcanzó el límite de salida antes de completar la respuesta.',
  provider_blocked: 'El proveedor no pudo generar una respuesta para esta solicitud.',
  provider_cancelled: 'La solicitud al proveedor fue cancelada.',
  fallback_invalid_configuration: 'La configuración del proveedor alternativo no es válida.',
  provider_error: 'El proveedor de IA rechazó la solicitud.',
});
const RETRYABLE = new Set(['provider_rate_limited','provider_upstream_unavailable','provider_unavailable','provider_timeout']);
export class ProviderError extends Error {
  constructor(code, status = 502, { upstreamStatus = null, retryAfter = null, reason = null, validation = null, quotaType = null } = {}) {
    super(code);
    this.name = 'ProviderError';
    this.code = Object.hasOwn(PROVIDER_MESSAGES, code) ? code : 'provider_error';
    this.status = status;
    this.upstreamStatus = Number.isInteger(upstreamStatus) && upstreamStatus >= 100 && upstreamStatus <= 599 ? upstreamStatus : null;
    this.retryAfter = Number.isInteger(retryAfter) && retryAfter >= 1 && retryAfter <= 3600 ? retryAfter : null;
    this.quotaType = ['short_window','daily','monthly','exhausted','unknown'].includes(quotaType) ? quotaType : null;
    // Only a closed, known reason code is ever retained; never copy upstream text here.
    this.reason = ['max_tokens','safety','malformed_json','missing_reply','missing_candidate','action_schema'].includes(reason) ? reason : null;
    const safeNames = value => Array.isArray(value) ? value.filter(item => typeof item === 'string' && /^[a-z][a-zA-Z0-9_]{0,30}$/.test(item)).slice(0,8) : [];
    this.validation = validation && typeof validation === 'object' ? {
      issues:safeNames(validation.issues),
      missingParameters:safeNames(validation.missingParameters),
      unexpectedParameters:safeNames(validation.unexpectedParameters),
      invalidParameters:safeNames(validation.invalidParameters),
    } : null;
    this.retryable = RETRYABLE.has(this.code);
  }
}
export function classifyProviderQuotaPayload(payload) {
  const error = payload?.error && typeof payload.error === 'object' ? payload.error : payload;
  const type = String(error?.type ?? error?.code ?? '').toLowerCase();
  if (['insufficient_quota','billing_hard_limit_reached','quota_exceeded'].includes(type)) return 'exhausted';
  const details = Array.isArray(error?.details) ? error.details : [];
  const quotaIds = details.filter(item => /google\.rpc\.QuotaFailure$/.test(String(item?.['@type'] ?? item?.type ?? '')))
    .flatMap(item => Array.isArray(item.violations) ? item.violations.map(v => String(v?.quotaId ?? '')) : []);
  if (quotaIds.some(id => /perday|daily/i.test(id))) return 'daily';
  if (quotaIds.some(id => /permonth|monthly/i.test(id))) return 'monthly';
  if (quotaIds.some(id => /perminute|persecond|perhour|tokensperminute/i.test(id))) return 'short_window';
  if (error?.status === 'RESOURCE_EXHAUSTED' || type === 'rate_limit_error' || type === 'rate_limit_exceeded') return 'unknown';
  return null;
}
async function readBoundedErrorPayload(response, maxBytes = 32_768) {
  const body=response?.clone?.().body;
  if(!body?.getReader)return null;
  const reader=body.getReader(),chunks=[];let total=0;
  try{
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      total+=value.byteLength;
      if(total>maxBytes){try{await reader.cancel();}catch{}return null;}
      chunks.push(value);
    }
  }catch{return null;}
  finally{try{reader.releaseLock();}catch{}}
  const bytes=new Uint8Array(total);let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  try{return JSON.parse(new TextDecoder().decode(bytes));}catch{return null;}
}
export function retryAfterSecondsFromHeaders(headers, now = Date.now()) {
  const rawRetry = headers?.get?.('retry-after') || '';
  const seconds = Number(rawRetry);
  const date = Date.parse(rawRetry);
  return Number.isFinite(seconds) && rawRetry.trim() !== ''
    ? Math.min(3600, Math.max(1, Math.ceil(seconds)))
    : Number.isFinite(date) ? Math.min(3600, Math.max(1, Math.ceil((date - now) / 1000))) : null;
}
export async function inspectProviderRateLimit(response) {
  const safeError=await readBoundedErrorPayload(response);
  return {quotaType:classifyProviderQuotaPayload(safeError),retryAfterSeconds:retryAfterSecondsFromHeaders(response?.headers)};
}
function mapUpstreamStatus(status, headers, payload = null) {
  const retryAfter = retryAfterSecondsFromHeaders(headers);
  const quotaType = status === 429 ? classifyProviderQuotaPayload(payload) : null;
  if (status === 400 || status === 422) return new ProviderError('provider_invalid_request',502,{upstreamStatus:status});
  if (status === 401 || status === 403) return new ProviderError('provider_auth_failed',503,{upstreamStatus:status});
  if (status === 404) return new ProviderError('provider_model_not_found',502,{upstreamStatus:status});
  if (status === 408 || status === 504) return new ProviderError('provider_timeout',504,{upstreamStatus:status});
  if (status === 429) return new ProviderError('provider_rate_limited',503,{upstreamStatus:status,retryAfter,quotaType});
  if (status >= 500) return new ProviderError('provider_upstream_unavailable',503,{upstreamStatus:status,retryAfter});
  return new ProviderError('provider_error',502,{upstreamStatus:status});
}
export function providerFailurePayload(err, requestId) {
  const payload = { error: err.code, message: PROVIDER_MESSAGES[err.code], requestId, retryable: err.retryable };
  if (err.upstreamStatus) payload.providerStatus = err.upstreamStatus;
  if (err.retryAfter) payload.retryAfterSeconds = err.retryAfter;
  if (err.quotaType) payload.quotaType = err.quotaType;
  return payload;
}
/**
 * Single network attempt. No automatic retries: protecting free-tier quotas is preferable to
 * silently repeating (and potentially billing) an AI call. Caller handles final diagnostics.
 */
export async function postJson(url, opts, fetcher = fetch, { timeoutMs = 12000, signal: externalSignal } = {}) {
  let response;
  const boundedTimeout = Number.isFinite(timeoutMs) ? Math.max(1, Math.min(60_000, Math.floor(timeoutMs))) : 12_000;
  const timeoutSignal = AbortSignal.timeout(boundedTimeout);
  const signal = externalSignal && typeof AbortSignal.any === 'function'
    ? AbortSignal.any([timeoutSignal, externalSignal]) : timeoutSignal;
  try {
    response = await fetcher(url, { ...opts, signal });
  } catch (err) {
    if (externalSignal?.aborted) throw new ProviderError('provider_cancelled', 499);
    const timeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    throw new ProviderError(timeout ? 'provider_timeout' : 'provider_unavailable', timeout ? 504 : 502);
  }
  if (!response.ok) {
    // Read only a bounded structured error classification. Raw upstream text,
    // prompts, keys and PII are never forwarded or retained.
    const safeError = await readBoundedErrorPayload(response);
    try { await response.body?.cancel?.(); } catch { /* irrelevant */ }
    throw mapUpstreamStatus(response.status, response.headers, safeError);
  }
  try {
    return await response.json();
  } catch {
    if (externalSignal?.aborted) throw new ProviderError('provider_cancelled',499);
    if (timeoutSignal.aborted) throw new ProviderError('provider_timeout',504);
    throw new ProviderError('provider_invalid_response',502,{reason:'malformed_json'});
  }
}
/** Gemini / OpenAI may return HTTP 200 but an unusable completion. */
export function assertUsableOutput(output, { finishReason = null } = {}) {
  if (finishReason === 'MAX_TOKENS') throw new ProviderError('provider_output_truncated',502,{reason:'max_tokens'});
  if (['SAFETY','PROHIBITED_CONTENT','BLOCKLIST','SPII','RECITATION'].includes(finishReason))
    throw new ProviderError('provider_blocked',422,{reason:'safety'});
  if (typeof output !== 'string' || !output.trim()) throw new ProviderError('provider_empty_response',502,{reason:'missing_reply'});
  return output.trim();
}
