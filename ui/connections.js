/* Cloudflare Connections workspace. Only non-secret metadata is rendered; Wrangler credentials stay server-side. */
import { usable, readVerified, summarizeConnections } from './connection-state.js';

export function createConnectionsUi({ api, getProject, onAssigned, onRemoteChange, onDiagnostics, onOpen, onClose, sounds, logAccessUi }) {
  const $ = id => document.getElementById(id);
  const cache = new Map();
  let connections = [];
  let logAccess = { accounts: {}, persistent: true };
  let newProfile = null;
  let polling = false;
  let opening = false;
  let profileManuallyEdited = false;
  let lastSuggestedProfile = '';
  const selectors = ['remoteAuthProfile','managedAuthProfile','authConnectionSelect'];
  const label = profile => connections.find(c => c.authProfile === (profile || ''))?.name || profile || 'Legacy default';
  const mask = id => id ? id.slice(0, 6) + '…' + id.slice(-4) : 'Not selected';
  const notice = message => { $('connectionNotice').textContent = message || ''; };
  const option = (value, text) => { const el = document.createElement('option'); el.value = value; el.textContent = text; return el; };
  const slug = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 58);
  const open = () => {
    const accepted = onOpen ? onOpen() : true;
    if (accepted === false) return false;
    $('connectionManager').hidden = false;
    return true;
  };
  const action = (text, run, className = 'btn ghost compact') => {
    const button = document.createElement('button'); button.type = 'button'; button.className = className; button.textContent = text;
    button.addEventListener('click', async () => {
      button.disabled = true;
      try { await run(); } catch (error) { notice(error.message); sounds?.play('error'); }
      finally { button.disabled = false; }
    });
    return button;
  };
  function fillAccounts(selectId, profile, chosen = '') {
    const select = $(selectId);
    const accounts = cache.get(profile)?.accounts || [];
    select.replaceChildren(option('', accounts.length > 1 ? 'Select an account explicitly' : 'Select an account'));
    for (const account of accounts) select.append(option(account.id, `${account.name} · ${mask(account.id)}`));
    if (chosen && !accounts.some(a => a.id.toLowerCase() === chosen.toLowerCase())) select.append(option(chosen, `Saved account · ${mask(chosen)} (verify access)`));
    const match = [...select.options].find(o => chosen && o.value.toLowerCase() === chosen.toLowerCase());
    select.value = match?.value || (accounts.length === 1 ? accounts[0].id : '');
  }
  function updateTarget() {
    const selected = $('createDeploymentTarget')?.selectedOptions?.[0];
    const profile = selected?.dataset.authProfile ?? '';
    const accountId = selected?.dataset.accountId ?? '';
    const status = cache.get(profile);
    const account = status?.accounts?.find(a => a.id.toLowerCase() === accountId.toLowerCase());
    $('deploymentTarget').textContent = accountId
      ? `Selected target: ${account?.name || 'Cloudflare account'} · ${mask(accountId)} · connection ${label(profile)}. Authentication: ${status?.factoryCompatible ? 'verified' : 'not verified'}. Workers read: ${readVerified(status, accountId) ? 'confirmed' : 'not checked for this account'}. Deployment write: checked during deployment.`
      : 'No deployment account selected. Choose the exact account above; Falco will not substitute a saved default or environment account.';
  }
  function populateCreateTargets() {
    const select = $('createDeploymentTarget');
    if (!select) return;
    const previous = select.value;
    select.replaceChildren(option('', 'Select the exact Cloudflare account — required'));
    for (const connection of connections) {
      if (!connection.available) continue;
      const profile = connection.authProfile || '';
      const status = cache.get(profile);
      const canSelectAccount = Boolean(status?.connected && status.factoryCompatible && (status.authMethod !== 'oauth' || status.secureStorage));
      if (!canSelectAccount) continue;
      for (const account of status.accounts || []) {
        if (!/^[a-f0-9]{32}$/i.test(account.id || '')) continue;
        const key = JSON.stringify([profile, account.id.toLowerCase()]);
        const item = option(key, `${account.name} · ${mask(account.id)} — ${connection.name}`);
        item.dataset.authProfile = profile;
        item.dataset.accountId = account.id;
        select.append(item);
      }
    }
    select.value = [...select.options].some(item => item.value === previous) ? previous : '';
    updateTarget();
  }

  async function selectCreateTarget(authProfile,accountId){
    const profile=authProfile||'';
    if(!/^[a-f0-9]{32}$/i.test(accountId||''))throw new Error('A valid exact Cloudflare account ID is required.');
    await refresh({verifyAll:true,accountCatalog:true});
    const select=$('createDeploymentTarget');
    const match=[...select.options].find(item=>(item.dataset.authProfile??'')===profile&&(item.dataset.accountId||'').toLowerCase()===accountId.toLowerCase());
    if(!match)throw new Error(`Account ${mask(accountId)} is not available and verified for connection ${label(profile)}. Check the connection and Workers read permission; no default account was substituted.`);
    select.value=match.value;updateTarget();return {authProfile:profile,accountId:match.dataset.accountId,verified:true};
  }

  function populateSelectors() {
    for (const id of selectors) {
      const select = $(id), chosen = select.value;
      select.replaceChildren(...connections.map(c => option(c.authProfile, c.name + (c.available ? '' : ' (unavailable)'))));
      if (chosen && !connections.some(c => c.authProfile === chosen)) select.append(option(chosen, chosen + ' (unavailable)'));
      select.value = chosen;
    }
    populateCreateTargets();
  }
  function renderSummary() {
    const summary = summarizeConnections(connections, cache);
    const identity = $('cfIdentity');
    identity.replaceChildren();
    const title = document.createElement('strong');
    title.textContent = summary.accounts.length === 1 ? summary.accounts[0].name
      : summary.accounts.length ? `${summary.accounts.length} accessible Cloudflare accounts` : 'No verified Cloudflare account yet';
    const detail = document.createElement('p');
    detail.textContent = summary.accounts.length
      ? `${summary.identities.length ? 'Signed in as ' + summary.identities.join(', ') + ' · ' : ''}${summary.authenticated} verified profile(s). ${summary.accounts.length > 1 ? 'Choose an explicit deployment account for each project.' : 'Account: ' + mask(summary.accounts[0].id)}`
      : 'Verify an existing Wrangler profile or connect a new account below.';
    identity.append(title, detail);
    identity.classList.toggle('connection-identity-ready', summary.accounts.length > 0);
    return summary;
  }
  function render() {
    const cards = $('connectionCards'); cards.replaceChildren();
    const statuses = {
      connected: 'Connected', 'authentication-expired': 'Authentication expired', 'authentication-failed': 'Authentication failed',
      'secure-storage-unavailable': 'Secure storage unavailable', 'account-access-denied': 'Account access denied',
      'profile-unavailable': 'Wrangler profile unavailable', 'environment-override': 'Environment credentials override profiles'
    };
    for (const connection of connections) {
      const profile = connection.authProfile, status = cache.get(profile), verified = usable(status);
      const card = document.createElement('article'); card.className = 'connection-card';
      card.classList.toggle('connection-healthy', verified);
      const header = document.createElement('div'); header.className = 'connection-card-heading';
      const title = document.createElement('h3'); title.textContent = connection.name;
      const state = document.createElement('strong'); state.className = verified ? 'auth-good' : 'auth-warn';
      state.textContent = !connection.available ? statuses['profile-unavailable'] : statuses[status?.status] || 'Not verified';
      header.append(title, state); card.append(header);
      const info = document.createElement('p'); info.textContent = `${profile ? 'Wrangler profile: ' + profile : 'Legacy default authentication'} · ${status?.authMethodLabel || 'Authentication not checked'}`; card.append(info);
      const identity = document.createElement('p'); identity.textContent = status?.identity ? `Signed in as ${status.identity}` : 'Account identity not available'; card.append(identity);
      const storage = document.createElement('p'); storage.textContent = status?.credentialStorageLabel || 'Credentials remain in Wrangler / OS storage.'; card.append(storage);
      const checked = document.createElement('small'); checked.textContent = 'Last successful verification: ' + (connection.lastVerifiedAt ? new Date(connection.lastVerifiedAt).toLocaleString() : 'Never'); card.append(checked);
      if (status?.recommendation && !verified) { const recommendation = document.createElement('p'); recommendation.className = 'connection-recommendation'; recommendation.textContent = status.recommendation; card.append(recommendation); }

      const accountList = document.createElement('ul'); accountList.className = 'connection-account-list';
      for (const account of status?.accounts || []) {
        const item = document.createElement('li');
        const main = document.createElement('div'); main.className = 'connection-account-main';
        const accountName = document.createElement('strong'); accountName.textContent = account.name + (connection.defaultAccountId?.toLowerCase() === account.id.toLowerCase() ? ' · Default' : '');
        const accountId = document.createElement('code'); accountId.textContent = account.id;
        const permission = document.createElement('small'); permission.textContent = readVerified(status, account.id) ? 'Workers read verified' : 'Workers read not verified';
        const logState = logAccess.accounts[account.id.toLowerCase()];
        const logsReady = logState || logsVerified({ authProfile: profile, accountId: account.id });
        const logs = document.createElement('small');
        logs.textContent = logState === 'session' ? 'Log access ready until Studio closes' : logState ? 'Log access saved' : logsReady ? 'Log access ready' : 'Log access not set up';
        logs.className = logsReady ? 'auth-good' : 'auth-warn';
        permission.className = readVerified(status, account.id) ? 'auth-good' : 'auth-warn';
        main.append(accountName, accountId, permission, logs);
        item.append(main, action('Copy ID', async () => { await navigator.clipboard.writeText(account.id); notice('Account ID copied.'); }, 'btn ghost compact'));
        item.append(action(logState ? 'Replace log token' : 'Set up log access', async () => {
          if (await setupLogAccess({ accountId: account.id, authProfile: profile, accountName: account.name })) notice(`Log access is ready for ${account.name}.`);
        }, logsReady ? 'btn ghost compact' : 'btn outline compact'));
        if (logState) item.append(action('Remove log token', async () => {
          if (!window.confirm(`Remove the saved log token for ${account.name}? Log downloads will ask for a new one. The token itself stays active in Cloudflare until you delete it there.`)) return;
          await logAccessUi.remove({ accountId: account.id, authProfile: profile });
          delete logAccess.accounts[account.id.toLowerCase()]; render(); notice(`Log token removed for ${account.name}.`);
        }, 'btn ghost compact'));
        accountList.append(item);
      }
      if (status?.accounts?.length) card.append(accountList);

      const projects = document.createElement('p');
      projects.textContent = 'Assigned Falcos: ' + ((connection.projects || []).map(p => p.name).join(', ') || 'None'); card.append(projects);
      const inaccessible = status?.connected ? (connection.projects || []).filter(p => p.accountId && !status.accounts.some(a => a.id.toLowerCase() === p.accountId.toLowerCase())) : [];
      if (inaccessible.length) {
        const warning = document.createElement('p'); warning.className = 'auth-bad';
        warning.textContent = 'Account access missing for: ' + inaccessible.map(p => p.name).join(', ') + '. Reauthorize the profile or explicitly change each project assignment.';
        card.append(warning); card.classList.remove('connection-healthy');
      }

      const accountSelect = document.createElement('select'); accountSelect.className = 'styled-select connection-account-select';
      const selected = status?.selectedAccount || connection.defaultAccountId || (status?.accounts?.length === 1 ? status.accounts[0].id : '');
      accountSelect.append(option('', status?.accounts?.length > 1 ? 'Select an account to verify / set default' : 'No account selected'));
      for (const account of status?.accounts || []) accountSelect.append(option(account.id, `${account.name} · ${mask(account.id)}`));
      if (selected && ![...accountSelect.options].some(o => o.value === selected)) accountSelect.append(option(selected, `Saved account · ${mask(selected)} (verify access)`));
      accountSelect.value = selected;
      card.append(accountSelect);
      const actions = document.createElement('div'); actions.className = 'connection-actions';
      actions.append(
        action('Verify', async () => { const result=await verify(profile, accountSelect.value); const read=result.permissions?.workersRead?.status || 'not_checked'; const success=result.connected===true && result.factoryCompatible===true && read==='passed'; notice(`${success?'Verified':'Verification incomplete'} · ${connection.name} · account ${mask(result.selectedAccount || accountSelect.value)} · Workers read: ${read} · Observability query: ${result.permissions?.observabilityQuery?.status || 'not_tested'} · Deploy write: ${result.permissions?.deployWrite?.status || 'not_tested'} · KV write: ${result.permissions?.kvWrite?.status || 'not_tested'}`); sounds?.play(success?'success':'warning'); }, 'btn outline compact'),
        action('Save default account', async () => {
          if (!accountSelect.value) throw new Error('Choose an account first.');
          await api('/api/connections/save', { method: 'POST', data: { authProfile: profile, name: connection.name, defaultAccountId: accountSelect.value } });
          await refresh(); notice(`Default account saved for ${connection.name}.`); sounds?.play('success');
        }, 'btn ghost compact'),
        action('Rename', async () => {
          const name = window.prompt('Falco connection name', connection.name);
          if (name === null) return;
          if (!name.trim()) throw new Error('Enter a connection name.');
          await api('/api/connections/save', { method: 'POST', data: { authProfile: profile, name: name.trim() } });
          await refresh(); notice('Connection name saved.');
        }, 'btn ghost compact'),
        action('Reauthenticate', async () => {
          if (!window.confirm(`Reauthenticate ${profile || 'Legacy default'}? This Wrangler credential is shared with FOX and other applications using the same profile. Reauthentication replaces the credential for all of them.`)) return;
          await authenticate(profile, connection.name, false);
        }, 'btn ghost compact')
      );
      card.append(actions); cards.append(card);
    }
    if (!connections.length) {
      const empty = document.createElement('p'); empty.className = 'connection-empty'; empty.textContent = 'No Wrangler profiles are available yet. Create a Falco connection below or restore an existing Wrangler profile.'; cards.append(empty);
    }
    renderSummary();
  }
  // True only if this connection itself was verified as able to read logs in this exact account.
  function logsVerified({ authProfile = '', accountId }) {
    const status = cache.get(authProfile);
    return status?.permissions?.observabilityQuery?.status === 'passed' && status.selectedAccount?.toLowerCase() === accountId.toLowerCase();
  }
  async function setupLogAccess(target) {
    const access = await logAccessUi.setup({ persistent: logAccess.persistent, ...target });
    if (access?.state) { logAccess.accounts[target.accountId.toLowerCase()] = access.state; render(); sounds?.play('success'); }
    return access;
  }
  async function offerLogAccess(profile) {
    const accounts = (cache.get(profile)?.accounts || []).filter(account => !logAccess.accounts[account.id.toLowerCase()]);
    if (accounts.length === 1) await setupLogAccess({ accountId: accounts[0].id, authProfile: profile, accountName: accounts[0].name });
    else if (accounts.length) notice('Connected. To download logs later, choose “Set up log access” on each account you need.');
  }
  async function verify(profile, accountId = '') {
    try {
      const result = await api('/api/connections/verify', { method: 'POST', data: { authProfile: profile, ...(accountId ? { accountId } : {}) } });
      cache.set(profile, result);
      const connection = connections.find(c => c.authProfile === profile);
      if (connection && result.factoryCompatible && result.connected) connection.lastVerifiedAt = result.checkedAt;
      render(); populateSelectors(); populateCreateTargets();
      if ($('remoteAuthProfile').value === profile && $('remoteAccountSelect').value) fillAccounts('remoteAccountSelect', profile, $('remoteAccountSelect').value);
      return result;
    } catch (error) {
      cache.set(profile, { status: /override/i.test(error.message) ? 'environment-override' : 'authentication-failed', connected: false, factoryCompatible: false, recommendation: error.message, accounts: [] });
      render(); populateCreateTargets();
      throw error;
    }
  }
  async function refresh({ verifyAll = false, accountCatalog = false } = {}) {
    const install = await api('/api/connections/status');
    $('authenticateConnection').disabled = !install.wranglerReady;
    if (!install.wranglerReady) {
      cache.clear(); connections = []; populateSelectors(); populateCreateTargets(); render();
      const message = !install.cliPresent
        ? 'Wrangler CLI is missing from this Falco installation. Close Studio and reopen Falco Studio to repair dependencies.'
        : `Wrangler ${install.installedVersion || 'unknown'} is installed; Falco requires ${install.version || '4.166.0'}. Reinstall the pinned Falco dependencies.`;
      notice(message); return { ready: false, install };
    }
    const data = await api('/api/connections'); connections = data.connections;
    if (data.logAccess) logAccess = data.logAccess;
    for (const profile of cache.keys()) if (!connections.some(c => c.available && c.authProfile === profile)) cache.delete(profile);
    populateSelectors(); render(); populateCreateTargets();
    if (data.operation?.status === 'working') void poll();
    if (verifyAll) {
      notice('Verifying Wrangler profiles and Cloudflare account access…');
      const available = connections.filter(c => c.available);
      const results = await Promise.allSettled(available.map(c => verify(c.authProfile, accountCatalog ? '' : (c.defaultAccountId || ''))));
      render(); populateCreateTargets();
      const summary = summarizeConnections(connections, cache);
      const failed = results.filter(r => r.status === 'rejected').length;
      notice(summary.accounts.length
        ? `${connections.length} Wrangler profile(s) · ${summary.accounts.length} accessible Cloudflare account(s). ${failed ? `${failed} profile(s) need attention.` : 'Select the account you want to use.'}`
        : available.length ? `Found ${available.length} named profile(s), but none has a verified Cloudflare account. Review the diagnostics on each profile.`
          : 'No named Wrangler profiles were found. Connect a profile below or restore the existing Wrangler profile.');
    }
    return { ready: true, connections };
  }
  async function accountsFor(profile, selectId, chosen = '') {
    try { if (!cache.has(profile)) await verify(profile, chosen); }
    catch (error) { notice(error.message); }
    const owner = { remoteAccountSelect: 'remoteAuthProfile', managedConnectionAccount: 'managedAuthProfile' }[selectId];
    if (owner && $(owner).value !== profile) return;
    fillAccounts(selectId, profile, chosen);
  }
  async function poll() {
    if (polling) return;
    polling = true; $('connectionProgress').hidden = false; $('cfCancel').hidden = false;
    try {
      for (;;) {
        const { operation } = await api('/api/connections/operation');
        $('connectionProgressText').textContent = operation?.message || 'Waiting for Cloudflare authorization…';
        if (operation?.status !== 'working') {
          if (operation?.authProfile !== undefined) cache.delete(operation.authProfile);
          await refresh({ verifyAll: true });
          notice(operation?.message || 'Authentication finished.');
          sounds?.play(operation?.status === 'connected' ? 'success' : operation?.status === 'cancelled' ? 'warning' : 'error');
          if (operation?.status === 'connected' && newProfile !== null && newProfile === operation.authProfile) void offerLogAccess(newProfile);
          newProfile = null;
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    } catch (error) { notice(error.message + ' Refresh connections to check the outcome.'); sounds?.play('error'); }
    finally { polling = false; $('connectionProgress').hidden = true; $('cfCancel').hidden = true; }
  }
  async function authenticate(authProfile, name, newConnection = false) {
    await api('/api/connections/authenticate', { method: 'POST', data: { authProfile, name, newConnection } });
    newProfile = newConnection ? authProfile : null;
    if (newConnection) {
      $('connectionName').value = '';
      $('connectionProfile').value = '';
      profileManuallyEdited = false; lastSuggestedProfile = '';
    }
    notice('Complete Cloudflare authorization in your browser.');
    void poll();
  }
  async function openManager() {
    if (opening) return false;
    if (!open()) return false;
    opening = true;
    try { await refresh({ verifyAll: true }); }
    catch (error) { notice(`Cloudflare connection discovery failed: ${error.message}`); sounds?.play('error'); }
    finally { opening = false; }
    return true;
  }
  function bind(id, run) { $(id).addEventListener('click', async () => { try { await run(); } catch (error) { notice(error.message); sounds?.play('error'); } }); }
  bind('openConnections', openManager);
  bind('closeConnections', () => { if (onClose) onClose(); else $('connectionManager').hidden = true; });
  bind('refreshConnections', () => refresh({ verifyAll: true }));
  bind('addConnection', () => { profileManuallyEdited = false; lastSuggestedProfile = ''; $('connectionName').value = ''; $('connectionProfile').value = ''; $('connectionName').focus(); });
  $('connectionName').addEventListener('input', () => {
    if (!profileManuallyEdited || $('connectionProfile').value === lastSuggestedProfile) {
      const next = slug($('connectionName').value);
      $('connectionProfile').value = next; lastSuggestedProfile = next;
    }
  });
  $('connectionProfile').addEventListener('input', () => { profileManuallyEdited = true; });
  bind('authenticateConnection', () => {
    const name = $('connectionName').value.trim();
    const suffix = $('connectionProfile').value.trim().replace(/^(?:falco-)+/i, '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 58);
    if (suffix !== $('connectionProfile').value) $('connectionProfile').value = suffix;
    if (!name || !suffix) throw new Error('Enter a connection name and profile suffix.');
    return authenticate(`falco-${suffix}`, name, true);
  });
  bind('cfCancel', async () => { await api('/api/connections/cancel', { method: 'POST', data: {} }); notice('Cancelling browser authentication…'); });
  $('createDeploymentTarget').addEventListener('change', updateTarget);
  $('refreshCreateAccounts').addEventListener('click', async () => {
    const button = $('refreshCreateAccounts'); button.disabled = true;
    try { await refresh({ verifyAll: true, accountCatalog: true }); }
    catch (error) { notice(`Could not refresh deployment accounts: ${error.message}`); sounds?.play('error'); }
    finally { button.disabled = false; }
  });
  $('remoteAuthProfile').addEventListener('change', async () => {
    const profile = $('remoteAuthProfile').value;
    $('remoteAccountManual').value = ''; $('remoteAccountSelect').replaceChildren(option('', 'Loading accounts…'));
    await accountsFor(profile, 'remoteAccountSelect');
    if ($('remoteAuthProfile').value === profile) onRemoteChange();
  });
  $('managedAuthProfile').addEventListener('change', () => void accountsFor($('managedAuthProfile').value, 'managedConnectionAccount'));
  $('authConnectionSelect').addEventListener('change', () => { $('authAccountSelect').replaceChildren(option('', 'Loading accounts…')); onDiagnostics(); });
  $('authAccountSelect').addEventListener('change', onDiagnostics);
  bind('saveProjectConnection', async () => {
    const project = getProject(); if (!project) throw new Error('Load a project first.');
    const data = { authProfile: $('managedAuthProfile').value, accountId: $('managedConnectionAccount').value, revision: project.revision };
    if (project.accountId && project.accountId !== data.accountId) {
      if (!window.confirm('Change this project’s account? Its original Worker and KV data remain in the old account. A future deployment creates a separate Worker and KV namespace. An occupied destination name will be refused.')) return;
      data.confirmName = window.prompt('Type the Worker name to confirm the account change:', ''); data.acknowledge = 'RETARGET';
      if (data.confirmName !== project.name) return;
    }
    const result = await api(`/api/projects/${encodeURIComponent(project.folder)}/connection`, { method: 'POST', data });
    $('projectConnectionStatus').textContent = 'Connection and account verified. Local assignment saved; no deployment was made.';
    await onAssigned(result.project); await refresh();
  });
  return { refresh, open: openManager, label, updateTarget, selectCreateTarget, setupLogAccess, logsVerified,
    /** Point the Manage Worker list at one exact connection and account. Returns whether the selection changed. */
    selectRemote(profile, accountId) {
      const profileSelect = $('remoteAuthProfile'), manual = $('remoteAccountManual');
      const current = manual.value.trim() || $('remoteAccountSelect').value;
      if (profileSelect.value === profile && current.toLowerCase() === accountId.toLowerCase()) return false;
      if (![...profileSelect.options].some(o => o.value === profile)) profileSelect.append(option(profile, label(profile)));
      profileSelect.value = profile; manual.value = '';
      fillAccounts('remoteAccountSelect', profile, accountId);
      return true;
    },
    async loadProject(project) {
      const profile = project.authProfile || '';
      if (![...$('managedAuthProfile').options].some(o => o.value === profile)) $('managedAuthProfile').append(option(profile, profile + ' (unavailable)'));
      $('managedAuthProfile').value = profile; $('managedConnection').textContent = label(profile);
      await accountsFor(profile, 'managedConnectionAccount', project.accountId);
    },
    receiveDiagnostics(status) {
      const profile = status.authProfile || ''; cache.set(profile, status); render();
      if ($('authConnectionSelect').value === profile) fillAccounts('authAccountSelect', profile, status.selectedAccount || $('authAccountSelect').value);
      if ($('remoteAuthProfile').value === profile) fillAccounts('remoteAccountSelect', profile, $('remoteAccountSelect').value);
      populateCreateTargets();
      updateTarget();
    }
  };
}
