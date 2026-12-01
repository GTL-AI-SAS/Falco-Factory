const ACCOUNT_ID = /^[a-f0-9]{32}$/i;
const WORKER_NAME = /^falco-[a-z0-9](?:[a-z0-9-]{0,55}[a-z0-9])?$/;
const FOLDER = /^[a-z][a-z0-9-]{1,61}[a-z0-9]$/;
const CONNECTION_REFERENCE = /^[^\u0000-\u001f\u007f]{1,64}$/;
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
const requireFolder = folder => {
  if (typeof folder !== 'string' || !FOLDER.test(folder)) throw new Error('Choose a valid local Falco project folder.');
  return folder;
};
const withProfile = (query, profile) => {
  if (profile) query.set('authProfile', profile);
  return query;
};
const validAccount = value => typeof value === 'string' && ACCOUNT_ID.test(value);
const connectionName = connection => clipped(connection?.name || (connection?.authProfile ? connection.authProfile : 'Legacy default'), 80);

/** Resolve friendly Studio connection names to verified Wrangler profiles without guessing. */
export function createCloudflareConnectionResolver({ api, getRemoteSelection = () => ({}),
  getSelectedAuthProfile = () => '', getConnectionSelection = () => ({}) } = {}) {
  if (typeof api !== 'function') throw new TypeError('Cloudflare connection resolution requires the local Studio API client.');

  const readSelection = callback => {
    try {
      const value = callback?.() || {};
      return {
        authProfile: typeof value.authProfile === 'string' ? value.authProfile : '',
        accountId: validAccount(value.accountId) ? value.accountId : '',
        invalidAccountId: typeof value.accountId === 'string' && value.accountId.trim() !== '' && !validAccount(value.accountId.trim()),
        connectionName: typeof value.connectionName === 'string' ? clipped(value.connectionName, 80) : ''
      };
    } catch { return { authProfile:'', accountId:'', invalidAccountId:false, connectionName:'' }; }
  };

  async function list(signal) {
    let result;
    try { result = await api('/api/connections', { signal }); }
    catch (error) { throw new Error(`Studio could not read its configured Cloudflare connections: ${safeError(error)}. No profile was inferred.`); }
    if (!Array.isArray(result?.connections)) throw new Error('Studio could not read its configured Cloudflare connections. No profile was inferred.');
    return result.connections.map(item => ({
      ...item,
      authProfile: typeof item?.authProfile === 'string' ? item.authProfile : '',
      name: connectionName(item)
    }));
  }

  function findConnection(value, connections) {
    const needle = String(value ?? '').trim();
    if (!needle || needle.toLowerCase() === 'legacy default') {
      const defaults = connections.filter(item => item.authProfile === '');
      if (defaults.length > 1) throw new Error('More than one default Cloudflare connection is configured. Resolve the duplicate in Connections before continuing.');
      return defaults[0] || null;
    }
    // The model sometimes echoes the display label from the confirmation UI. Treat
    // the exact legacy label as the empty/default profile, never as a named profile.
    if (needle.toLowerCase() === 'legacy default') return connections.find(item => item.authProfile === '') || null;
    const byProfile = connections.filter(item => item.authProfile === needle);
    if (byProfile.length === 1) return byProfile[0];
    if (byProfile.length > 1) throw new Error(`More than one configured connection uses Wrangler profile ${clipped(needle,64)}. Resolve the duplicate in Connections.`);
    const byName = connections.filter(item => item.name.toLowerCase() === needle.toLowerCase());
    if (byName.length === 1) return byName[0];
    if (byName.length > 1) throw new Error(`More than one Cloudflare connection is named ${clipped(needle,80)}. Rename the connections in Studio before continuing.`);
    return null;
  }

  async function verify(connection, accountId, signal) {
    const label = connectionName(connection);
    if (connection.available === false) return { ok:false, connection, diagnostic:null, reason:`${label} is unavailable in Wrangler.` };
    let diagnostic;
    try {
      diagnostic = await api('/api/connections/verify', {
        method:'POST',
        data:{ authProfile:connection.authProfile, ...(accountId ? { accountId } : {}) },
        signal
      });
    } catch (error) {
      return { ok:false, connection, diagnostic:null, reason:`${label} could not be verified: ${safeError(error)}.` };
    }
    const accounts = Array.isArray(diagnostic?.accounts)
      ? diagnostic.accounts.filter(item => validAccount(item?.id)) : [];
    const account = accountId ? accounts.find(item => item.id.toLowerCase() === accountId.toLowerCase()) : null;
    const secure = !connection.authProfile || (diagnostic?.authMethod === 'oauth' && diagnostic?.secureStorage === true);
    const ok = diagnostic?.connected === true && diagnostic?.factoryCompatible === true && secure && (!accountId || Boolean(account));
    let reason = '';
    if (diagnostic?.connected !== true) reason = `${label} is not authenticated.`;
    else if (connection.authProfile && !secure) reason = `${label} does not have verified OAuth credentials in secure OS storage. ${clipped(diagnostic?.recommendation || '',150)}`;
    else if (diagnostic?.factoryCompatible !== true) reason = `${label} is not compatible with Falco Factory. ${clipped(diagnostic?.recommendation || '',150)}`;
    else if (accountId && !account) reason = `${label} does not have verified access to account ${maskAccount(accountId)}.`;
    return { ok, connection, diagnostic, accounts, account, reason };
  }

  const selectedProfile = () => {
    const remote = readSelection(getRemoteSelection);
    if (remote.authProfile) return remote.authProfile;
    try { return String(getSelectedAuthProfile?.() ?? ''); } catch { return ''; }
  };

  function accountChoices(checks) {
    const choices = new Map();
    for (const check of checks) for (const account of check.accounts || []) {
      const key = account.id.toLowerCase();
      if (!choices.has(key)) choices.set(key, { id:account.id, name:clipped(account.name || 'Cloudflare account',80), connections:[] });
      const choice = choices.get(key);
      if (!choice.connections.includes(connectionName(check.connection))) choice.connections.push(connectionName(check.connection));
    }
    return [...choices.values()];
  }

  async function resolve({ authProfile, accountId, signal, requireAccount = true, purpose = 'Cloudflare operation' } = {}) {
    if (authProfile !== undefined && authProfile !== null && (typeof authProfile !== 'string' || (authProfile.trim() && !CONNECTION_REFERENCE.test(authProfile)))) {
      throw new Error('The requested Cloudflare connection name or Wrangler profile is invalid.');
    }
    const requestedProfile = typeof authProfile === 'string' ? authProfile.trim() : '';
    const requestedAccount = accountId ? requireAccountId(accountId) : '';
    const connections = await list(signal);
    const remote = readSelection(getRemoteSelection);
    const connectionPanel = readSelection(getConnectionSelection);
    if (remote.invalidAccountId) throw new Error('The Account ID entered in the Cloudflare Workers panel is invalid. Correct it or clear the manual override before continuing.');
    if (connectionPanel.invalidAccountId) throw new Error('The Account ID selected in Connections is invalid. Refresh the verified account list before continuing.');
    const preferred = remote.authProfile || connectionPanel.authProfile || selectedProfile();

    // A named connection supplied by the Copilot is explicit. Friendly names such as
    // "fox-main" are resolved locally; a failed explicit choice never falls through.
    if (requestedProfile) {
      const connection = findConnection(requestedProfile, connections);
      if (!connection) throw new Error(`Cloudflare connection "${clipped(requestedProfile,80)}" is not configured in Studio. Open Connections and verify an existing connection; do not enter a Wrangler profile manually.`);
      if (connection.available === false) throw new Error(`Cloudflare connection ${connection.name} is unavailable. Refresh Connections in Studio; no other profile was substituted.`);
      const panelAccount = remote.accountId && remote.authProfile === connection.authProfile ? remote.accountId : '';
      let targetAccount = requestedAccount || panelAccount;
      let checked = await verify(connection, targetAccount, signal);
      if (!checked.ok) throw new Error(`${checked.reason} No other connection or account was substituted.`);
      if (!targetAccount && requireAccount) {
        if (checked.accounts.length === 1) targetAccount = checked.accounts[0].id;
        else if (checked.accounts.length > 1) {
          const options = checked.accounts.slice(0,8).map(item => `${clipped(item.name || 'Cloudflare account',60)} (${maskAccount(item.id)})`).join('; ');
          throw new Error(`${connection.name} has multiple verified Cloudflare accounts. Select one in the Cloudflare Workers panel. Available accounts: ${options}.`);
        } else throw new Error(`${connection.name} has no verified Cloudflare account available for this ${purpose}.`);
        checked = await verify(connection, targetAccount, signal);
        if (!checked.ok) throw new Error(`${checked.reason} No fallback was attempted.`);
      }
      return { authProfile:connection.authProfile, accountId:targetAccount || checked.diagnostic?.selectedAccount || '',
        connectionName:connection.name, diagnostic:checked.diagnostic, connection };
    }

    // If the remote Workers panel already has an exact account and connection selected,
    // that is the authoritative context when the action omitted both values.
    if (!requestedAccount && remote.accountId) {
      const connection = findConnection(remote.authProfile, connections);
      if (!connection) throw new Error('The connection selected in the Cloudflare Workers panel is no longer configured. Refresh Connections before continuing.');
      const checked = await verify(connection, remote.accountId, signal);
      if (!checked.ok) throw new Error(`${checked.reason} The selected panel target was not replaced with another connection.`);
      return { authProfile:connection.authProfile, accountId:remote.accountId, connectionName:connection.name, diagnostic:checked.diagnostic, connection };
    }

    // A named connection selected in the remote panel is authoritative even when the
    // account dropdown has not yet been populated. Its single verified account can be
    // selected automatically; multiple accounts still require an explicit choice.
    if (!requestedAccount && remote.authProfile) {
      const connection = findConnection(remote.authProfile, connections);
      if (!connection) throw new Error('The connection selected in the Cloudflare Workers panel is no longer configured. Refresh Connections before continuing.');
      const checked = await verify(connection, '', signal);
      if (!checked.ok) throw new Error(`${checked.reason} The selected panel connection was not replaced with another profile.`);
      if (!requireAccount) return { authProfile:connection.authProfile, accountId:checked.diagnostic?.selectedAccount || '', connectionName:connection.name, diagnostic:checked.diagnostic, connection };
      if (checked.accounts.length === 1) {
        const chosenAccount = checked.accounts[0].id;
        const confirmed = await verify(connection, chosenAccount, signal);
        if (!confirmed.ok) throw new Error(`${confirmed.reason} No fallback was attempted.`);
        return { authProfile:connection.authProfile, accountId:chosenAccount, connectionName:connection.name, diagnostic:confirmed.diagnostic, connection };
      }
      if (checked.accounts.length > 1) {
        const options = checked.accounts.slice(0,8).map(item => `${clipped(item.name || 'Cloudflare account',60)} (${maskAccount(item.id)})`).join('; ');
        throw new Error(`${connection.name} has multiple verified Cloudflare accounts. Select one in the Cloudflare Workers panel. Available accounts: ${options}.`);
      }
      throw new Error(`${connection.name} has no verified Cloudflare account available for this ${purpose}.`);
    }

    // If the user has an exact target selected in Connections diagnostics and the
    // Workers panel has no target, reuse that verified selection rather than asking again.
    if (!requestedAccount && (connectionPanel.accountId || connectionPanel.authProfile)) {
      const connection = findConnection(connectionPanel.authProfile, connections);
      if (!connection) throw new Error('The connection selected in Connections is no longer configured. Refresh Connections before continuing.');
      let targetAccount = connectionPanel.accountId;
      let checked = await verify(connection, targetAccount, signal);
      if (!checked.ok) throw new Error(`${checked.reason} The Connections selection was not replaced with another profile.`);
      if (!targetAccount && requireAccount) {
        if (checked.accounts.length === 1) targetAccount = checked.accounts[0].id;
        else if (checked.accounts.length > 1) {
          const options = checked.accounts.slice(0,8).map(item => `${clipped(item.name || 'Cloudflare account',60)} (${maskAccount(item.id)})`).join('; ');
          throw new Error(`${connection.name} has multiple verified Cloudflare accounts. Select one in the Cloudflare Workers panel. Available accounts: ${options}.`);
        } else throw new Error(`${connection.name} has no verified Cloudflare account available for this ${purpose}.`);
        checked = await verify(connection, targetAccount, signal);
        if (!checked.ok) throw new Error(`${checked.reason} No fallback was attempted.`);
      }
      return { authProfile:connection.authProfile, accountId:targetAccount || checked.diagnostic?.selectedAccount || '',
        connectionName:connection.name, diagnostic:checked.diagnostic, connection };
    }

    const candidates = connections.filter(item => item.available !== false);
    if (!candidates.length) throw new Error('No available Cloudflare Connections were found in Studio. Open Connections and verify an existing connection.');
    const targetAccount = requestedAccount || remote.accountId;
    const checks = [];
    // Wrangler profile activation is stateful. Verify profiles sequentially to avoid
    // racing their local authentication contexts.
    for (const connection of candidates) checks.push(await verify(connection, targetAccount, signal));
    let matches = checks.filter(item => item.ok);

    if (targetAccount) {
      if (!matches.length) {
        const reasons = checks.map(item => item.reason).filter(Boolean).join(' ');
        throw new Error(`None of the configured Cloudflare connections has verified access to account ${maskAccount(targetAccount)}. ${clipped(reasons,260)} Check Connections in Studio; no default, environment account or alternate profile was substituted.`);
      }
      if (matches.length > 1) {
        const preferredMatch = matches.find(item => item.connection.authProfile === preferred || item.connection.name.toLowerCase() === preferred.toLowerCase());
        if (preferredMatch) matches = [preferredMatch];
        else {
          const names = matches.map(item => item.connection.name).join(', ');
          throw new Error(`Several verified connections can access account ${maskAccount(targetAccount)}: ${names}. Select one in the Cloudflare Workers panel or specify its friendly connection name.`);
        }
      }
      const chosen = matches[0];
      return { authProfile:chosen.connection.authProfile, accountId:targetAccount, connectionName:chosen.connection.name,
        diagnostic:chosen.diagnostic, connection:chosen.connection };
    }

    const choices = accountChoices(matches);
    if (!choices.length) throw new Error('No configured Cloudflare connection returned a verified account. Refresh Connections and verify an existing profile before continuing.');
    if (choices.length > 1) {
      const options = choices.slice(0,8).map(item => `${item.name} (${maskAccount(item.id)}) via ${item.connections.join('/')}`).join('; ');
      throw new Error(`Several verified Cloudflare accounts are available. Select an account in the Cloudflare Workers panel before this ${purpose}: ${options}.`);
    }
    const onlyAccount = choices[0];
    let accountMatches = matches.filter(item => item.accounts.some(account => account.id.toLowerCase() === onlyAccount.id.toLowerCase()));
    if (accountMatches.length > 1) {
      const preferredMatch = accountMatches.find(item => item.connection.authProfile === preferred || item.connection.name.toLowerCase() === preferred.toLowerCase());
      if (preferredMatch) accountMatches = [preferredMatch];
      else throw new Error(`The account ${onlyAccount.name} is accessible through multiple connections: ${accountMatches.map(item => item.connection.name).join(', ')}. Select the connection in the Cloudflare Workers panel.`);
    }
    const chosen = accountMatches[0];
    return { authProfile:chosen.connection.authProfile, accountId:onlyAccount.id, connectionName:chosen.connection.name,
      diagnostic:chosen.diagnostic, connection:chosen.connection };
  }

  return { list, findConnection, verify, resolve, readSelection };
}

