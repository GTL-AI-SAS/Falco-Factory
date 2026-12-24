/**
 * Read-only discovery of Falco-prefixed Workers using the official Cloudflare REST API.
 * Wrangler remains responsible for OAuth/token retrieval and every deployment.
 * No Cloudflare credentials are returned to the browser or persisted here.
 */
import { isStudioWorkerName } from '../shared/worker-names.mjs';
import { cfGet, getCloudflareSession } from './deploy.mjs';

const ACCOUNT_ID = /^[a-f0-9]{32}$/i;
const WORKER_NAME = /^[a-z0-9][a-z0-9_-]{0,126}$/i;

export function normalizeCloudflareWorkers(result) {
  if (!Array.isArray(result)) throw new Error('Cloudflare returned an unexpected Worker list. Refresh or update Wrangler.');
  const seen = new Set();
  const workers = [];
  for (const item of result) {
    if (!item || typeof item !== 'object') continue;
    const name = item.id || item.name || item.script_name;
    if (typeof name !== 'string' || !WORKER_NAME.test(name) || !isStudioWorkerName(name) || seen.has(name)) continue;
    seen.add(name);
    workers.push({
      name,
      createdOn: /^\d{4}-\d{2}-\d{2}/.test(item.created_on || '') ? item.created_on : null,
      modifiedOn: /^\d{4}-\d{2}-\d{2}/.test(item.modified_on || '') ? item.modified_on : null,
    });
  }
  return workers.sort((a, b) => a.name.localeCompare(b.name));
}

export function mergeRemoteWithLocal(workers, projects, accountId, authProfile = '') {
  if (!ACCOUNT_ID.test(accountId)) throw new Error('Invalid Cloudflare Account ID.');
  const locals = new Map();
  for (const project of projects) {
    if (!project || typeof project.name !== 'string') continue;
    const entries = locals.get(project.name) || [];
    entries.push(project);
    locals.set(project.name, entries);
  }
  return workers.filter(w => isStudioWorkerName(w?.name)).map(w => {
    const variants = locals.get(w.name) || [];
    const exact = variants.find(p => p.accountId?.toLowerCase() === accountId.toLowerCase() && (p.authProfile ?? '') === authProfile);
    const conflict = !exact && variants.length > 0;
    return {
      ...w,
      accountId, authProfile,
      source: exact ? 'linked' : conflict ? 'account-mismatch' : 'remote-only',
      editable: Boolean(exact),
      folder: exact?.folder || null,
      business: exact?.business || null,
      provider: exact?.provider || null,
    };
  });
}

const WORKER_PAGE_SIZE = 1000;
const MAX_WORKER_PAGES = 100;

/** Compare local projects only against a successfully discovered, account-scoped remote inventory. */
export function findStaleLocalFalcoProjects(remoteWorkers, localProjects, accountId) {
  if (!ACCOUNT_ID.test(accountId || '') || !Array.isArray(remoteWorkers) || !Array.isArray(localProjects)) {
    throw new Error('A complete Cloudflare Worker inventory and valid account are required before checking local projects.');
  }
  const remoteNames = new Set(remoteWorkers.filter(worker => typeof worker?.name === 'string')
    .map(worker => worker.name.toLowerCase()));
  const seenFolders = new Set();
  return localProjects.filter(project => {
    if (!project || typeof project.folder !== 'string' || typeof project.name !== 'string' ||
        !isStudioWorkerName(project.name) || project.accountId?.toLowerCase() !== accountId.toLowerCase() ||
        remoteNames.has(project.name.toLowerCase()) || seenFolders.has(project.folder)) return false;
    seenFolders.add(project.folder);
    return true;
  }).map(project => ({ folder: project.folder, name: project.name, business: project.business || project.name,
    provider: project.provider || null }));
}

