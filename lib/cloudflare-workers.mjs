/**
 * Read-only discovery of Falco-prefixed Workers using the official Cloudflare REST API.
 * Wrangler remains responsible for OAuth/token retrieval and every deployment.
 * No Cloudflare credentials are returned to the browser or persisted here.
 */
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
    if (typeof name !== 'string' || !WORKER_NAME.test(name) || !name.startsWith('falco-') || seen.has(name)) continue;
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
  return workers.filter(w => typeof w?.name === 'string' && w.name.startsWith('falco-')).map(w => {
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
        !project.name.startsWith('falco-') || project.accountId?.toLowerCase() !== accountId.toLowerCase() ||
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
