import { createActionController } from './actions/action-controller.js';
import { describeLabAction, describeLabResult, EFFECT_MESSAGES, LAB_SUGGESTIONS } from './test-lab-actions.js';

export function createTestLabUi({ api, sounds, getToken, getProject, hasEdits, isBusy, returnToManage, editorChanged }) {
  const $ = id => document.getElementById(id);
  let session = null, working = false, launching = false, emergencies = [], controller, eligibility = false, hasEnvironmentKey = false;
  let controllerSessionId = null, statusSerial = 0;
  let history = [], turn = 0, cancelConfirmation;
  const panel = $('testLabPanel'), banner = $('testLabBanner'), launch = $('testLabLaunch');
  const text = (tag, content, className) => {
    const node = document.createElement(tag); node.textContent = content;
    if (className) node.className = className;
    return node;
  };
  const technicalDetails = value => {
    const details = document.createElement('details');details.className='lab-action-details';
    details.append(text('summary','Technical details'),text('pre',JSON.stringify(value,null,2)));
    return details;
  };
  const message = (role, content, details) => {
    const row = text('div',content,'lab-message lab-' + role);
    row.prepend(text('strong',({assistant:'Falco',user:'You',proposal:'Suggested action',result:'Action result',error:'Error'})[role] ?? role));
    if (details) row.append(technicalDetails(details));
    $('labConversation').append(row);
    while ($('labConversation').children.length > 100) $('labConversation').firstChild.remove();
    row.scrollIntoView({block:'nearest'});
  };
  function controls() {
    const ready = session?.state === 'ready' && controller && controllerSessionId === session.id && !working && !emergencies.length;
    for (const node of panel.querySelectorAll('#labMessage, #labSend, [data-lab-suggestion]')) node.disabled = !ready;
    const playgroundReady = session?.state === 'ready' && !launching && !emergencies.length;
    for (const node of panel.querySelectorAll('[data-lab-effect], #labTargetText')) node.disabled = !playgroundReady;
    $('labEnd').disabled = launching || !session || session.state === 'ending';
    const hasProject = Boolean(getProject());
    $('openTestLab').hidden = !hasProject || Boolean(session) || emergencies.length > 0;
    $('testLabLaunchCard').hidden = $('openTestLab').hidden;
    $('openTestLab').disabled = isBusy() || working || !eligibility;
    $('openLabExperiment').hidden = getProject()?.name !== 'falco-studio-copilot' || Boolean(session) || emergencies.length > 0;
    $('openLabExperiment').disabled = isBusy() || working;
    const state=session?.state ?? (launching ? 'preparing' : 'idle');
    panel.dataset.state=state;
    $('testLabStatus').textContent=({ready:'Ready to test',preparing:'Preparing Preview',ending:'Ending test',cleanup_required:'Cleanup needed',emergency:'Integrity review',idle:'No active test'})[state];
    $('labWorkerName').textContent=session?.workerName ?? getProject()?.name ?? 'Preparing…';
    $('labPreviewName').textContent=session?.previewName ?? 'Creating a private test space…';
    $('labProviderName').textContent=({gemini:'Gemini',openai:'OpenAI',anthropic:'Anthropic'})[session?.provider] ?? '';
    $('labModelName').textContent=session?.model ?? '';
    $('labHealthLabel').textContent=session?.health === 'verified' ? 'Verified and connected' : 'Not checked yet';
    $('labHealthLabel').classList.toggle('verified',session?.health === 'verified');
    banner.hidden = !session && !launching && !emergencies.length;
    $('testLabBannerText').textContent = session ? `Test Lab active: ${session.workerName} · ${session.state}. End Test to confirm Preview cleanup before leaving.` : launching ? 'Creating Test Lab. Keep Studio open.' : 'EMERGENCY MODE: Production integrity review is required.';
    const recoveryKey = session?.state === 'cleanup_required' ? `${session.id}|${session.reason}` : '';
    const recoveryMessage = recoveryKey && dismissedRecoveryKey !== recoveryKey ? session.reason + ' Chat cannot resume after restart; use Retry cleanup.' : '';
    $('testLabRecovery').hidden = !recoveryMessage;
    $('testLabRecoveryMessage').textContent = recoveryMessage;
    const cleanup=session?.state === 'cleanup_required' || session?.state === 'emergency';
    $('labEndLabel').textContent=cleanup ? 'Retry cleanup' : 'End Test';
    $('labExitHelp').textContent=state === 'ending' ? 'Verifying cleanup…' : cleanup ? 'Finish removing the Preview' : 'Delete this temporary Preview';
    const visibleEmergencies = emergencies.filter(e => !dismissedEmergencyKeys.has(`${e.workerName}|${e.accountId}|${e.sessionId || ''}|${e.reason}`));
    $('testLabEmergency').hidden = !visibleEmergencies.length;
    $('testLabEmergency').replaceChildren(...visibleEmergencies.map(e => {
      const key = `${e.workerName}|${e.accountId}|${e.sessionId || ''}|${e.reason}`;
      const box = text('div',''); box.append(text('h2','EMERGENCY MODE'),text('p',e.reason),
        text('p',`${e.workerName} · Account ${e.accountId}${e.previewName ? ' · ' + e.previewName : ''}${e.sessionId ? ' · Session ' + e.sessionId : ''}`),text('p',e.action));
      return box;
    }));
    if (visibleEmergencies.length) {
      const dismiss = text('button','×','alert-dismiss'); dismiss.type='button'; dismiss.setAttribute('aria-label','Dismiss emergency warning');
      dismiss.addEventListener('click',() => {
        for (const e of visibleEmergencies) dismissedEmergencyKeys.add(`${e.workerName}|${e.accountId}|${e.sessionId || ''}|${e.reason}`);
        $('testLabEmergency').hidden = true;
      });
      $('testLabEmergency').append(dismiss);
    }
    const active = Boolean(session || launching);
    panel.hidden = !active;
    $('manageView').classList.toggle('lab-view-active',active);
    document.querySelector('#manageView .manage-grid').inert = active || emergencies.length > 0;
    $('createView').inert = active || emergencies.length > 0;
    $('connectionsView').inert = active || emergencies.length > 0;
  }
  async function status() {
    const serial = ++statusSerial;
    const data = await api('/api/test-lab/status');
    if (serial !== statusSerial) return data;
    emergencies = data.emergencies;
    const next = data.sessions[0] ?? null;
    if (next?.id !== session?.id) {
      ++turn; cancelConfirmation?.();
      history = []; $('labConversation').replaceChildren();
      controller = null; controllerSessionId = null;
    }
    session = next;
    // Real deployments are observed while preparing. Initialize on readiness,
    // then retain the controller across polls so its invocation ledger survives.
    if (next?.state === 'ready' && (!controller || controllerSessionId !== next.id)) {
      try {controller = makeController(next); controllerSessionId = next.id;}
      finally {controls();}
    }
    $('labKey').required = !data.hasEnvironmentKey;
    hasEnvironmentKey = data.hasEnvironmentKey === true;
    $('labKeyArea').hidden = false;
    $('labKeyHelp').textContent = hasEnvironmentKey ? 'If left blank, Studio uses FALCO_TEST_LAB_API_KEY from its process environment. This field is never saved.' : 'Used for this Preview only. Never saved in the browser or session manifest.';
    controls();
    return data;
  }
  async function projectLoaded() {
    eligibility = false; $('testLabEligibility').textContent = 'Checking Test Lab eligibility…'; controls();
    const project = getProject();
    if (!project || session || launching) return;
    const result = await api(`/api/test-lab/projects/${encodeURIComponent(project.folder)}/eligibility`);
    if (getProject() !== project) return;
    eligibility = result.eligible;
    $('testLabEligibility').textContent = result.eligible ? 'Verified managed Worker · isolated Preview ready.' : `Unavailable: ${result.reason ?? 'Worker verification failed.'}`;
    $('openTestLab').title = result.reason ?? 'Open an isolated Worker Preview';
    await status(); controls();
  }
  async function waitJob(job) {
    let current = job;
    while (!['ready','failed'].includes(current.status)) {
      await new Promise(resolve => setTimeout(resolve,400));
      ({job:current} = await api('/api/jobs/' + job.id));
      $('labProgress').textContent = current.events.map(e => e.message).join('\n');
      await status();
    }
    if (current.status === 'failed') throw Error(current.error);
  }
  function playEffect(effect) {
    if (!Object.hasOwn(EFFECT_MESSAGES,effect)) return {ok:false,code:'effect_not_allowed'};
    const stage = $('labEffect'); stage.dataset.effect = effect;
    stage.textContent = {celebrate:'🎉 ✨ 🎊',cry:'🌧 💧 🌧',sing:'♫ ♪ ♬'}[effect];
    stage.setAttribute('aria-label',effect + ' effect');
    for (const button of panel.querySelectorAll('[data-lab-effect]')) button.setAttribute('aria-pressed',String(button.dataset.labEffect === effect));
    for (const animation of stage.getAnimations()) {animation.currentTime=0;animation.play();}
    $('labPlaygroundStatus').textContent=EFFECT_MESSAGES[effect];
    return {ok:true,data:{effect},message:EFFECT_MESSAGES[effect]};
  }
  function makeController(active) {
    const effects = Object.fromEntries(['celebrate','cry','sing'].map(effect => ['ui.' + effect,async () => playEffect(effect)]));
    const demoApi = async (method, endpoint, params, context, actionId, body) => {
      const url = `/api/test-lab/sessions/${active.id}/demo-api/${endpoint}`;
      try {
        const response = await fetch(url,{method,cache:'no-store',signal:context.signal,
          headers:{'Content-Type':'application/json','X-Falco-Local-Token':getToken(),
            'X-Falco-Action-Request-Id':context.requestId,'X-Falco-Action-Id':actionId},
          ...(body === undefined ? {} : {body:JSON.stringify(body)})});
        const result = await response.json();
        return response.ok ? result : {ok:false,code:'demo_api_request_failed',message:result.error};
      } finally {await inspector().catch(() => {});}
    };
    return createActionController(active.actions,{...effects,
      'ui.write_text':async ({text:value}) => {
        $('labTargetText').value=value;
        $('labTargetText').dispatchEvent(new Event('input',{bubbles:true}));
        return {ok:true,data:{text:$('labTargetText').value},message:'The playground text box was updated.'};
      },
      'api.records.get':(params,ctx) => demoApi('GET','records?recordId='+encodeURIComponent(params.recordId),params,ctx,'api.records.get'),
      'api.tickets.create':(params,ctx) => demoApi('POST','tickets',params,ctx,'api.tickets.create',params),
      'api.tickets.update':(params,ctx) => demoApi('PATCH','tickets/'+encodeURIComponent(params.ticketId),params,ctx,'api.tickets.update',{status:params.status}),
      'api.records.archive':(params,ctx) => demoApi('DELETE','records/'+encodeURIComponent(params.recordId),params,ctx,'api.records.archive')});
  }
  async function inspector() {
    if (!session) return;
    const {records} = await api(`/api/test-lab/sessions/${session.id}/inspector`);
    $('labInspector').replaceChildren(...records.map(record => {
      const item = document.createElement('details'); item.className = 'lab-api-call';
      item.append(text('summary',`${record.method} · HTTP ${record.responseStatus} · ${record.durationMs} ms · ${record.success ? 'Success' : 'Failed'} · ${record.timestamp}`));
      item.append(text('p',`${record.actionId} · Request ${record.requestId} · ${record.endpoint}`));
      for (const [title,value] of [['Request',{query:record.query,payload:record.requestPayload,idempotencyKey:record.idempotencyKey}],['Response',record.responsePayload]]) {
        const part = document.createElement('details'); part.append(text('summary',title),text('pre',JSON.stringify(value,null,2)));
        const copy = text('button','Copy ' + title.toLowerCase(),'btn ghost');copy.type='button';
        copy.addEventListener('click',() => void navigator.clipboard.writeText(JSON.stringify(value,null,2)).then(() => {copy.textContent='Copied';}).catch(() => {copy.textContent='Copy unavailable';}));
        part.append(copy); item.append(part);
      }
      return item;
    }));
    $('labInspectorEmpty').hidden = records.length > 0;
  }
  async function confirmation(action) {
    const summary=describeLabAction(action);
    const card = text('div','', 'lab-action-card');card.append(text('strong',summary.title),text('p',summary.description),technicalDetails(action));
    $('labConversation').append(card);
    card.scrollIntoView({block:'nearest'});
    return new Promise(resolve => {
      const settle = confirmed => {cancelConfirmation=null;for (const button of card.querySelectorAll('button')) button.disabled=true;resolve(confirmed);};
      cancelConfirmation = () => settle(false);
      for (const [label,value] of [[summary.confirmLabel ?? 'Confirm',true],['Cancel',false]]) {
        const button=text('button',label,'btn outline');button.type='button';button.dataset.labConfirm=value ? 'yes' : 'no';button.addEventListener('click',() => settle(value));card.append(button);
      }
    });
  }
  async function send(prompt) {
    if (!session || session.state !== 'ready' || !controller || controllerSessionId !== session.id || working || emergencies.length) return;
    const actionController = controller;
    const active = session, sequence = ++turn;
    working = true; controls(); $('labMessage').value='';
    message('user',prompt);
    const prior = history.slice(-8);
    history.push({role:'user',content:prompt.slice(0,1000)});
    try {
      let result = await api(`/api/test-lab/sessions/${active.id}/chat`,{method:'POST',data:{message:prompt,history:prior}});
      for (let depth=0; depth<5; depth++) {
        if (sequence !== turn) return;
        message('assistant',result.reply); history.push({role:'assistant',content:result.reply.slice(0,1000)});history=history.slice(-8);
        $('labProviderMetadata').textContent = `${result.metadata.provider} / ${result.metadata.model} · ${result.metadata.latencyMs} ms · Request ${result.metadata.requestId ?? 'unavailable'}`;
        if (!result.action) break;
        const spec=actionController.definition(result.action.id);
        if (!spec) throw Error('This action is unavailable in the current test. Start a new Test Lab session to load the latest actions.');
        message('proposal',describeLabAction(result.action).description,result.action);
        const confirmed = !spec?.requiresConfirmation || await confirmation(result.action);
        if (sequence !== turn) return;
        const outcome = confirmed ? await actionController.dispatch(result.action,{requestId:result.actionRequestId,confirmed}) :
          {executed:false,result:{requestId:result.actionRequestId,action:result.action,status:'cancelled',message:'The user cancelled the action.'}};
        if (sequence !== turn) return;
        message('result',describeLabResult(result.action,outcome.result ?? {status:'error'}),outcome.result ?? {status:'error',reason:outcome.reason});
        if (!outcome.result) throw Error('Action could not be validated: ' + outcome.reason);
        if (depth === 4) throw Error('Action follow-up limit reached. Start a new message.');
        result = await api(`/api/test-lab/sessions/${active.id}/chat`,{method:'POST',data:{message:'Acknowledge this actual action result. Do not repeat the action.',history:history.slice(-8),actionResult:outcome.result}});
      }
    } catch (error) {if (sequence === turn) message('error',error.message);}
    finally {working=false;controls();await inspector().catch(() => {});}
  }
  function resetLabModel(preferred = '') {
    ++modelFetchSerial;
    const select = $('labModel');
    select.replaceChildren(new Option(preferred ? `Saved model · ${preferred}` : 'Fetch models to choose a model', preferred));
    select.value = preferred;
    select.disabled = !preferred;
    setLabModelStatus('idle', preferred
      ? 'Saved model retained. Enter the Test Lab API key to fetch the current model catalog.'
      : 'Enter your Test Lab API key, then fetch available models.');
  }
  let modelFetchSerial = 0;
  function setLabModelStatus(state, message) {
    const status = $('labModelStatus');
    status.dataset.state = state;
    status.textContent = message;
    $('dismissLabModelStatus').hidden = !['error','warning'].includes(state);
  }
  $('dismissLabModelStatus').addEventListener('click', () => setLabModelStatus('idle',''));
  async function loadLabModels() {
    const apiKey = $('labKey').value.trim();
    if (!apiKey && !hasEnvironmentKey) {
      setLabModelStatus('error','Enter the dedicated Test Lab API key before fetching models.');
      sounds?.play('warning');
      throw Error('Enter the dedicated Test Lab API key before fetching models.');
    }
    const serial = ++modelFetchSerial;
    const button = $('labLoadModels'), select = $('labModel'), status = $('labModelStatus');
    button.disabled = true; button.dataset.loading='true'; button.setAttribute('aria-busy','true');
    setLabModelStatus('loading','Contacting the provider and retrieving available models…');
    try {
      const result = await api('/api/provider-models',{method:'POST',data:{provider:$('labProvider').value,...(apiKey ? {apiKey} : {useTestLabKey:true})}});
      if (serial !== modelFetchSerial) return;
      const rows = result.models ?? [];
      if (!rows.length) {
        select.replaceChildren(new Option('No compatible models found',''));
        select.value=''; select.disabled=true;
        setLabModelStatus('warning','Provider responded, but no compatible models were returned. Check the key or permissions.');
        sounds?.play('warning');
        return;
      }
      select.replaceChildren(new Option('Select a model',''),...rows.map(item => new Option(
        item.label && item.label !== item.id ? `${item.label} · ${item.id}` : item.id,item.id)));
      select.disabled = false;
      const project = getProject();
      select.value = project?.provider === $('labProvider').value && rows.some(item => item.id === project.model)
        ? project.model : '';
      setLabModelStatus('success',`✓ ${rows.length} compatible models loaded. ${select.value ? 'Saved model selected.' : 'Choose a model to continue.'}`);
      sounds?.play('success');
    } catch(error) {
      if (serial === modelFetchSerial) {
        setLabModelStatus('error',`Could not load models: ${error.message}`);
        sounds?.play('error');
      }
      throw error;
    } finally {
      if (serial === modelFetchSerial) {
        button.disabled=false; delete button.dataset.loading; button.removeAttribute('aria-busy');
      }
    }
  }
  // Local experiment planner and report viewer. No credentials enter the browser,
  // and the Preview's fictional action/knowledge setup is never reused here.
  const experimentDialog=$('labExperimentDialog');
  function updateExperimentPlan(){
    const project=getProject(), folder=project?.folder;
    const arms=$('labExperimentArms').value, repeats=Number($('labExperimentRepeats').value), budget=Number($('labExperimentBudget').value),library=$('labExperimentLibrary').value,suite=$('labExperimentSuite').value;
    const valid=project?.name==='falco-studio-copilot' && /^[a-z][a-z0-9-]{1,61}[a-z0-9]$/.test(folder??'') && ['0,1,3,5','0,1','0,3','0,5'].includes(arms) && Number.isInteger(repeats)&&repeats>=1&&repeats<=5&&Number.isInteger(budget)&&budget>=128&&budget<=8000&&['bundled','project'].includes(library)&&['canonical','held-out'].includes(suite);
    const count=valid?45*arms.split(',').length*repeats:0;
    $('labExperimentCommand').textContent=valid?`npm.cmd run falco:qa:experiment -- --project ${folder} --library ${library} --suite ${suite} --arms "${arms}" --repeats ${repeats} --context-budget ${budget} --max-requests ${count} --plan`:'';
    $('labExperimentEstimate').textContent=valid?`${project.provider} / ${project.model} · ${18*arms.split(',').length*repeats} scenario evaluations · up to ${count} real provider calls including canaries if authorized.`:'Select valid example counts, repeats and context budget.';
    $('labExperimentCopy').disabled=!valid;
  }
  $('openLabExperiment').addEventListener('click',()=>{
    if(getProject()?.name!=='falco-studio-copilot'||isBusy()||working||session||emergencies.length)return;
    if(hasEdits()&&!window.confirm('Experiments use saved settings only. Continue without saving editor changes?'))return;
    updateExperimentPlan();experimentDialog.showModal();
  });
  for(const id of ['labExperimentArms','labExperimentRepeats','labExperimentBudget','labExperimentLibrary','labExperimentSuite'])$(id).addEventListener('input',updateExperimentPlan);
  $('labExperimentClose').addEventListener('click',()=>experimentDialog.close());
  $('labExperimentCopy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('labExperimentCommand').textContent);$('labExperimentCopy').textContent='Copied';}catch{$('labExperimentCopy').textContent='Select command to copy';}});
  $('labExperimentReport').addEventListener('change',async()=>{
    const target=$('labExperimentResults'),file=$('labExperimentReport').files[0];target.replaceChildren();if(!file)return;
    try{
      if(file.size>15_000_000)throw Error('Report exceeds 15 MB.');
      const report=JSON.parse(await file.text());
      if(report?.schemaVersion!==1||report.mode!=='local-real-provider-simulated-actions'||!Array.isArray(report.summary)||report.summary.length<2||report.summary.length>4||!Array.isArray(report.records)||report.records.length>360)throw Error('Invalid Release E experiment report.');
      target.append(text('p',`${report.complete===true?'Complete':'Incomplete / blocked'} · ${report.identity?.suite??'canonical'} · ${report.identity?.provider??'Unknown provider'} / ${report.identity?.model??'Unknown model'} · ${report.requestsUsed??'Unknown'} total chat requests (including canaries).`));
      if(report.complete!==true)target.append(text('p','Partial results are not a complete intelligence comparison. '+(report.haltReason??''),'helper'));
      const fmt=(n,d=0)=>Number.isFinite(n)?Number(n).toFixed(d):'—';
      for(const row of report.summary){
        const line=text('details','');line.append(text('summary',`${row.arm} examples: ${row.passed}/${row.scored} scored · ${fmt(Number.isFinite(row.passRate)?100*row.passRate:null,1)}% · paired Δ ${fmt(Number.isFinite(row.pairedDelta)?100*row.pairedDelta:null,1)} pp`));
        line.append(text('p',`Approved ${row.scopeBreakdown?.approved?.passed??'—'}/${row.scopeBreakdown?.approved?.scored??'—'} scored; draft ${row.scopeBreakdown?.draft?.passed??'—'}/${row.scopeBreakdown?.draft?.scored??'—'} scored (simulated only).`),text('p',`Planned ${row.planned}; reasoning failures ${row.reasoningFailures}; response quality failures ${row.responseQualityFailures}; infrastructure ${row.infrastructureFailures}; configuration ${row.configurationFailures}; blocked ${row.blocked}; matched pairs ${row.pairedCount}.`),
          text('p',`Mean latency ${fmt(row.meanLatencyMs)} ms; mean retrieved ${fmt(row.meanSelectedExamples,2)}; estimated example tokens ${fmt(row.meanEstimatedExampleTokens)}; known input/output tokens ${fmt(row.knownInputTokens)} / ${fmt(row.knownOutputTokens)}; mean ${fmt(row.meanInputTokens)} / ${fmt(row.meanOutputTokens)} per measured call (coverage ${row.usageCoverage}/${row.chatRequests}); known provider calls ${fmt(row.knownProviderCalls)}.`));
        for(const record of report.records.filter(r=>r.arm===row.arm)){
          const detail=text('details','');detail.append(text('summary',`Repeat ${record.repeat} · ${record.useCaseId} · ${record.status}`));
          detail.append(text('p',`${record.useCaseStatus??''} · ${record.category??'scored'} · ${record.stage??''} · ${record.failureKind??record.errorCode??''}`));
          for(const [i,request] of (Array.isArray(record.requests)?record.requests.slice(0,6):[]).entries())detail.append(text('p',`Request ${i+1}: ${fmt(request.latencyMs)} ms · ${fmt(request.examples?.estimatedTokens)} estimated example tokens · ${(request.examples?.selected??[]).map(s=>s.id).join(', ')||'none'} · provider ${request.provider?.finalProvider??'unknown'} · fallback ${request.provider?.fallbackUsed===true?'used':'not reported used'}`,'helper'));
          line.append(detail);
        }
        target.append(line);
      }
    }catch(error){target.append(text('p','Unable to read experiment report: '+error.message,'form-error'));}
  });
  $('openTestLab').addEventListener('click',() => {
    if (isBusy() || !eligibility) return;
    if (hasEdits() && !window.confirm('You have unsaved editor changes. Start Test Lab from the saved Worker source and keep your editor buffer unchanged? Cancel to return to editing.')) return;
    const project=getProject(), provider=['gemini','openai','anthropic'].includes(project.provider) ? project.provider : 'anthropic';
    $('labProvider').value=provider;resetLabModel(provider === project.provider ? project.model : '');
    $('labKey').value='';$('labLaunchErrorMessage').textContent='';$('labLaunchError').hidden=true;launch.showModal();
  });
  $('labProvider').addEventListener('change',() => { $('labKey').value='';resetLabModel(); });
  $('labKey').addEventListener('input',() => resetLabModel());
  $('labLoadModels').addEventListener('click',() => void loadLabModels().catch(() => {}));
  $('labLaunchCancel').addEventListener('click',() => { $('labKey').value='';launch.close(); });
  $('testLabRecovery').querySelector('[data-dismiss-alert]')?.addEventListener('click',() => {
    const current = session?.state === 'cleanup_required' ? `${session.id}|${session.reason}` : '';
    dismissedRecoveryKey = current;
    $('testLabRecovery').hidden = true;
  });
  launch.addEventListener('close',() => {$('labKey').value='';});
  $('labLaunchForm').addEventListener('submit',async event => {
    event.preventDefault();if (launching) return;
    const project=getProject();
    if (!$('labModel').value) { $('labLaunchErrorMessage').textContent='Choose a model before starting the Preview.'; $('labLaunchError').hidden=false; return; }
    const input={folder:project.folder,revision:project.revision,provider:$('labProvider').value,model:$('labModel').value,apiKey:$('labKey').value};
    $('labKey').value='';launching=true;launch.close();returnToManage();controls();
    try {
      const {job}=await api('/api/test-lab/start',{method:'POST',data:input}); input.apiKey='';
      await waitJob(job); await status();
    } catch (error) {message('error',error.message);$('labProgress').textContent=error.message;$('manageErrorMessage').textContent=error.message;$('manageError').hidden=false;await status();}
    finally {input.apiKey='';launching=false;controls();}
  });
  $('labChatForm').addEventListener('submit',event => {event.preventDefault();const prompt=$('labMessage').value.trim();if(prompt) void send(prompt);});
  for (const suggestion of LAB_SUGGESTIONS) {
    const button=text('button','', 'lab-suggestion');button.type='button';button.dataset.labSuggestion=suggestion.id;
    button.append(text('span',suggestion.kind,'lab-suggestion-kind'),text('span',suggestion.label),text('span','↗','lab-suggestion-arrow'));
    button.title=suggestion.prompt;
    button.addEventListener('click',() => void send(suggestion.prompt));
    $('labSuggestions').append(button);
  }
  for (const button of panel.querySelectorAll('[data-lab-effect]')) button.addEventListener('click',() => playEffect(button.dataset.labEffect));
  $('labTargetText').addEventListener('input',() => {$('labPlaygroundStatus').textContent='Playground text box updated.';});
  $('labEnd').addEventListener('click',async () => {
    if (!session || launching || !window.confirm(`End Test and delete only Preview ${session.previewName}?`)) return;
    ++turn;cancelConfirmation?.();working=true;launching=true;controls();
    try {
      const {job}=await api(`/api/test-lab/sessions/${session.id}/end`,{method:'POST',data:{confirmation:session.previewName}});
      await waitJob(job); session=null;controller=null;controllerSessionId=null;history=[];$('labConversation').replaceChildren();$('labInspector').replaceChildren();$('labEffect').textContent='';$('labTargetText').value='';$('labPlaygroundStatus').textContent='';
      await status();
    } catch(error) {$('labProgress').textContent=error.message;await status();}
    finally {working=false;launching=false;controls();editorChanged();if (!session) await projectLoaded().catch(() => {});}
  });
  $('testLabReturn').addEventListener('click',returnToManage);
  window.addEventListener('beforeunload',event => {if(session || launching) {event.preventDefault();event.returnValue='';}});
  setInterval(() => {if (!document.hidden && !launching) void status().catch(() => {});},3000);
  return {projectLoaded,status,controls,get active(){return Boolean(session || launching);},
    allowNavigation(target) {return target === 'manage' || (!session && !launching) || window.confirm('A Test Lab Preview is still active. Leave this view while keeping the session running? Return to Test Lab and End Test to confirm cleanup.');},
    allowWorkerSwitch() {if(!session && !launching) return true;window.alert('End Test and confirm Preview cleanup before switching Workers.');return false;}};
}