export async function discoverCloudflareWorkers({ accountId = '', authProfile, sessionProvider = getCloudflareSession, cloudflareGet = cfGet } = {}) {
  if (accountId && !ACCOUNT_ID.test(accountId)) throw new Error('Account ID must be 32 hexadecimal characters.');
  const session = await sessionProvider({ accountId, ...(authProfile ? { authProfile } : {}) });
  if (!ACCOUNT_ID.test(session.accountId || '')) throw new Error('Cloudflare session returned an invalid Account ID.');

  // Request the largest supported page and exhaust every page before declaring
  // a local project stale. A partial inventory must never trigger cleanup.
  const first = await cloudflareGet(session, `/workers/scripts?page=1&per_page=${WORKER_PAGE_SIZE}`);
  if (!first?.found) throw new Error('Cloudflare did not return a Worker list. Check Workers read permissions.');
  if (!Array.isArray(first.result)) throw new Error('Cloudflare returned an incomplete Worker inventory. Local cleanup is disabled.');
  const scripts = [...first.result];
  const reportedPages = first.resultInfo?.total_pages;
  let totalPages = Number.isInteger(reportedPages) && reportedPages >= 1 ? reportedPages : null;
  if (totalPages !== null && totalPages > MAX_WORKER_PAGES) {
    throw new Error('Cloudflare returned too many Worker inventory pages to verify safely. Local cleanup is disabled.');
  }
  if (totalPages === null) totalPages = scripts.length >= WORKER_PAGE_SIZE ? null : 1;
  for (let page = 2; totalPages === null || page <= totalPages; page++) {
    if (page > MAX_WORKER_PAGES) throw new Error('Cloudflare Worker inventory could not be fully verified. Local cleanup is disabled.');
    const data = await cloudflareGet(session, `/workers/scripts?page=${page}&per_page=${WORKER_PAGE_SIZE}`);
    if (!data?.found || !Array.isArray(data.result)) throw new Error('Cloudflare Worker inventory pagination failed. Local cleanup is disabled.');
    scripts.push(...data.result);
    if (totalPages === null) {
      if (data.result.length < WORKER_PAGE_SIZE) break;
      if (page === MAX_WORKER_PAGES) throw new Error('Cloudflare Worker inventory exceeded the safe pagination limit. Local cleanup is disabled.');
    }
  }
  return { accountId: session.accountId, workers: normalizeCloudflareWorkers(scripts), inventoryComplete: true };
}


const FALCO_WORKER_NAME = /^(?:falco|fox)-[a-z0-9](?:[a-z0-9-]{0,55}[a-z0-9])?$/;
const safeLabel = (value, max = 120) => typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;

/**
 * Read-only, allowlisted Cloudflare diagnostics for one Falco Worker.
 * Binding values (including plain-text action manifests and secrets) are never returned.
 */
