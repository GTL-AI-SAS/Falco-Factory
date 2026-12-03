const ACCOUNT_ID = /^[a-f0-9]{32}$/i;
const WORKER_NAME = /^falco-[a-z0-9](?:[a-z0-9-]{0,55}[a-z0-9])?$/;
const FOLDER = /^[a-z][a-z0-9-]{1,61}[a-z0-9]$/;
const PROFILE = /^(?:[a-zA-Z0-9_][a-zA-Z0-9_-]{0,63})?$/;
const TERMINAL_JOBS = new Set(['generated','deployed','updated','restored','partial','failed','cancelled','interrupted','ready','checked']);

const clipped = (value, max = 480) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const maskAccount = value => ACCOUNT_ID.test(value ?? '') ? `${value.slice(0,6)}…${value.slice(-4)}` : 'not assigned';
const safeError = error => {
  const value = clipped(error?.message || 'Studio could not complete the request.', 300);
  return /(?:bearer\s+\S+|api[_ -]?key|secret|password|authorization|token\s*[:=])/i.test(value)
    ? 'Studio rejected the request. Check the relevant Studio panel for a safe diagnostic.'
    : value.replace(/\b[a-f0-9]{40,}\b/gi, '[redacted]');
};
const requireWorker = name => {
  if (typeof name !== 'string' || !WORKER_NAME.test(name)) throw new Error('Choose an exact Worker name beginning with falco-.');
  return name;
};
const requireAccount = accountId => {
  if (typeof accountId !== 'string' || !ACCOUNT_ID.test(accountId)) throw new Error('Choose an exact 32-character Cloudflare account ID.');
  return accountId;
};
const requireFolder = folder => {
  if (typeof folder !== 'string' || !FOLDER.test(folder)) throw new Error('Choose a valid local Falco project folder.');
  return folder;
};
const profileFor = (provided, getSelectedAuthProfile) => {
  const value = provided === undefined ? (getSelectedAuthProfile?.() ?? '') : provided;
  if (typeof value !== 'string' || !PROFILE.test(value)) throw new Error('The selected Wrangler profile is invalid.');
  return value;
};
const withProfile = (query, profile) => {
  if (profile) query.set('authProfile', profile);
  return query;
};
const wait = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(new DOMException('Aborted','AbortError'));
  const timer = setTimeout(done, ms);
  function done() { signal?.removeEventListener('abort', abort); resolve(); }
  function abort() { clearTimeout(timer); signal?.removeEventListener('abort', abort); reject(new DOMException('Aborted','AbortError')); }
  signal?.addEventListener('abort', abort, { once:true });
});

async function pollJob(api, id, signal, timeoutMs = 110000) {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return { unknown:true };
  const deadline = Date.now() + timeoutMs;
  try {
    while (Date.now() < deadline) {
      const result = await api(`/api/jobs/${encodeURIComponent(id)}`, { signal });
      const job = result?.job;
      if (!job || typeof job.status !== 'string') return { unknown:true };
      if (TERMINAL_JOBS.has(job.status)) return { job };
      await wait(700, signal);
    }
  } catch (error) {
    if (!signal?.aborted) throw error;
    // If the widget closes or its action times out, request cancellation through
    // Studio's existing job controller. The final outcome remains unconfirmed.
    await api(`/api/jobs/${encodeURIComponent(id)}/cancel`, { method:'POST', data:{} }).catch(() => {});
    return { unknown:true };
  }
  return { unknown:true };
}

function jobOutcome(job, workerName) {
  if (!job) return { code:'job_missing', message:'Studio accepted the operation but did not return its final state. Inspect the operation before retrying.' };
  if (['failed','partial','cancelled','interrupted'].includes(job.status)) {
    return { ok:false, code:job.status === 'partial' ? 'operation_partial' : 'operation_failed',
      message:job.status === 'partial'
        ? 'Studio reports a partial operation. Inspect the deployment log and live Cloudflare state before retrying.'
        : `Studio reports that the operation ended with status ${job.status}. Inspect the operation log before retrying.` };
  }
  if (!['generated','deployed','updated','restored','ready','checked'].includes(job.status)) {
    return { code:'job_unconfirmed', message:'The operation outcome is not confirmed. Inspect its status before retrying.' };
  }
  const data = {
    workerName,
    status: job.status,
    url: typeof job.url === 'string' ? clipped(job.url, 300) : '',
    accountId: typeof job.accountId === 'string' && ACCOUNT_ID.test(job.accountId) ? job.accountId : ''
  };
  let message = job.status === 'generated'
    ? 'Local project files were generated. No Cloudflare deployment was performed.'
    : `Studio completed ${job.operation || job.status} for ${workerName}.`;
  if (job.readiness && job.readiness !== 'ready') message += ' Deployment succeeded, but post-deployment verification is incomplete; review the verification details before treating the Worker as ready.';
  return { ok:true, data, message };
}

