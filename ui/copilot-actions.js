const ACCOUNT_ID = /^[a-f0-9]{32}$/i;
const WORKER_NAME = /^(?:falco|fox)-[a-z0-9](?:[a-z0-9-]{0,55}[a-z0-9])?$/;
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
  const raw = provided === undefined ? (getSelectedAuthProfile?.() ?? '') : provided;
  const value = typeof raw === 'string' && /^legacy default$/i.test(raw.trim()) ? '' : raw;
  if (typeof value !== 'string' || !PROFILE.test(value)) throw new Error('The selected Wrangler profile is invalid.');
  return value;
};
const withProfile = (query, profile) => {
  if (profile) query.set('authProfile', profile);
  return query;
};
// Invalid input and refused requests are definite: nothing ran. Only an interrupted
// request or a server failure leaves the outcome open and must stay "unknown".
const isRefused = error => Number.isInteger(error?.httpStatus) && error.httpStatus >= 400 && error.httpStatus < 500;
const refused = (error, code) => ({ ok:false,
  code:/^[a-z][a-z0-9_]{1,47}$/.test(error?.code || '') ? error.code : code, message:safeError(error) });
const reportFailure = handler => async (params, options = {}) => {
  try { return await handler(params, options); }
  catch (error) {
    if (options.signal?.aborted || error?.name === 'AbortError') throw error;
    return refused(error, 'read_failed');
  }
};
const wait = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(new DOMException('Aborted','AbortError'));
  const timer = setTimeout(done, ms);
  function done() { signal?.removeEventListener('abort', abort); resolve(); }
  function abort() { clearTimeout(timer); signal?.removeEventListener('abort', abort); reject(new DOMException('Aborted','AbortError')); }
  signal?.addEventListener('abort', abort, { once:true });
});

