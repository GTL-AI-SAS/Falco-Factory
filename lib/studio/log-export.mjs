import { buildTelemetryQuery } from './observability-query.mjs';

/** Read-only download of every log Cloudflare still holds for one Falco Worker. */
export const LOG_EXPORT_DAYS = 7;
const PAGE_SIZE = 1000;
const MAX_EVENTS = 100_000;
const MAX_TOTAL_BYTES = 100_000_000;
const MAX_PAGE_BYTES = 64_000_000;
const MAX_DURATION_MS = 5 * 60_000;
const SENSITIVE_KEY = /^(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-goog-api-key|x-auth-key|cf-access-jwt-assertion|cf-access-client-secret)$/i;
const TOKEN_FORMATS = [/\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /\b(?:sk-[\w-]{12,}|AIza[\w-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|eyJ[\w-]+\.[\w-]+\.[\w-]+)/g];

const failure = (message, code, httpStatus) => Object.assign(new Error(message), { code, httpStatus, upstreamStatus:httpStatus });

/** Remove recognizable credentials. Conversation text is otherwise kept as logged. */
export function scrubLogValue(value, secrets = []) {
  if (typeof value === 'string') {
    let text = value;
    for (const secret of secrets) if (secret) text = text.split(secret).join('[REDACTED]');
    for (const pattern of TOKEN_FORMATS) text = text.replace(pattern, '[REDACTED]');
    return text;
  }
  if (Array.isArray(value)) return value.map(item => scrubLogValue(item, secrets));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) =>
    [key, SENSITIVE_KEY.test(key) ? '[REDACTED]' : scrubLogValue(item, secrets)]));
  return value;
}

const pause = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) { reject(signal.reason); return; }
  const stop = () => { clearTimeout(timer); reject(signal.reason); };
  const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
  signal?.addEventListener('abort', stop, { once:true });
});

async function readPage(url, query, token, { fetcher, signal, wait }) {
  for (let attempt = 0; ; attempt++) {
    let response;
    try {
      response = await fetcher(url, { method:'POST', headers:{ Authorization:'Bearer ' + token, 'Content-Type':'application/json' },
        body:JSON.stringify(query), redirect:'error', signal:signal ? AbortSignal.any([signal, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000) });
    } catch (error) {
      if (signal?.aborted) throw error;
      if (attempt < 2) { await wait(1000 * (attempt + 1), signal); continue; }
      throw failure('Cloudflare logs could not be reached. Check your connection and retry.', 'cloudflare_logs_unavailable', 502);
    }
    if (response.ok) {
      const chunks = []; let size = 0;
      for await (const chunk of response.body) {
        size += chunk.byteLength;
        if (size > MAX_PAGE_BYTES) throw failure('Cloudflare returned an unexpectedly large log page.', 'cloudflare_logs_page_too_large', 502);
        chunks.push(chunk);
      }
      let payload;
      try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { payload = null; }
      const rows = payload?.result?.events?.events;
      if (!payload?.success || !Array.isArray(rows)) throw failure('Cloudflare returned an unreadable log page.', 'cloudflare_logs_invalid', 502);
      return { rows, size };
    }
    const status = response.status, retryAfter = Number(response.headers.get('retry-after'));
    try { await response.body?.cancel(); } catch { /* status is enough */ }
    if (status === 401 || status === 403) throw failure('Cloudflare did not allow this account’s logs to be read. The log token may have expired or been deleted, or may lack the permission “Workers Observability: Read”.', 'cloudflare_logs_permission_denied', 403);
    if ((status === 429 || status >= 500) && attempt < 3) { await wait(Math.min(30_000, Math.max(1000 * 2 ** attempt, (retryAfter || 0) * 1000)), signal); continue; }
    throw failure(`Cloudflare could not return the logs (HTTP ${status}).`, 'cloudflare_logs_failed', 502);
  }
}

export async function exportWorkerLogs({ accountId, name }, session, { fetcher = fetch, now = Date.now(), clock = Date.now, wait = pause, signal,
  maxEvents = MAX_EVENTS, maxBytes = MAX_TOTAL_BYTES } = {}) {
  if (session?.accountId?.toLowerCase() !== accountId?.toLowerCase()) throw failure('Cloudflare account mismatch. No logs were read.', 'account_mismatch', 409);
  const started = clock(), from = now - LOG_EXPORT_DAYS * 86_400_000, url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/observability/telemetry/query`;
  const events = new Map();
  let offset, bytes = 0, stoppedBecause = null;
  for (;;) {
    const query = { ...buildTelemetryQuery({ accountId, name }, { from, to:now, ...(offset ? { offset } : {}) }, now), limit:PAGE_SIZE };
    const { rows, size } = await readPage(url, query, session.token, { fetcher, signal, wait });
    // Refuse anything Cloudflare does not attribute to exactly this Worker and account.
    if (rows.some(row => row?.$metadata?.service !== name || typeof row.$metadata.id !== 'string' ||
      (row.$metadata.account !== undefined && row.$metadata.account !== accountId))) {
      throw failure('Cloudflare returned logs that do not belong to this Falco. The download was stopped.', 'cloudflare_logs_identity', 502);
    }
    const before = events.size;
    for (const row of rows) if (!events.has(row.$metadata.id)) events.set(row.$metadata.id, scrubLogValue(row, [session.token]));
    bytes += size;
    if (rows.length < PAGE_SIZE) break;
    if (events.size === before) { stoppedBecause = 'pagination_stalled'; break; }
    if (events.size >= maxEvents) { stoppedBecause = 'event_limit'; break; }
    if (bytes >= maxBytes) { stoppedBecause = 'size_limit'; break; }
    if (clock() - started >= MAX_DURATION_MS) { stoppedBecause = 'time_limit'; break; }
    offset = rows.at(-1).$metadata.id;
  }
  const ordered = [...events.values()].sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0));
  const header = { schemaVersion:1, worker:name, accountId, from:new Date(from).toISOString(), to:new Date(now).toISOString(),
    downloadedAt:new Date(now).toISOString(), eventCount:ordered.length, complete:stoppedBecause === null, stoppedBecause,
    notice:'Everything Cloudflare returned for this Worker and period. Requests skipped by sampling, or made while logging was off, were never stored. Recognizable credentials are redacted; conversations are not.' };
  const body = JSON.stringify(header).slice(0, -1) + ',"events":[\n' + ordered.map(event => JSON.stringify(event)).join(',\n') + '\n]}\n';
  return { filename:`${name}-logs-${new Date(now).toISOString().slice(0, 10)}.json`, body:Buffer.from(body), count:ordered.length, complete:header.complete };
}