export async function inspectCloudflareWorker({ accountId, name, authProfile, sessionProvider = getCloudflareSession,
  cloudflareGet = cfGet, fetcher = fetch, now = () => new Date() } = {}) {
  if (!ACCOUNT_ID.test(accountId || '') || !FALCO_WORKER_NAME.test(name || '')) {
    throw new Error('Select a valid Falco Worker and Cloudflare account.');
  }
  const session = await sessionProvider({ accountId, ...(authProfile ? { authProfile } : {}) });
  if (!ACCOUNT_ID.test(session?.accountId || '') || session.accountId.toLowerCase() !== accountId.toLowerCase()) {
    throw new Error('Cloudflare account mismatch. Worker inspection refused.');
  }
  const scriptPath = `/workers/scripts/${encodeURIComponent(name)}`;
  const exists = await cloudflareGet(session, scriptPath);
  if (!exists?.found) throw new Error(`Worker '${name}' was not found in the selected Cloudflare account.`);

  const [deploymentResult, settingsResult, subdomainResult] = await Promise.allSettled([
    cloudflareGet(session, scriptPath + '/deployments'),
    cloudflareGet(session, scriptPath + '/settings'),
    cloudflareGet(session, '/workers/subdomain'),
  ]);
  const deploymentResponse = deploymentResult.status === 'fulfilled' ? deploymentResult.value : null;
  const settingsResponse = settingsResult.status === 'fulfilled' ? settingsResult.value : null;
  const subdomainResponse = subdomainResult.status === 'fulfilled' ? subdomainResult.value : null;
  const deploymentRows = deploymentResponse?.found
    ? (Array.isArray(deploymentResponse.result?.deployments) ? deploymentResponse.result.deployments
      : Array.isArray(deploymentResponse.result) ? deploymentResponse.result : []) : [];
  const latest = deploymentRows[0] ?? null;
  const versions = Array.isArray(latest?.versions) ? latest.versions.slice(0, 10).map(version => ({
    id: safeLabel(version?.version_id, 80), percentage: Number.isFinite(version?.percentage) ? Math.max(0, Math.min(100, version.percentage)) : null,
  })).filter(version => version.id) : [];
  const settings = settingsResponse?.found && settingsResponse.result && typeof settingsResponse.result === 'object'
    ? settingsResponse.result : null;
  const bindings = Array.isArray(settings?.bindings) ? settings.bindings.slice(0, 80).map(binding => ({
    name: safeLabel(binding?.name, 80), type: safeLabel(binding?.type, 40),
  })).filter(binding => binding.name && binding.type) : [];
  const subdomain = safeLabel(subdomainResponse?.result?.subdomain, 63);
  const endpoint = subdomain && /^[a-z0-9-]+$/i.test(subdomain)
    ? `https://${name}.${subdomain}.workers.dev` : null;
  const healthUrl = endpoint ? `${endpoint}/health` : null;
  let health = { status:'unavailable', httpStatus:null, bodyStatus:null, error:null, latencyMs:null, service:null, business:null, runtimeVersion:null,
    message:'A workers.dev endpoint is not available for this account.' };
  if (healthUrl) {
    const started = Date.now();
    try {
      const response = await fetcher(healthUrl, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(6000),
        headers: { Accept: 'application/json' } });
      const body = await response.json().catch(() => null);
      const healthy = response.ok && body?.status === 'ok' && body?.service === 'falco';
      const bodyStatus=safeLabel(body?.status,40);
      const bodyError=safeLabel(body?.error,80);
      health = {
        status:healthy?'healthy':'unhealthy', httpStatus:response.status, bodyStatus, error:bodyError,
        latencyMs:Math.max(0,Date.now()-started),
        service:safeLabel(body?.service,40), business:safeLabel(body?.business,100), runtimeVersion:safeLabel(body?.runtimeVersion,40),
        message:healthy?'Health endpoint responded successfully.':
          `Transport HTTP ${response.status}; application health ${bodyStatus||'missing'}${bodyError?` (${bodyError})`:''}.`,
      };
    } catch {
      health = { ...health, status: 'unreachable', latencyMs: Math.max(0, Date.now() - started),
        message: 'The health endpoint could not be reached. Check the Worker URL, network and deployment.' };
    }
  }
  const flags = Array.isArray(settings?.compatibility_flags)
    ? settings.compatibility_flags.filter(flag => typeof flag === 'string').slice(0, 20).map(flag => flag.slice(0, 80)) : [];
  return {
    name, accountId: session.accountId, inspectedAt: now().toISOString(), endpoint, healthUrl,
    deployment: {
      status: deploymentResponse?.found ? (latest ? 'available' : 'none') : 'unavailable',
      id: safeLabel(latest?.id, 80), createdOn: safeLabel(latest?.created_on, 50), source: safeLabel(latest?.source, 60), versions,
    },
    settings: {
      status: settings ? 'available' : 'unavailable', compatibilityDate: safeLabel(settings?.compatibility_date, 20),
      compatibilityFlags: flags, usageModel: safeLabel(settings?.usage_model, 40),
      observabilityEnabled: typeof settings?.observability?.enabled === 'boolean' ? settings.observability.enabled : null,
      bindings,
    },
    health,
  };
}