async function pollJob(api, id, signal, timeoutMs = 110000, {requestId,workerName,onLifecycleEvent=()=>{}} = {}) {
  const emit=(stage,details={})=>{try{onLifecycleEvent({stage,...details});}catch{}};
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return { unknown:true, reason:'job_id_missing' };
  const deadline = Date.now() + timeoutMs;
  let lastStatus='';
  try {
    while (Date.now() < deadline) {
      emit('backend_request_started',{method:'GET',endpoint:'/api/jobs/:id',jobId:id});
      const nameQuery=typeof workerName==='string'&&workerName?`?name=${encodeURIComponent(workerName)}`:'';
      const result = await api(`/api/jobs/${encodeURIComponent(id)}${nameQuery}`, { signal,
        ...(requestId?{headers:{'X-Falco-Copilot-Action-Request-Id':requestId}}:{}) });
      const job = result?.job;
      if (!job || typeof job.status !== 'string') return { unknown:true, reason:'job_status_missing' };
      if (requestId && job.copilotActionRequestId !== requestId) return {unknown:true,reason:'correlation_mismatch'};
      if(job.status!==lastStatus){
        lastStatus=job.status;
        emit('backend_response_received',{method:'GET',endpoint:'/api/jobs/:id',httpStatus:200,jobId:id,jobStatus:job.status});
      }
      if (TERMINAL_JOBS.has(job.status)) return { job };
      await wait(700, signal);
    }
  } catch (error) {
    emit('backend_response_received',{method:'GET',endpoint:'/api/jobs/:id',httpStatus:Number.isInteger(error?.httpStatus)?error.httpStatus:null,
      jobId:id,outcome:'unknown'});
    if (!signal?.aborted) throw error;
    // If the widget closes or its action times out, request cancellation through
    // Studio's existing job controller. The final outcome remains unconfirmed.
    await api(`/api/jobs/${encodeURIComponent(id)}/cancel`, { method:'POST', data:{},
      ...(requestId?{headers:{'X-Falco-Copilot-Action-Request-Id':requestId}}:{}) }).catch(() => {});
    return { unknown:true, reason:'execution_interrupted' };
  }
  return { unknown:true, reason:'poll_timeout' };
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
    navigateTo = async () => ({ ok:false, code:'ui_navigation_unavailable', message:'Semantic UI navigation is unavailable in this Studio session.' }),
    getSelectedAuthProfile = () => '',
    // Called with the requested account; returns the matching selected or verified target.
    getSelectedCloudflareContext = () => ({}),
    onConnectionVerified = () => {},
    getManagedProject = () => null,
    getCreateConfig = () => { throw new Error('Create is not available.'); },
    configureCreate = () => ({ ok:false, code:'create_unavailable', message:'The Create form cannot be configured from this Studio session.' }),
    getCreateApiKey = () => '',
    clearCreateApiKey = () => {},
    getCreateProvider = () => '',
    getCreateFallbackApiKey = () => '',
    clearCreateFallbackApiKey = () => {},
    getCreateFallbackProvider = () => '',
    getCreateFallbackModel = () => '',
    getCreateFallbackPrecheck = () => false,
    getLocalProjects = () => [],
    getManageChanges = () => ({changed:false}),
    getManageEdits = () => ({}),
    loadManagedProject = async () => {},
    refreshProjects = async () => {},
    clearManagedProject = async () => {},
  } = context;
  if (typeof api !== 'function') throw new TypeError('Studio Copilot requires the authenticated local Studio API client.');

  const resolveTarget = ({ accountId, authProfile } = {}) => {
    const target = getSelectedCloudflareContext?.(accountId) || {};
    const account = accountId ?? target.accountId;
    if (!account) throw new Error('No Cloudflare account is selected or verified. Select the exact account in Studio, or verify a connection first. No default account will be substituted.');
    return { account:requireAccount(account), profile:profileFor(authProfile, () => target.authProfile ?? getSelectedAuthProfile()) };
  };
  const hasUnsavedEdits = () => Boolean(getManagedProject()) && getManageChanges()?.changed === true;

  async function startCurrentProject({ workerName, mode }, { signal, requestId, onLifecycleEvent=()=>{} } = {}) {
    const emit=(stage,details={})=>{try{onLifecycleEvent({stage,actionId:'studio.project.run_current',requestId,workerName,mode,...details});}catch{}};
    try {
    requireWorker(workerName);
    if (!['generate','deploy','update'].includes(mode)) throw new Error('Choose generate, deploy or update.');
    const correlationHeaders=requestId?{'X-Falco-Copilot-Action-Request-Id':requestId}:{};

    const submitJob=async(payload,{clearPrimary=false,clearFallback=false}={})=>{
      emit('backend_request_started',{method:'POST',endpoint:'/api/jobs'});
      let started;
      try {
        started=await api('/api/jobs',{method:'POST',data:payload,signal,headers:correlationHeaders});
      } catch(error) {
        const httpStatus=Number.isInteger(error?.httpStatus)?error.httpStatus:null;
        emit('backend_response_received',{method:'POST',endpoint:'/api/jobs',httpStatus,outcome:httpStatus!==null&&httpStatus<500?'rejected':'unknown'});
        if(error?.code==='copilot_action_request_id_already_processed'||error?.code==='copilot_idempotency_store_unavailable'){emit('final_state',{status:'unknown',reason:error.code,httpStatus});return {code:'backend_outcome_unknown',message:'This Copilot request may already have been processed, or its idempotency record is unavailable. Inspect local operation history and Cloudflare before any new attempt.'};}
        if(httpStatus!==null&&httpStatus<500){emit('final_state',{status:'failed',reason:'backend_rejected',httpStatus});return {ok:false,code:'backend_rejected',message:safeError(error)};}
        emit('final_state',{status:'unknown',reason:'backend_acceptance_unconfirmed',httpStatus});
        return {code:'backend_outcome_unknown',message:'Studio may have received the deployment request, but its acceptance response was not confirmed. Inspect the local operation history and Cloudflare before attempting anything again.'};
      }
      const job=started?.job;
      emit('backend_response_received',{method:'POST',endpoint:'/api/jobs',httpStatus:202,jobId:job?.id||null,jobStatus:job?.status||'unknown'});
      if(!job?.id){emit('final_state',{status:'unknown',reason:'job_id_missing'});return {code:'job_unconfirmed',message:'Studio did not return an operation ID. Inspect local operation history before retrying.'};}
      if(requestId&&job.copilotActionRequestId!==requestId){emit('final_state',{status:'unknown',reason:'correlation_mismatch',jobId:job.id});return {code:'job_correlation_mismatch',message:'Studio accepted a job without matching the original Copilot action request ID. Its outcome is unknown; do not retry.'};}
      if(clearPrimary) clearCreateApiKey();
      if(clearFallback) clearCreateFallbackApiKey();
      let final;
      try{final=await pollJob(api,job.id,signal,110000,{requestId,workerName,onLifecycleEvent:event=>emit(event.stage,event)});}
      catch(error){emit('final_state',{status:'unknown',reason:'backend_poll_failed',httpStatus:Number.isInteger(error?.httpStatus)?error.httpStatus:null,jobId:job.id});return {code:'job_unconfirmed',message:'Studio accepted the operation, but the status request failed. Inspect the operation and live Cloudflare state before retrying.'};}
      if(final.unknown){
        emit('final_state',{status:'unknown',reason:final.reason||'job_unconfirmed',jobId:job.id});
        return {code:'job_unconfirmed',message:'Studio accepted the operation, but its final state could not be confirmed. Inspect the operation and live Cloudflare state before retrying.'};
      }
      const outcome=jobOutcome(final.job,workerName);
      emit('final_state',{status:outcome.ok?'success':outcome.code==='job_unconfirmed'?'unknown':'failed',jobId:job.id,jobStatus:final.job.status});
      try {
        await refreshProjects();
        if (mode === 'update' && outcome.ok) await loadManagedProject(getManagedProject()?.folder || payload.folder);
      } catch { /* The operation result remains authoritative; the UI can be refreshed separately. */ }
      return outcome;
    };

    if (mode === 'update') {
      const project = getManagedProject();
      if (!project || project.name !== workerName) throw new Error(`Open ${workerName} in Manage before confirming its unsaved edits.`);
      const changes = getManageChanges();
      const edits = getManageEdits();
      if (changes.actionsInvalid) throw new Error('The Actions manifest has invalid JSON. Fix it in Manage before updating.');
      if (!changes.changed && !edits.sections) throw new Error(`There are no unsaved changes to publish for ${workerName}.`);
      const payload = { mode:'update', folder:requireFolder(project.folder), revision:project.revision, ...edits };
      return submitJob(payload);
    }

    // If a matching local project exists, deploy that exact saved project and
    // its persisted account assignment. Do not silently substitute the Create
    // form's independent deployment selector.
    if(mode==='deploy'){
      let localProjects=getLocalProjects?.();
      if(!Array.isArray(localProjects)){
        const listed=await api('/api/projects',{signal});
        localProjects=listed.projects??[];
      }
      const matches=localProjects.filter(item=>item?.name===workerName);
      if(matches.length>1)throw new Error(`Multiple local copies of ${workerName} exist. Select the exact folder in Manage before deploying.`);
      if(matches.length===1){
        const listed=matches[0],folder=requireFolder(listed.folder);
        const detail=await api(`/api/projects/${encodeURIComponent(folder)}`,{signal});
        const project=detail.project;
        if(!project||project.name!==workerName||project.folder!==folder)throw new Error('The local project identity changed before deployment. Reload Manage and review the exact project.');
        if(listed.revision&&project.revision!==listed.revision)throw new Error('The local project changed after the deployment confirmation was prepared. Reload it and confirm again.');
        const account=requireAccount(project.accountId);
        const authProfile=profileFor(project.authProfile,getSelectedAuthProfile);
        const primaryProvider=getCreateProvider?.()??'';
        const apiKey=primaryProvider===project.provider?getCreateApiKey():'';
        const fallbackProvider=getCreateFallbackProvider?.()??'';
        const fallbackModel=getCreateFallbackModel?.()??'';
        const fallbackApiKey=project.fallbackEnabled&&fallbackProvider===project.fallbackProvider&&fallbackModel===project.fallbackModel
          ? getCreateFallbackApiKey?.()??'' : '';
        const fallbackPrecheck=Boolean(fallbackApiKey&&getCreateFallbackPrecheck?.()===true);
        if(fallbackApiKey&&!fallbackPrecheck)throw new Error('Authorize the independent fallback-provider check in Create before using that key for this deployment.');
        const payload={mode:'deploy',folder,revision:project.revision,...(apiKey?{apiKey}:{}),
          ...(fallbackApiKey?{fallbackApiKey,fallbackPrecheck:true}:{})};
        emit('project_preflight',{folder,revision:project.revision,accountIdMasked:maskAccount(account),authProfile:authProfile||'Legacy default'});
        return submitJob(payload,{clearPrimary:Boolean(apiKey),clearFallback:Boolean(fallbackApiKey)});
      }
    }

    const config = getCreateConfig({ requireAccount:mode==='deploy' });
    if (!config || config.name !== workerName) throw new Error(`The Create form currently targets ${config?.name || 'no Worker'}. It does not match ${workerName}.`);
    const payload={...config,mode};
    const apiKey=mode==='deploy'?getCreateApiKey():'';
    const fallbackApiKey=mode==='deploy'&&config.fallbackEnabled?getCreateFallbackApiKey?.()??'':'';
    const fallbackPrecheck=Boolean(fallbackApiKey&&getCreateFallbackPrecheck?.()===true);
    if(fallbackApiKey&&!fallbackPrecheck)throw new Error('Authorize the independent fallback provider check before deploying this credential.');
    if(apiKey)payload.apiKey=apiKey;
    if(fallbackApiKey){payload.fallbackApiKey=fallbackApiKey;payload.fallbackPrecheck=true;}
    return submitJob(payload,{clearPrimary:Boolean(apiKey),clearFallback:Boolean(fallbackApiKey)});
    } catch(error) {
      emit('final_state',{status:'failed',reason:'preflight_failed'});
      return {ok:false,code:'preflight_failed',message:safeError(error)};
    }
  }

  async function deleteLocalProject(params) {
    let target;
    try { target = await resolveLocalDeletion(params); }
    catch (error) { return refused(error, 'delete_rejected'); }
    const { workerName, acknowledge, project, current } = target;
    let result;
    try {
      result = await api(`/api/projects/${encodeURIComponent(project.folder)}/delete-local`, {
        method:'POST',
        data:{ acknowledge, name:workerName, confirmName:workerName, revision:current.revision }
      });
    } catch (error) { if (isRefused(error)) return refused(error, 'delete_rejected'); throw error; }
    try {
      await refreshProjects();
      if (getManagedProject()?.folder === project.folder) await clearManagedProject();
    } catch { /* Deletion is confirmed by the API; a later project-list refresh can update the UI. */ }
    return { ok:true, data:{ workerName, localDeleted:true, cloudflareWorkerRetained:result.cloudflareWorkerRetained === true },
      message:`The local copy of ${workerName} was deleted. Cloudflare was not changed; any remote Worker, if present, was not deleted.` };
  }

  async function resolveLocalDeletion({ workerName, acknowledge }) {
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
    return { workerName, acknowledge, project, current };
  }

  async function startTestLab({ folder, acknowledge }, { signal } = {}) {
    let status, eligibility;
    try {
      requireFolder(folder);
      if (acknowledge !== 'START ISOLATED TEST') throw new Error('Test Lab requires the exact START ISOLATED TEST acknowledgement.');
      status = await api('/api/test-lab/status', { signal });
      if (status.hasEnvironmentKey === true) eligibility = await api(`/api/test-lab/projects/${encodeURIComponent(folder)}/eligibility`, { signal });
    } catch (error) { if (signal?.aborted) throw error; return refused(error, 'test_lab_preflight_failed'); }
    if (status.hasEnvironmentKey !== true) return { ok:false, code:'test_lab_key_missing',
      message:'The dedicated FALCO_TEST_LAB_API_KEY is not configured in this Studio process. Configure it locally before starting Test Lab; never paste it into chat.' };
    if (eligibility.eligible !== true || typeof eligibility.revision !== 'string') {
      return { ok:false, code:'test_lab_not_eligible', message:clipped(eligibility.reason || 'This project is not eligible for an isolated Test Lab session.',300) };
    }
    let started;
    try { started = await api('/api/test-lab/start', { method:'POST', data:{ folder, revision:eligibility.revision }, signal }); }
    catch (error) { if (isRefused(error)) return refused(error, 'test_lab_rejected'); throw error; }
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
    'studio.ui.navigate_to': async ({ target, scope, expand }) => {
      if (typeof target !== 'string' || !target.trim() || target.length > 120 || /[\u0000-\u001f\u007f]/.test(target)) {
        return { ok:false, code:'navigation_target_invalid', message:'Provide a plain-text Studio section title or landmark, up to 120 characters.' };
      }
      if (scope !== undefined && (typeof scope !== 'string' || scope.length > 80 || /[\u0000-\u001f\u007f]/.test(scope))) {
        return { ok:false, code:'navigation_scope_invalid', message:'Navigation scope must be plain text up to 80 characters.' };
      }
      if (expand !== undefined && typeof expand !== 'boolean') {
        return { ok:false, code:'navigation_expand_invalid', message:'The expand flag must be boolean.' };
      }
      const result = await navigateTo({ target:target.trim(), ...(scope !== undefined ? { scope:scope.trim() } : {}), expand:expand === true });
      if (!result || typeof result.ok !== 'boolean') return { ok:false, code:'navigation_result_invalid', message:'Studio did not return a valid navigation result.' };
      return result;
    },
    'studio.create.configure': reportFailure(async ({ workerName, provider, business, model }) => {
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
    }),
    'studio.connections.list': reportFailure(async (_params, { signal } = {}) => {
      const [listed, status] = await Promise.all([
        api('/api/connections', { signal }),
        api('/api/connections/status', { signal }).catch(() => ({}))
      ]);
      const rows = (listed.connections || []).slice(0,20).map(item => {
        const label = item.name || item.authProfile || 'Legacy default';
        const profile = item.authProfile || 'legacy default';
        const availability = item.available === false ? 'unavailable' : 'available';
        const verified = item.lastVerifiedAt ? `last verified ${clipped(item.lastVerifiedAt,40)}` : 'not yet verified';
        const readStatus = item.lastVerifiedWorkersRead || 'not checked';
        const verifiedAccount = item.lastVerifiedAccountId ? `last verified account ${maskAccount(item.lastVerifiedAccountId)}` : 'no verified account';
        const defaultAccount = item.defaultAccountId ? `default account ${maskAccount(item.defaultAccountId)}` : 'no saved default account';
        return `${clipped(label,70)} [${clipped(profile,64)}] · ${availability} · Workers read ${clipped(readStatus,24)} · ${verifiedAccount} · ${verified} · ${defaultAccount}`;
      }).join('\n');
      return { ok:true, data:{
        connectionCount:(listed.connections || []).length,
        profiles:clipped(rows || 'No Wrangler profiles were discovered.',700),
        wranglerStatus:`${status.wranglerReady ? 'ready' : 'not ready'} · expected ${clipped(status.version || 'unknown',30)} · installed ${clipped(status.installedVersion || 'unknown',30)}`
      }, message:'Listed safe Wrangler profile metadata. No credential values were read or returned.' };
    }),
    'studio.connections.verify': reportFailure(async ({ authProfile, accountId }, { signal } = {}) => {
      let profile,account;
      try{profile=profileFor(authProfile,getSelectedAuthProfile);account=accountId ? requireAccount(accountId) : '';}catch(error){return {ok:false,code:'invalid_connection_target',message:safeError(error)};}
      const result = await api('/api/connections/verify', { method:'POST', data:{ authProfile:profile, ...(account ? {accountId:account} : {}) }, signal });
      if(account && result.selectedAccount?.toLowerCase()!==account.toLowerCase())return {ok:false,code:'account_mismatch',message:'The verified account does not match the requested account.'};
      // Later actions send no profile. Studio keeps this verified pair so they reach the same connection.
      if(result.connected===true&&result.permissions?.workersRead?.status==='passed'&&ACCOUNT_ID.test(result.selectedAccount||''))onConnectionVerified({accountId:result.selectedAccount,authProfile:profile});
      return { ok:result.connected === true && result.permissions?.workersRead?.status === 'passed', data:{
        authProfile:profile || 'Legacy default',
        accountId:result.selectedAccount || '',
        connected:result.connected === true,
        workersRead:result.permissions?.workersRead?.status || 'not_checked'
      }, message:clipped(result.recommendation || (result.connected ? 'Connection identity verified.' : 'Connection could not be verified.'),300) };
    }),
    'studio.projects.list': reportFailure(async (_params, { signal } = {}) => {
      const result = await api('/api/projects', { signal });
      const projects = (result.projects || []).slice(0,12).map(item =>
        `${clipped(item.name,63)} · folder ${clipped(item.folder,63)} · ${clipped(item.business,70)} · ${clipped(item.provider,20)}/${clipped(item.model,80)} · account ${maskAccount(item.accountId)}`
      ).join('\n');
      return { ok:true, data:{ projectCount:(result.projects || []).length, projects:clipped(projects || 'No local Falco projects are present.',700) },
        message:'Listed local Factory projects. This is local metadata, not a live Cloudflare inventory.' };
    }),
    'studio.project.inspect': reportFailure(async ({ folder }, { signal } = {}) => {
      const result = await api(`/api/projects/${encodeURIComponent(requireFolder(folder))}`, { signal });
      const p = result.project;
      if (!p || !WORKER_NAME.test(p.name || '')) throw new Error('The local project could not be verified as a Falco Worker.');
      return { ok:true, data:{ workerName:p.name, provider:p.provider, model:p.model, knowledgeMode:p.knowledgeMode, accountId:p.accountId || '' },
        message:'Read the local project configuration. Knowledge contents, action definitions and credentials were not returned.' };
    }),
    'studio.project.open': reportFailure(async ({ folder }) => {
      requireFolder(folder);
      const current = getManagedProject();
      if (current?.folder !== folder) {
        if (hasUnsavedEdits()) return { ok:false, code:'unsaved_changes', message:`${current.name} has unsaved changes in Manage. Save or discard them before opening another project.` };
        if (navigate('manage') !== true) return { ok:false, code:'navigation_blocked', message:'Studio could not open Manage. An active Test Lab or operation may be blocking navigation.' };
        await refreshProjects();
        await loadManagedProject(folder);
      } else if (navigate('manage') !== true) return { ok:false, code:'navigation_blocked', message:'Studio could not open Manage. An active Test Lab or operation may be blocking navigation.' };
      const opened = getManagedProject();
      if (opened?.folder !== folder || !WORKER_NAME.test(opened.name || '')) return { ok:false, code:'project_not_opened', message:'Studio could not open that local project. List the local projects and use an exact folder.' };
      return { ok:true, data:{ workerName:opened.name, folder }, message:`${opened.name} is open in Manage. Nothing was changed or deployed.` };
    }),
    'studio.workers.discover': reportFailure(async ({ authProfile, accountId }, { signal } = {}) => {
      const { account, profile } = resolveTarget({ accountId, authProfile });
      const query = withProfile(new URLSearchParams({ accountId:account }),profile);
      const suffix = query.size ? '?' + query.toString() : '';
      const result = await api('/api/cloudflare/workers' + suffix, { signal });
      const resolvedAccount = requireAccount(result.accountId);
      if (resolvedAccount.toLowerCase() !== account.toLowerCase()) throw new Error('Cloudflare account mismatch. Inventory was not accepted.');
      const names = (result.workers || []).slice(0,25).map(item => `${clipped(item.name,63)}${item.source === 'linked' ? ' (linked locally)' : ''}`).join('\n');
      return { ok:true, data:{ accountId:resolvedAccount, workerCount:(result.workers || []).length,
        workerNames:clipped(names || 'No falco-* Workers found in this account.',700), inventoryComplete:result.inventoryComplete === true },
        message:`Cloudflare inventory checked for account ${maskAccount(resolvedAccount)}. Only falco-* Workers are included.` };
    }),
    'studio.worker.inspect': reportFailure(async ({ authProfile, accountId, workerName }, { signal } = {}) => {
      const { account, profile } = resolveTarget({ accountId, authProfile }), name = requireWorker(workerName);
      const query = withProfile(new URLSearchParams({accountId:account,name}),profile);
      const result = await api('/api/cloudflare/workers/inspect?' + query.toString(), { signal });
      const versions = result.deployment?.versions || [];
      const bindings = result.settings?.bindings || [];
      return { ok:true, data:{
        workerName:name,
        healthStatus:result.health?.status || 'unavailable',
        ...(Number.isInteger(result.health?.httpStatus)?{healthHttpStatus:result.health.httpStatus}:{}),
        healthBodyStatus:result.health?.bodyStatus || 'not available',
        runtimeVersion:result.health?.runtimeVersion || '',
        activeVersion:clipped(versions.slice(0,4).map(item => `${clipped(item.id,50)} (${item.percentage ?? 'unknown'}%)`).join(', ') || 'not available',260),
        endpoint:result.endpoint || '',
        bindingsSummary:clipped(bindings.slice(0,12).map(item => `${clipped(item.name,50)}: ${clipped(item.type,24)}`).join(', ') || 'No public binding metadata available.',500)
      }, message:`Inspected Cloudflare metadata. Transport HTTP ${result.health?.httpStatus ?? 'unavailable'}; application health ${result.health?.bodyStatus || 'unavailable'}; verdict ${result.health?.status || 'unavailable'}${result.health?.error?`; error ${clipped(result.health.error,80)}`:''}. Binding values and secrets were not returned.` };
    }),
    'studio.worker.load': async ({ authProfile, accountId, workerName }, { signal } = {}) => {
      let account, profile, name, result;
      try { ({ account, profile } = resolveTarget({ accountId, authProfile })); name = requireWorker(workerName); }
      catch (error) { return refused(error, 'invalid_load_target'); }
      try {
        result = await api('/api/cloudflare/workers/load', { method:'POST', data:{accountId:account,name,authProfile:profile}, signal });
      } catch (error) {
        if (Number.isInteger(error?.httpStatus) && error.httpStatus >= 400 && error.httpStatus < 500) {
          return {ok:false,code:/^[a-z][a-z0-9_]{1,47}$/.test(error.code||'')?error.code:'load_rejected',
            message:safeError(error)};
        }
        // Network/5xx/timeout after the request may have been accepted are
        // unknown. The action controller must preserve that distinction.
        throw error;
      }
      let keptOpen = false;
      try {
        await refreshProjects();
        // Opening the loaded project would discard edits the user has not saved elsewhere.
        keptOpen = hasUnsavedEdits() && getManagedProject()?.folder !== result.folder;
        if (!keptOpen && !hasUnsavedEdits() && result.folder && navigate('manage')) await loadManagedProject(result.folder);
      } catch { /* The remote read/import result remains authoritative; the UI can be refreshed separately. */ }
      const reconstructed = result.source === 'remote-reconstructed';
      const warnings = [
        result.runtimeUpgradeRequired
          ? result.sourceIntegrity === 'known-legacy'
            ? 'The deployed Worker matches the exact known official Factory 1.12.31 source. The reconstructed local project uses the current official runtime template; review this source upgrade before updating.'
            : `The deployed runtime is ${result.runtimeVersion}; the reconstructed local project uses ${result.localRuntimeVersion}. Review the runtime change before updating.`
          : '',
        ['legacy-unverified','versioned-legacy','custom-unverified'].includes(result.sourceIntegrity) ? 'The deployed runtime source cannot be compared with an exact historical Factory template; configuration and editable content were recovered, but custom runtime edits cannot be proven identical.' : '',
        result.providerSecretConfigured === false ? 'No primary provider secret is configured remotely; enter its API key before updating.' : '',
        keptOpen ? 'It was not opened in Manage because another project has unsaved changes.' : '',
        result.extraSecretBindings?.length ? 'Additional custom secret values remain in Cloudflare and are not exported into local files.' : ''
      ].filter(Boolean).join(' ');
      return { ok:true, data:{ workerName:name, folder:result.folder || '', status:result.status || 'loaded', remoteResourcesChanged:false },
        message:reconstructed
          ? `The deployed Falco configuration and editable content were reconstructed into a new local Factory project. Cloudflare was read only; no Worker or deployment was modified. ${warnings}`.trim()
          : `The Worker was linked to its existing local Factory source. No Cloudflare Worker or deployment was modified. ${warnings}`.trim() };
    },
    'studio.project.remote_state': reportFailure(async ({ folder }, { signal } = {}) => {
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
    }),
    'studio.project.operations': reportFailure(async ({ workerName }, { signal } = {}) => {
      const name = requireWorker(workerName);
      const result = await api('/api/operations?name=' + encodeURIComponent(name), { signal });
      const rows = result.operations || [];
      const latest = rows[0];
      return { ok:true, data:{
        workerName:name, operationCount:rows.length,
        latestOperation:latest ? `${clipped(latest.operation || latest.mode || 'operation',80)} · ${clipped(latest.createdAt,40)}${latest.copilotActionRequestId ? ` · Copilot request ${clipped(latest.copilotActionRequestId,36)}` : ''}` : 'No retained operation history.',
        latestStatus:latest?.status || 'none'
      }, message:'Read the bounded local operation timeline. It may be empty when history is disabled or expired.' };
    }),
    'studio.project.run_current': startCurrentProject,
    'studio.project.delete_local': deleteLocalProject,
    'studio.test_lab.start': startTestLab
  };
}