export function createStudioCopilotHandlers(context = {}) {
  const {
    api,
    navigate = () => false,
    getSelectedAuthProfile = () => '',
    getSelectedCloudflareContext = () => ({}),
    getManagedProject = () => null,
    getCreateConfig = () => { throw new Error('Create is not available.'); },
    configureCreate = () => ({ ok:false, code:'create_unavailable', message:'The Create form cannot be configured from this Studio session.' }),
    getCreateApiKey = () => '',
    clearCreateApiKey = () => {},
    getManageChanges = () => ({changed:false}),
    getManageEdits = () => ({}),
    loadManagedProject = async () => {},
    refreshProjects = async () => {},
    clearManagedProject = async () => {},
  } = context;
  if (typeof api !== 'function') throw new TypeError('Studio Copilot requires the authenticated local Studio API client.');

  async function startCurrentProject({ workerName, mode }, { signal } = {}) {
    requireWorker(workerName);
    if (!['generate','deploy','update'].includes(mode)) throw new Error('Choose generate, deploy or update.');
    let payload;
    let provider = '';
    if (mode === 'update') {
      const project = getManagedProject();
      if (!project || project.name !== workerName) throw new Error(`Open ${workerName} in Manage before confirming its unsaved edits.`);
      const changes = getManageChanges();
      const edits = getManageEdits();
      if (changes.actionsInvalid) throw new Error('The Actions manifest has invalid JSON. Fix it in Manage before updating.');
      if (!changes.changed && !edits.sections) throw new Error(`There are no unsaved changes to publish for ${workerName}.`);
      payload = { mode:'update', folder:requireFolder(project.folder), revision:project.revision, ...edits };
      provider = project.provider;
    } else {
      const config = getCreateConfig({ requireAccount:mode === 'deploy' });
      if (!config || config.name !== workerName) throw new Error(`The Create form currently targets ${config?.name || 'no Worker'}. It does not match ${workerName}.`);
      payload = { ...config, mode };
      provider = config.provider;
      if (mode === 'deploy') {
        const key = getCreateApiKey();
        if (key) payload.apiKey = key;
      }
    }
    const started = await api('/api/jobs', { method:'POST', data:payload, signal });
    if (mode === 'deploy' && payload.apiKey) clearCreateApiKey();
    const final = await pollJob(api, started?.job?.id, signal);
    if (final.unknown) return { code:'job_unconfirmed', message:'Studio accepted the operation, but its final state could not be confirmed. Inspect the deployment log and Cloudflare before retrying.' };
    const outcome = jobOutcome(final.job, workerName);
    try {
      await refreshProjects();
      if (mode === 'update' && outcome.ok) await loadManagedProject(getManagedProject()?.folder || payload.folder);
    } catch { /* The operation result remains authoritative; the UI can be refreshed separately. */ }
    return outcome;
  }

  async function deleteLocalProject({ workerName, acknowledge }) {
    requireWorker(workerName);
    if (acknowledge !== 'DELETE LOCAL COPY') throw new Error('Local deletion requires the exact DELETE LOCAL COPY acknowledgement.');
    const listed = await api('/api/projects');
    const matching = (listed.projects || []).filter(item => item.name === workerName);
    if (matching.length > 1) throw new Error('Multiple local copies have this Worker name. Select and delete the exact folder in Manage.');
    const project = matching[0];
    if (!project) throw new Error(`No local copy of ${workerName} was found. Nothing was deleted.`);
    const detail = await api(`/api/projects/${encodeURIComponent(requireFolder(project.folder))}`);
    const current = detail.project;
    if (!current || current.name !== workerName || !/^[a-f0-9]{64}$/.test(current.revision || '')) throw new Error('The local project identity could not be verified. Nothing was deleted.');
    const result = await api(`/api/projects/${encodeURIComponent(project.folder)}/delete-local`, {
      method:'POST',
      data:{ acknowledge, name:workerName, confirmName:workerName, revision:current.revision }
    });
    try {
      await refreshProjects();
      if (getManagedProject()?.folder === project.folder) await clearManagedProject();
    } catch { /* Deletion is confirmed by the API; a later project-list refresh can update the UI. */ }
    return { ok:true, data:{ workerName, localDeleted:true, cloudflareWorkerRetained:result.cloudflareWorkerRetained === true },
      message:`The local copy of ${workerName} was deleted. Its Cloudflare Worker was retained and was not changed.` };
  }

  async function startTestLab({ folder, acknowledge }, { signal } = {}) {
    requireFolder(folder);
    if (acknowledge !== 'START ISOLATED TEST') throw new Error('Test Lab requires the exact START ISOLATED TEST acknowledgement.');
    const status = await api('/api/test-lab/status', { signal });
    if (status.hasEnvironmentKey !== true) return { ok:false, code:'test_lab_key_missing',
      message:'The dedicated FALCO_TEST_LAB_API_KEY is not configured in this Studio process. Configure it locally before starting Test Lab; never paste it into chat.' };
    const eligibility = await api(`/api/test-lab/projects/${encodeURIComponent(folder)}/eligibility`, { signal });
    if (eligibility.eligible !== true || typeof eligibility.revision !== 'string') {
      return { ok:false, code:'test_lab_not_eligible', message:clipped(eligibility.reason || 'This project is not eligible for an isolated Test Lab session.',300) };
    }
    const started = await api('/api/test-lab/start', { method:'POST', data:{ folder, revision:eligibility.revision }, signal });
    const final = await pollJob(api, started?.job?.id, signal, 115000);
    if (final.unknown) return { code:'test_lab_unconfirmed', message:'Test Lab started, but its final state could not be confirmed. Check Test Lab status and cleanup state before starting another session.' };
    if (final.job.status !== 'ready') return { ok:false, code:'test_lab_failed',
      message:'Test Lab did not reach its verified ready state. Inspect Test Lab status and any cleanup_required or emergency state before retrying.' };
    const after = await api('/api/test-lab/status', { signal });
    const session = (after.sessions || []).find(item => item.folder === folder && item.state === 'ready');
    if (!session) return { code:'test_lab_session_unconfirmed', message:'The Test Lab job completed, but Studio could not identify its ready session. Inspect Test Lab status before retrying.' };
    return { ok:true, data:{ workerName:session.workerName, previewName:session.previewName, state:session.state, previewUrl:session.previewUrl || '' },
      message:'The isolated Preview is ready and verified. Production was not deployed. Provider usage may have been incurred.' };
  }

  return {
    'studio.navigate': async ({ view }) => {
      if (!['create','manage','connections'].includes(view) || navigate(view) !== true) return { ok:false, code:'navigation_blocked', message:'Studio could not open that workspace. An active Test Lab or operation may be blocking navigation.' };
      return { ok:true, data:{ view }, message:`Opened the ${view} workspace.` };
    },
    'studio.create.configure': async ({ workerName, provider, business, model }) => {
      const name = requireWorker(workerName);
      if (!['anthropic','openai','gemini'].includes(provider)) throw new Error('Choose Anthropic, OpenAI or Gemini.');
      if (business !== undefined && (typeof business !== 'string' || business.length > 100 || /[\u0000-\u001f\u007f]/.test(business))) throw new Error('Business/project label must be plain text up to 100 characters.');
      if (model !== undefined && (typeof model !== 'string' || model.length > 100 || /[\u0000-\u001f\u007f]/.test(model))) throw new Error('Model must be plain text up to 100 characters.');
      const result = configureCreate({ workerName:name, provider, ...(business !== undefined ? { business } : {}), ...(model !== undefined ? { model } : {}) });
      if (!result || result.ok !== true) return { ok:false, code:result?.code || 'create_configuration_failed', message:clipped(result?.message || 'Studio could not populate the Create form.',300) };
      const data = result.data || {};
      const configuredFields = Array.isArray(data.configuredFields)
        ? data.configuredFields.filter(field => ['workerName','provider','business','model'].includes(field)).slice(0,4)
        : ['workerName','provider'];
      return { ok:true, data:{
        workerName:name,
        provider,
        businessRequired:data.businessRequired === true,
        modelRequired:data.modelRequired === true,
        providerKeyRequired:data.providerKeyRequired === true,
        configuredFields:configuredFields.join(','),
        ...(typeof data.business === 'string' && data.business ? { business:clipped(data.business,100) } : {}),
        ...(typeof data.model === 'string' && data.model ? { model:clipped(data.model,100) } : {})
      }, message:clipped(result.message || 'The Create form was populated. No files were generated and nothing was deployed.',300) };
    },
    'studio.connections.list': async (_params, { signal } = {}) => {
      const [listed, status] = await Promise.all([
        api('/api/connections', { signal }),
        api('/api/connections/status', { signal }).catch(() => ({}))
      ]);
      const rows = (listed.connections || []).slice(0,20).map(item => {
        const label = item.name || item.authProfile || 'Legacy default';
        const profile = item.authProfile || 'legacy default';
        const availability = item.available === false ? 'unavailable' : 'available';
        const verified = item.lastVerifiedAt ? `last verified ${clipped(item.lastVerifiedAt,40)}` : 'not yet verified';
        const defaultAccount = item.defaultAccountId ? `default account ${maskAccount(item.defaultAccountId)}` : 'no saved default account';
        return `${clipped(label,70)} [${clipped(profile,64)}] · ${availability} · ${verified} · ${defaultAccount}`;
      }).join('\n');
      return { ok:true, data:{
        connectionCount:(listed.connections || []).length,
        profiles:clipped(rows || 'No Wrangler profiles were discovered.',700),
        wranglerStatus:`${status.wranglerReady ? 'ready' : 'not ready'} · expected ${clipped(status.version || 'unknown',30)} · installed ${clipped(status.installedVersion || 'unknown',30)}`
      }, message:'Listed safe Wrangler profile metadata. No credential values were read or returned.' };
    },
    'studio.connections.verify': async ({ authProfile, accountId }, { signal } = {}) => {
      const profile = profileFor(authProfile,getSelectedAuthProfile);
      const account = accountId ? requireAccount(accountId) : '';
      const result = await api('/api/connections/verify', { method:'POST', data:{ authProfile:profile, ...(account ? {accountId:account} : {}) }, signal });
      return { ok:result.connected === true && result.permissions?.workersRead?.status === 'passed', data:{
        authProfile:profile || 'Legacy default',
        accountId:result.selectedAccount || '',
        connected:result.connected === true,
        workersRead:result.permissions?.workersRead?.status || 'not_checked'
      }, message:clipped(result.recommendation || (result.connected ? 'Connection identity verified.' : 'Connection could not be verified.'),300) };
    },
    'studio.projects.list': async (_params, { signal } = {}) => {
      const result = await api('/api/projects', { signal });
      const projects = (result.projects || []).slice(0,12).map(item =>
        `${clipped(item.name,63)} · folder ${clipped(item.folder,63)} · ${clipped(item.business,70)} · ${clipped(item.provider,20)}/${clipped(item.model,80)} · account ${maskAccount(item.accountId)}`
      ).join('\n');
      return { ok:true, data:{ projectCount:(result.projects || []).length, projects:clipped(projects || 'No local Falco projects are present.',700) },
        message:'Listed local Factory projects. This is local metadata, not a live Cloudflare inventory.' };
    },
    'studio.project.inspect': async ({ folder }, { signal } = {}) => {
      const result = await api(`/api/projects/${encodeURIComponent(requireFolder(folder))}`, { signal });
      const p = result.project;
      if (!p || !WORKER_NAME.test(p.name || '')) throw new Error('The local project could not be verified as a Falco Worker.');
      return { ok:true, data:{ workerName:p.name, provider:p.provider, model:p.model, knowledgeMode:p.knowledgeMode, accountId:p.accountId || '' },
        message:'Read the local project configuration. Knowledge contents, action definitions and credentials were not returned.' };
    },
    'studio.workers.discover': async ({ authProfile, accountId }, { signal } = {}) => {
      const selected = getSelectedCloudflareContext?.() || {};
      const profile = profileFor(authProfile, () => selected.authProfile || getSelectedAuthProfile());
      const account = accountId ? requireAccount(accountId) : (selected.accountId ? requireAccount(selected.accountId) : '');
      if (!account) throw new Error('Select the exact Cloudflare account in the Manage Workers panel or provide an accountId from verified connection context. No default account will be substituted.');
      const query = withProfile(new URLSearchParams({ accountId:account }),profile);
      const suffix = query.size ? '?' + query.toString() : '';
      const result = await api('/api/cloudflare/workers' + suffix, { signal });
      const resolvedAccount = requireAccount(result.accountId);
      if (resolvedAccount.toLowerCase() !== account.toLowerCase()) throw new Error('Cloudflare account mismatch. Inventory was not accepted.');
      const names = (result.workers || []).slice(0,25).map(item => `${clipped(item.name,63)}${item.source === 'linked' ? ' (linked locally)' : ''}`).join('\n');
      return { ok:true, data:{ accountId:resolvedAccount, workerCount:(result.workers || []).length,
        workerNames:clipped(names || 'No falco-* Workers found in this account.',700), inventoryComplete:result.inventoryComplete === true },
        message:`Cloudflare inventory checked for account ${maskAccount(resolvedAccount)}. Only falco-* Workers are included.` };
    },
    'studio.worker.inspect': async ({ authProfile, accountId, workerName }, { signal } = {}) => {
      const profile = profileFor(authProfile,getSelectedAuthProfile);
      const account = requireAccount(accountId), name = requireWorker(workerName);
      const query = withProfile(new URLSearchParams({accountId:account,name}),profile);
      const result = await api('/api/cloudflare/workers/inspect?' + query.toString(), { signal });
      const versions = result.deployment?.versions || [];
      const bindings = result.settings?.bindings || [];
      return { ok:true, data:{
        workerName:name,
        healthStatus:`${result.health?.status || 'unavailable'}${Number.isInteger(result.health?.httpStatus) ? ` · HTTP ${result.health.httpStatus}` : ''}`,
        runtimeVersion:result.health?.runtimeVersion || '',
        activeVersion:clipped(versions.slice(0,4).map(item => `${clipped(item.id,50)} (${item.percentage ?? 'unknown'}%)`).join(', ') || 'not available',260),
        endpoint:result.endpoint || '',
        bindingsSummary:clipped(bindings.slice(0,12).map(item => `${clipped(item.name,50)}: ${clipped(item.type,24)}`).join(', ') || 'No public binding metadata available.',500)
      }, message:'Inspected Cloudflare metadata and /health. Binding values and secrets were not returned.' };
    },
    'studio.worker.load': async ({ authProfile, accountId, workerName }, { signal } = {}) => {
      const selected = getSelectedCloudflareContext?.() || {};
      const profile = profileFor(authProfile, () => selected.authProfile || getSelectedAuthProfile());
      const account = accountId ? requireAccount(accountId) : requireAccount(selected.accountId);
      const name = requireWorker(workerName);
      const result = await api('/api/cloudflare/workers/load', { method:'POST', data:{accountId:account,name,authProfile:profile}, signal });
      try {
        await refreshProjects();
        if (result.folder && navigate('manage')) await loadManagedProject(result.folder);
      } catch { /* The remote read/import result remains authoritative; the UI can be refreshed separately. */ }
      return { ok:true, data:{ workerName:name, folder:result.folder || '', status:result.status || 'loaded', remoteResourcesChanged:false },
        message:'The Worker was linked into local Factory source. No Cloudflare Worker or deployment was modified.' };
    },
    'studio.project.remote_state': async ({ folder }, { signal } = {}) => {
      const projectFolder = requireFolder(folder);
      const [result, local] = await Promise.all([
        api(`/api/projects/${encodeURIComponent(projectFolder)}/remote-state`, { signal }),
        api(`/api/projects/${encodeURIComponent(projectFolder)}`, { signal })
      ]);
      const versions = result.current?.versions || [];
      return { ok:true, data:{
        workerName:local.project?.name || getManagedProject()?.name || '',
        status:result.status || 'unavailable',
        activeVersion:versions.slice(0,5).map(item => `${clipped(item.id,80)} (${item.percentage ?? 'unknown'}%)`).join(', ') || 'not available',
        changeSummary:result.status === 'changed' ? `Changed fields: ${(result.fields || []).map(x=>clipped(x,60)).join(', ') || 'unknown'}` : `Remote state: ${result.status || 'unavailable'}`
      }, message:'Compared the live Cloudflare state with the saved Factory baseline. No remote changes were made.' };
    },
    'studio.project.operations': async ({ workerName }, { signal } = {}) => {
      const name = requireWorker(workerName);
      const result = await api('/api/operations?name=' + encodeURIComponent(name), { signal });
      const rows = result.operations || [];
      const latest = rows[0];
      return { ok:true, data:{
        workerName:name, operationCount:rows.length,
        latestOperation:latest ? `${clipped(latest.operation || latest.mode || 'operation',80)} · ${clipped(latest.createdAt,40)}` : 'No retained operation history.',
        latestStatus:latest?.status || 'none'
      }, message:'Read the bounded local operation timeline. It may be empty when history is disabled or expired.' };
    },
    'studio.project.run_current': startCurrentProject,
    'studio.project.delete_local': deleteLocalProject,
    'studio.test_lab.start': startTestLab
  };
}
