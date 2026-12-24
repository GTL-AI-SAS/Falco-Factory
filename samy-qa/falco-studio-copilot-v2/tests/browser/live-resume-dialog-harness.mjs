import fs from 'node:fs/promises';

// Exercise the real Studio dialog and handlers with a synthetic local API.
// This harness deliberately never mounts the provider runner or sends network requests.
export async function buildLiveResumeDialogHarness(){
  const htmlSource=await fs.readFile(new URL('../../../../ui/index.html',import.meta.url),'utf8');
  const source=await fs.readFile(new URL('../../../../ui/app.js',import.meta.url),'utf8');
  const dialog=htmlSource.match(/<dialog id="qualificationLiveDialog"[\s\S]*?<\/dialog>/)?.[0];
  if(!dialog)throw Error('Live qualification dialog missing.');
  const slice=(start,end)=>{
    const a=source.indexOf(start),b=source.indexOf(end,a+start.length);
    if(a<0||b<0)throw Error('Live qualification handler source missing.');
    return source.slice(a,b);
  };
  const script=`(() => {
    const $=id=>document.getElementById(id);
    const managed={name:'falco-studio-copilot',provider:'gemini',model:'gemini-test'};
    const qualification={technical:{status:'PASS'},suite:{repeats:1,live:[{id:'CASE-A',steps:[]},{id:'CASE-B',steps:[]}]}};
    const fallbackQualificationRequestCount=()=>0;
    const qualificationRunBusy=false;
    let liveResumeDialogContext=null,lastLiveQualificationRun=null;
    const sounds={play(){}};
    const projectRoute=()=>'/mock';
    const renderOptions=(select,items)=>{select.replaceChildren(...items.map(([id,label])=>new Option(label,id)));};
    const schedule={scenarioDelayMs:5000,turnDelayMs:1000,fallbackDelayMs:1000,adaptiveQuotaHandling:true,maxRetries:3,evaluator:{enabled:true,provider:'gemini',model:'gemini-test',credentialSource:'dedicated'}};
    let response={requirements:{valid:true,provider:'gemini',model:'gemini-test',primary:{binding:'GEMINI_API_KEY',configured:false},fallback:[{provider:'gemini',model:'gemini-fallback',binding:'FALLBACK_API_KEY',configured:false}]},resume:{available:true,calls:53,schedule},savedProfile:{available:true,profile:{settings:{requestCap:156,...schedule}}}};
    const api=async()=>response;
    const requests=[];const invalid=[];
    const runQualificationTask=async(task,options)=>{requests.push({task,...options,credentials:{...options.credentials}});};
    ${slice('  function renderLiveCredentialFields(requirements){',"  $('qualificationLiveResumeCheckpoint').addEventListener")}
    ${slice('  async function submitLiveQualification(event){','  async function controlLiveQualification(action){')}
    $('qualificationLiveForm').addEventListener('invalid',e=>invalid.push(e.target.id),true);
    window.harness={requests,invalid,open:openLiveQualificationDialog,setVault:available=>{response.savedProfile.available=available;},setCheckpoint:available=>{response.resume.available=available;}};
  })();`;
  const html=`<!doctype html><meta charset="utf-8"><style>[hidden]{display:none!important}</style>${dialog}<button id="qualificationLiveRerunFailed"></button>`;
  return {html,script};
}

// Shared browser scenario: use the actual native form submission path, not
// dispatchEvent('submit'), which would conceal the original validation bug.
export async function liveResumeBrowserScenario(){
  const $=id=>document.getElementById(id);
  const assert=(condition,message)=>{if(!condition)throw Error(message);};
  const h=window.harness,form=$('qualificationLiveForm');
  const credentials=()=>[...$('qualificationLiveCredentialFields').querySelectorAll('input')];
  const change=id=>$(id).dispatchEvent(new Event('change',{bubbles:true}));
  const authorize=()=>{$('qualificationLiveWorkerConfirm').value='falco-studio-copilot';$('qualificationLiveAuthorize').checked=true;};
  const close=async()=>{$('qualificationLiveDialog').close();await new Promise(r=>setTimeout(r,40));};
  const submit=async()=>{form.requestSubmit($('qualificationLiveSubmit'));await new Promise(r=>setTimeout(r,40));};
  await h.open([],{preferResume:true});
  assert($('qualificationLiveCredentialFields').hidden,'vault inputs must be hidden');
  assert(credentials().every(i=>i.disabled&&!i.required&&!i.willValidate),'hidden inputs must be excluded from native validation');
  assert(Number($('qualificationLiveRequestCap').min)===54,'resume cap must exceed consumed attempts');
  $('qualificationLiveWorkerConfirm').value='falco-studio-copilot';
  await submit();assert(h.requests.length===0,'unchecked authorization must block submission');
  h.invalid.length=0;
  $('qualificationLiveAuthorize').checked=true;$('qualificationLiveWorkerConfirm').value='wrong-worker';
  await submit();assert(h.requests.length===0,'wrong Worker identity must block submission');
  authorize();$('qualificationLiveRequestCap').value='180';
  await submit();
  assert(h.requests.length===1&&h.requests[0].resumeLive===true,'saved-vault resume must reach submission');
  assert(h.requests[0].maxProviderRequests===180,'operator-approved cap must reach submit handler');
  assert(Object.keys(h.requests[0].credentials).length===0,'hidden inputs must not enter payload');
  assert(h.invalid.length===0,'vault resume must not trigger invalid controls');
  await h.open([],{preferResume:true});
  $('qualificationLiveResume').checked=false;change('qualificationLiveResume');
  assert(!$('qualificationLiveCredentialFields').hidden&&credentials().every(i=>!i.disabled&&i.required),'fresh mode must restore required credential fields');
  assert(!$('qualificationLiveRememberCredentials').checked,'fresh mode must not inherit vault opt-in');
  authorize();await submit();
  assert(h.requests.length===1&&h.invalid.includes(credentials()[0].id),'fresh missing keys must block submission');
  assert(!$('qualificationLiveError').hidden,'validation errors must be visible');
  $('qualificationLiveResume').checked=true;change('qualificationLiveResume');
  assert(credentials().every(i=>i.disabled&&!i.required),'rechecking resume must disable hidden inputs');
  $('qualificationLiveScope').value='selected';change('qualificationLiveScope');
  assert(!$('qualificationLiveResume').checked&&$('qualificationLiveResume').disabled,'diagnostic mode must not resume');
  assert(credentials().every(i=>!i.disabled&&i.required),'diagnostics must use visible credential fields');
  await close();
  h.setVault(false);await h.open([],{preferResume:true});
  assert(credentials().every(i=>!i.disabled&&i.required),'resume without vault must show required inputs');
  authorize();for(const i of credentials())i.value='synthetic-key-123456';
  await submit();
  assert(h.requests.length===2&&h.requests[1].resumeLive&&Object.keys(h.requests[1].credentials).length===2,'re-entered keys must reach the resume handler');
  h.setCheckpoint(false);await h.open();
  assert($('qualificationLiveResume').disabled,'unavailable checkpoint must remain disabled');
  $('qualificationLiveScope').value='selected';change('qualificationLiveScope');$('qualificationLiveScope').value='full';change('qualificationLiveScope');
  assert($('qualificationLiveResume').disabled,'scope toggle must not resurrect an unavailable checkpoint');
  await close();
  return {passed:true,submittedRequests:h.requests.length};
}