const requireAccountId = accountId => {
  if (!validAccount(accountId)) throw new Error('Choose an exact 32-character Cloudflare account ID.');
  return accountId;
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
    getRemoteSelection = () => ({}),
    getConnectionSelection = () => ({}),
    getManagedProject = () => null,
    getCreateConfig = () => { throw new Error('Create is not available.'); },
    configureCreateForm = () => { throw new Error('Create form configuration is not available in this Studio build.'); },
    getCreateApiKey = () => '',
    clearCreateApiKey = () => {},
    getManageChanges = () => ({changed:false}),
    getManageEdits = () => ({}),
    loadManagedProject = async () => {},
    refreshProjects = async () => {},
    clearManagedProject = async () => {},
  } = context;
  if (typeof api !== 'function') throw new TypeError('Studio Copilot requires the authenticated local Studio API client.');
  const cloudflareConnections = createCloudflareConnectionResolver({ api, getRemoteSelection, getSelectedAuthProfile, getConnectionSelection });

  async function configureCreate({ workerName, provider, business, model }) {
    requireWorker(workerName);
    if (!['anthropic','openai','gemini'].includes(provider)) throw new Error('Choose Anthropic, OpenAI, or Gemini.');
    if (business !== undefined && (typeof business !== 'string' || business.length > 100 || !business.trim())) {
      throw new Error('The optional organization/project label must contain 1–100 characters.');
    }
    if (model !== undefined && (typeof model !== 'string' || model.length > 100 || !model.trim())) {
      throw new Error('The optional model must be an exact model ID under 100 characters.');
    }
    const configured = await configureCreateForm({
      workerName,
      provider,
      ...(business !== undefined ? { business:business.trim() } : {}),
      ...(model !== undefined ? { model:model.trim() } : {})
    });
    const data = {
      workerName,
      provider,
      businessRequired:configured?.businessRequired === true,
      modelRequired:configured?.modelRequired !== false,
      providerKeyRequired:configured?.providerKeyRequired === true,
      configuredFields:clipped(configured?.configuredFields || 'worker name, provider',120),
      business:clipped(configured?.business || '',100),
      model:clipped(configured?.model || '',100)
    };
    const pending = [];
    if (data.businessRequired) pending.push('organization/project name');
    if (data.providerKeyRequired) pending.push('Gemini/provider API key entered locally');
    if (data.modelRequired) pending.push('model selected from the live provider catalog');
    return { ok:true, data,
      message:`Prefilled the Create form for ${workerName} using ${provider}. No project files were generated and no Cloudflare resources were changed.${pending.length ? ` Still required: ${pending.join('; ')}.` : ''}` };
  }

  async function startCurrentProject({ workerName, mode }, { signal } = {}) {
    requireWorker(workerName);
    if (!['generate','deploy','update'].includes(mode)) throw new Error('Choose generate, deploy or update.');
    let payload;
    let provider = '';
    if (mode === 'update') {
      let project = getManagedProject();
      if (!project || project.name !== workerName) {
        const listed = await api('/api/projects', { signal });
        const local = (listed.projects || []).find(item => item.name === workerName);
        if (!local) throw new Error(`No local project is linked to ${workerName}.`);
        await loadManagedProject(local.folder);
        project = getManagedProject();
      }
      if (!project || project.name !== workerName) throw new Error(`Open ${workerName} in Manage before updating it.`);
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
    const project = (listed.projects || []).find(item => item.name === workerName);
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
    'studio.connections.list': async (_params, { signal } = {}) => {
      const [connections, status] = await Promise.all([
        cloudflareConnections.list(signal),
        api('/api/connections/status', { signal }).catch(() => ({}))
      ]);
      const rows = [];
      for (const connection of connections.slice(0,12)) {
        const profile = connection.authProfile ? `Wrangler profile ${connection.authProfile}` : 'legacy default profile';
        if (connection.available === false) {
          rows.push(`${connection.name} [${profile}] · unavailable`);
          continue;
        }
        const checked = await cloudflareConnections.verify(connection, '', signal);
        if (!checked.ok) {
          rows.push(`${connection.name} [${profile}] · ${clipped(checked.reason,110)}${connection.defaultAccountId ? ` · saved default ${maskAccount(connection.defaultAccountId)}` : ''}`);
          continue;
        }
        const accounts = (checked.accounts || []).slice(0,5).map(item => `${clipped(item.name || 'Cloudflare account',45)} (${item.id})`).join('; ');
        rows.push(`${connection.name} [${profile}] · verified${accounts ? ` · accounts: ${accounts}` : ' · no account IDs returned'}`);
      }
      if (connections.length > 12) rows.push(`${connections.length - 12} additional connection(s) omitted.`);
      return { ok:true, data:{
        connectionCount:connections.length,
        profiles:clipped(rows.join('\n') || 'No Wrangler profiles were discovered.',500),
        wranglerStatus:`${status.wranglerReady ? 'ready' : 'not ready'} · expected ${clipped(status.version || 'unknown',30)} · installed ${clipped(status.installedVersion || 'unknown',30)}`
      }, message:'Listed friendly Cloudflare connection names and verified account identifiers. Account IDs are identifiers, not credentials; no OAuth tokens or API secrets were read or returned.' };
    },
    'studio.connections.verify': async ({ authProfile, accountId }, { signal } = {}) => {
      const account = accountId ? requireAccountId(accountId) : '';
      const requested = typeof authProfile === 'string' ? authProfile.trim() : '';
      if (requested || account) {
        const resolved = await cloudflareConnections.resolve({ authProfile:requested || undefined, accountId:account || undefined,
          signal, requireAccount:false, purpose:'connection verification' });
        const diagnostic = resolved.diagnostic;
        return { ok:true, data:{
          authProfile:resolved.authProfile || 'Legacy default',
          accountId:resolved.accountId || '',
          connected:diagnostic?.connected === true && diagnostic?.factoryCompatible === true,
          workersRead:diagnostic?.permissions?.workersRead?.status || 'not_checked'
        }, message:`${resolved.connectionName} verified${resolved.accountId ? ` for account ${maskAccount(resolved.accountId)}` : ''}. ${clipped(diagnostic?.recommendation || 'Connection identity verified.',220)}` };
      }
      const selected = cloudflareConnections.readSelection(getConnectionSelection);
      if (selected.accountId) {
        const resolved = await cloudflareConnections.resolve({ accountId:selected.accountId, signal, requireAccount:false, purpose:'connection verification' });
        const diagnostic = resolved.diagnostic;
        return { ok:true, data:{ authProfile:resolved.authProfile || 'Legacy default', accountId:resolved.accountId,
          connected:diagnostic?.connected === true && diagnostic?.factoryCompatible === true,
          workersRead:diagnostic?.permissions?.workersRead?.status || 'not_checked' },
          message:`${resolved.connectionName} verified for account ${maskAccount(resolved.accountId)}.` };
      }
      const selectedProfile = selected.authProfile || getSelectedAuthProfile();
      if (selectedProfile) {
        const connections = await cloudflareConnections.list(signal);
        const connection = cloudflareConnections.findConnection(selectedProfile, connections);
        if (!connection) throw new Error('The selected Connections panel profile is no longer configured. Refresh Connections.');
        const checked = await cloudflareConnections.verify(connection, '', signal);
        return { ok:true, data:{ authProfile:connection.authProfile || 'Legacy default', accountId:checked.diagnostic?.selectedAccount || '',
          connected:checked.ok, workersRead:checked.diagnostic?.permissions?.workersRead?.status || 'not_checked' },
          message:checked.ok ? `${connection.name} verified. ${clipped(checked.diagnostic?.recommendation || '',220)}` : checked.reason };
      }
      const connections = await cloudflareConnections.list(signal);
      const checks = [];
      for (const connection of connections.filter(item => item.available !== false).slice(0,12)) {
        checks.push(await cloudflareConnections.verify(connection, '', signal));
      }
      const verified = checks.filter(item => item.ok);
      if (verified.length === 1) {
        const item = verified[0], diagnostic = item.diagnostic;
        return { ok:true, data:{ authProfile:item.connection.authProfile || 'Legacy default',
          accountId:diagnostic?.selectedAccount || (item.accounts.length === 1 ? item.accounts[0].id : ''),
          connected:true, workersRead:diagnostic?.permissions?.workersRead?.status || 'not_checked' },
          message:`${item.connection.name} is verified. ${clipped(diagnostic?.recommendation || '',220)}` };
      }
      const summary = verified.map(item => `${item.connection.name}: ${(item.accounts || []).map(a => `${a.name} (${maskAccount(a.id)})`).join(', ') || 'connected; no account selected'}`).join('; ');
      return { ok:true, data:{ authProfile:verified.length ? 'multiple' : 'none', accountId:'', connected:verified.length > 0,
        workersRead:verified.length ? 'See verified connection summary' : 'not_checked' },
        message:verified.length ? `Verified ${verified.length} Cloudflare connection(s): ${clipped(summary,250)}. Specify a friendly connection name and account if an operation needs disambiguation.`
          : 'No configured Cloudflare connection passed verification. Review the Connections panel; no profile or account was inferred.' };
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
      const resolved = await cloudflareConnections.resolve({ authProfile, accountId, signal, requireAccount:true, purpose:'Worker discovery' });
      const query = withProfile(new URLSearchParams({accountId:resolved.accountId}),resolved.authProfile);
      const result = await api('/api/cloudflare/workers?' + query.toString(), { signal });
      const names = (result.workers || []).slice(0,25).map(item => `${clipped(item.name,63)}${item.source === 'linked' ? ' (linked locally)' : ''}`).join('\n');
      return { ok:true, data:{ accountId:result.accountId || resolved.accountId, workerCount:(result.workers || []).length,
        workerNames:clipped(names || 'No falco-* Workers found in this account.',700), inventoryComplete:result.inventoryComplete === true },
        message:`Cloudflare inventory checked for account ${maskAccount(result.accountId || resolved.accountId)} via ${resolved.connectionName}. Only falco-* Workers are included.` };
    },
    'studio.worker.inspect': async ({ authProfile, accountId, workerName }, { signal } = {}) => {
      const resolved = await cloudflareConnections.resolve({ authProfile, accountId, signal, requireAccount:true, purpose:'Worker inspection' });
      const account = resolved.accountId, name = requireWorker(workerName);
      const query = withProfile(new URLSearchParams({accountId:account,name}),resolved.authProfile);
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
      const resolved = await cloudflareConnections.resolve({ authProfile, accountId, signal, requireAccount:true, purpose:'Worker load' });
      const account = resolved.accountId, name = requireWorker(workerName);
      const result = await api('/api/cloudflare/workers/load', { method:'POST', data:{accountId:account,name,authProfile:resolved.authProfile}, signal });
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
    'studio.create.configure': configureCreate,
    'studio.project.run_current': startCurrentProject,
    'studio.project.delete_local': deleteLocalProject,
    'studio.test_lab.start': startTestLab
  };
}
