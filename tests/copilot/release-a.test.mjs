import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {ACTION_CONTINUATION_MESSAGE, ACTION_RESULT_PREFIX, buildWorkflowHistory, compactActionResult, createFalcoClient} from '../../frontend-kit-template/core/falco-client.js';
import {confirmBoundAction, runSequentialActionWorkflow} from '../../frontend-kit-template/core/falco-workflow.js';
import {createActionController} from '../../frontend-kit-template/actions/action-controller.js';
import {normalizeActions} from '../../frontend-kit-template/actions/action-contract.js';
import {askActionProvider} from '../../templates/worker/src/client-actions.mjs';
import {createStudioCopilotHandlers} from '../../ui/copilot-actions.js';
import {collectLiveScenarioRecords, parseTestSummary} from '../../falco-qa/lib/cli.mjs';
import {recordLiveScenario,safeScenarioFailure} from '../../falco-qa/lib/live-client.mjs';
import {generate} from '../../lib/projects/generate.mjs';
import {normalizeConfig} from '../../lib/shared/args.mjs';
import {readProject} from '../../lib/projects/projects.mjs';
import {planRuntimeUpgrade} from '../../lib/runtime/runtime-upgrades.mjs';

const actions=normalizeActions([
  {id:'demo.navigate',description:'Navigate to the specified view.',parameters:{view:{type:'string',enum:['create','manage']}},requiresConfirmation:false,resultFields:['view','note']},
  {id:'demo.delete',description:'Delete a local copy.',parameters:{name:{type:'string',maxLength:100},acknowledge:{type:'string',enum:['DELETE LOCAL COPY']}},requiresConfirmation:true,resultFields:['name']}
]);
const first={id:'demo.navigate',params:{view:'create'}};
const second={id:'demo.delete',params:{name:'falco-synthetic',acknowledge:'DELETE LOCAL COPY'}};
const result=(action=first,status='success',requestId=randomUUID(),data={view:'create'})=>({requestId,action,status,data});
const original='Open Create and delete the specified local synthetic copy only after confirmation.';

test('all three providers get one original intent, an assistant proposal and an explicit untrusted result, never result data in the system prompt',async()=>{
  const previous=result(first,'success',randomUUID(),{view:'create',note:'PRIOR_RESULT_SENTINEL'});
  const latest=result(second,'success',randomUUID(),{name:'LATEST_RESULT_SENTINEL'});
  const history=buildWorkflowHistory({original,results:[previous],proposal:latest.action});
  for(const provider of ['gemini','openai','anthropic']) {
    for(const status of ['success','error','cancelled','unknown']) {
      let body;
      const output={reply:'Acknowledged.',action:second}; // raw duplicate must remain visible for successful continuations
      const response=await askActionProvider({env:{PROVIDER:provider,MODEL:'fake-model',GEMINI_API_KEY:'fake',OPENAI_API_KEY:'fake',ANTHROPIC_API_KEY:'fake'},instructions:'System policy.',history,
        message:ACTION_CONTINUATION_MESSAGE+'\nCurrent view: manage',actions,actionResult:{...latest,status},actionProtocol:3,
        fetcher:async(_url,init)=>{
          body=JSON.parse(init.body);
          return Response.json(provider==='gemini' ? {candidates:[{content:{parts:[{text:JSON.stringify(output)}]}}]} : provider==='openai' ? {output_text:JSON.stringify(output)} : {content:[{type:'tool_use',name:'falco_action_response',input:output}],stop_reason:'tool_use'});
        }});
      const system=provider==='gemini'?body.systemInstruction.parts[0].text:provider==='openai'?body.instructions:body.system;
      const turns=provider==='gemini'?body.contents.map(item=>({role:item.role==='model'?'assistant':item.role,content:item.parts.map(part=>part.text).join('\n')})):provider==='openai'?body.input:body.messages;
      const texts=turns.map(item=>item.content).join('\n');
      assert.equal(texts.split(original).length,2,provider);
      assert.doesNotMatch(system,/PRIOR_RESULT_SENTINEL|LATEST_RESULT_SENTINEL/);
      assert.match(texts,/PRIOR_RESULT_SENTINEL/);
      assert.equal(texts.split('LATEST_RESULT_SENTINEL').length,2);
      assert.ok(turns.some(item=>item.role==='assistant' && item.content.includes('Action proposed (not executed):') && item.content.includes(second.id)));
      assert.match(turns.at(-1).content,/Current client UI context/);
      assert.ok(turns.at(-1).content.includes(latest.requestId));
      assert.ok(turns.at(-1).content.includes(`"status":"${status}"`));
      assert.deepEqual(response.action,status==='success'?second:undefined);
    }
  }
});

test('old duplicated-request clients are interpreted as continuations rather than a new task',async()=>{
  let body;
  await askActionProvider({env:{PROVIDER:'openai',MODEL:'fake',OPENAI_API_KEY:'fake'},instructions:'Policy',history:[{role:'user',content:original}],message:original,actions,actionResult:result(),actionProtocol:3,fetcher:async(_url,init)=>{body=JSON.parse(init.body);return Response.json({output_text:'{"reply":"Done."}'});}});
  assert.equal(body.input.map(item=>item.content).join('\n').split(original).length,2);
  assert.match(body.input.at(-1).content,/not a new user request/);
});

test('bounded workflow context retains a 2,000-character goal, earlier action identities and parseable compact records',()=>{
  const goal='a'.repeat(1000)+'b'.repeat(1000);
  const previous=Array.from({length:4},()=>result({id:'demo.large',params:{value:'x'.repeat(1800)}},'success',randomUUID(),{large:'z'.repeat(700)}));
  const history=buildWorkflowHistory({baseHistory:Array(8).fill({role:'assistant',content:'old'}),original:goal,results:previous,proposal:first,maxHistory:7});
  assert.equal(history.length,7);
  assert.equal(history.slice(0,2).map(item=>item.content).join(''),goal);
  assert.ok(history.every(item=>item.content.length<=1000));
  for (const [index,item] of history.slice(2,6).entries()) {
    const record=JSON.parse(item.content.slice(ACTION_RESULT_PREFIX.length));
    assert.equal(record.requestId,previous[index].requestId);assert.equal(record.action.id,'demo.large');assert.equal(record.omitted,true);
  }
  assert.equal(compactActionResult(result()).role,'user');
});

test('workflow blocks duplicate completed actions with new IDs, reused request IDs with different actions, and mis-correlated outcomes',async()=>{
  const action={id:'demo.same',params:{a:'x',b:'y'}};
  for(const next of [{action:{id:'demo.same',params:{b:'y',a:'x'}},actionRequestId:'second'},{action:second,actionRequestId:'first'}]) {
    let executions=0;
    const outcome=await runSequentialActionWorkflow({action,requestId:'first',execute:async (a,id)=>{executions++;return {result:{requestId:id,action:a,status:'success'}};},complete:async()=>next});
    assert.equal(outcome.status,'repeated_action');assert.equal(executions,1);
  }
  for(const wrong of [{requestId:'wrong',action,status:'success'},{requestId:'first',action:second,status:'success'}]) {
    let completions=0;
    const outcome=await runSequentialActionWorkflow({action,requestId:'first',execute:async()=>({result:wrong}),complete:async()=>{completions++;}});
    assert.equal(outcome.status,'invalid_result');assert.equal(completions,0);
  }
});

test('confirmation is bound to the exact proposal and current account context; model acknowledgement is not host consent',async()=>{
  const proposal=structuredClone(second);
  let account='a';
  assert.equal(await confirmBoundAction({action:proposal,requestId:'one',getContext:()=>({account}),confirm:async()=>{account='b';return true;}}),false);
  assert.equal(await confirmBoundAction({action:proposal,requestId:'one',getContext:()=>({account}),confirm:async a=>{a.params.name='other';return true;}}),false);
  assert.equal(await confirmBoundAction({action:proposal,requestId:'one',getContext:()=>({account}),confirm:async()=>true}),true);
  let calls=0;
  const controller=createActionController(actions,{'demo.delete':()=>{calls++;return {ok:true};}});
  assert.equal((await controller.dispatch(second,{requestId:randomUUID()})).reason,'confirmation_required');assert.equal(calls,0);
  assert.equal((await controller.dispatch({...second,params:{...second.params,confirmed:true}},{requestId:randomUUID(),confirmed:true})).reason,'not_allowed');assert.equal(calls,0);
});

test('separate user workflows may legitimately request the same action again; one result cannot be overwritten',async()=>{
  let id;
  const client=createFalcoClient({endpoint:'https://test.invalid/chat',actions,actionProtocol:3,fetchImpl:async(_url,init)=>{
    const body=JSON.parse(init.body);
    if(!body.actionResult){id=randomUUID();return Response.json({reply:'Navigating.',action:first,actionRequestId:id,actionDefinition:actions[0]});}
    return Response.json({reply:'Done.'});
  }});
  for (let i=0;i<2;i++) {await client.send('Open Create');await client.completeAction(result(first,'success',id));assert.equal(client.pendingAction,null);}
  const failing=createFalcoClient({endpoint:'https://test.invalid/chat',actions,actionProtocol:3,fetchImpl:async(_url,init)=>{
    if(JSON.parse(init.body).actionResult)throw Error('Network failed');
    id=randomUUID();return Response.json({reply:'Navigating.',action:first,actionRequestId:id,actionDefinition:actions[0]});
  }});
  await failing.send('Open Create');const recorded=result(first,'success',id);
  await assert.rejects(failing.completeAction(recorded),/conectar/);
  assert.throws(()=>failing.abandonActionResult({...recorded,status:'error'}),/cannot be replaced/);
  failing.abandonActionResult(recorded);
});

test('Studio connection verification failures cannot authorize continuation; discovery rejects another account and update cannot switch projects',async()=>{
  const account='a'.repeat(32),calls=[];
  const handlers=createStudioCopilotHandlers({api:async(url)=>{calls.push(url);return url.includes('verify')?{connected:true,selectedAccount:account,permissions:{workersRead:{status:'failed'}}}:{accountId:'b'.repeat(32),workers:[]};},getManagedProject:()=>({name:'falco-other'})});
  const failed=await handlers['studio.connections.verify']({accountId:account});assert.equal(failed.ok,false);
  const mismatched=await handlers['studio.workers.discover']({accountId:account});assert.equal(mismatched.ok,false);assert.equal(mismatched.data,undefined);assert.match(mismatched.message,/account mismatch/);
  const count=calls.length;const blocked=await handlers['studio.project.run_current']({workerName:'falco-target',mode:'update'});assert.equal(blocked.ok,false);assert.match(blocked.message,/Open falco-target/);assert.equal(calls.length,count);
});

test('scenario collector reports missing, duplicate and malformed records and never confuses blocked with passed',()=>{
  const a={useCaseId:'A',status:'passed',actionTrace:[]};
  const result=collectLiveScenarioRecords(['A','B'],JSON.stringify(a)+'\n'+JSON.stringify(a)+'\n{bad');
  assert.equal(result.complete,false);assert.equal(result.traceCount,2);assert.equal(result.recordedTraceCount,1);assert.equal(result.actionTraces[1].status,'not_run');assert.equal(result.reportingErrors.length,3);
  const blocked=collectLiveScenarioRecords(['A','B'],'',{blockedReason:'Canary failed.'});assert.ok(blocked.actionTraces.every(item=>item.status==='blocked'));assert.equal(blocked.complete,false);
  assert.equal(safeScenarioFailure(new Error('Final response failed.'),'response_assertions').category,'response_quality');
  assert.equal(safeScenarioFailure({message:'Provider timeout',source:'provider',code:'provider_timeout'},'workflow').category,'infrastructure');
});

test('live scenario trace writer creates its parent directory and appends a private JSONL record',async t=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'falco-live-trace-writer-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  const traceFile=path.join(directory,'nested','trace.jsonl');
  const previous=process.env.FALCO_QA_TRACE_FILE;
  process.env.FALCO_QA_TRACE_FILE=traceFile;
  try{
    await recordLiveScenario({useCaseId:'UC-TRACE-WRITER',status:'passed',actionTrace:[]});
    const content=await fs.readFile(traceFile,'utf8');
    assert.deepEqual(JSON.parse(content),{useCaseId:'UC-TRACE-WRITER',status:'passed',actionTrace:[]});
    if(process.platform!=='win32')assert.equal((await fs.stat(traceFile)).mode&0o777,0o600);
  }finally{
    if(previous===undefined)delete process.env.FALCO_QA_TRACE_FILE;
    else process.env.FALCO_QA_TRACE_FILE=previous;
  }
});

test('actual 18-scenario live runner records passed, reasoning-failed, response-quality-failed, infrastructure-failed and skipped outcomes with mocked network',async t=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'falco-release-a-trace-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  const traceFile=path.join(directory,'trace.jsonl');
  // Create the trace up front so a child-process setup failure is reported as
  // a missing/incomplete trace with its stdout/stderr, not a misleading ENOENT.
  await fs.writeFile(traceFile,'',{flag:'wx',mode:0o600});
  const env={...process.env,FALCO_QA_LIVE_AUTHORIZED:'1',FALCO_QA_WORKER:'falco-studio-copilot',FALCO_QA_ENDPOINT:'https://release-a-test.invalid/chat',FALCO_QA_ACTION_PROTOCOL:'3',FALCO_QA_MAX_REQUESTS:'60',FALCO_QA_MIN_REQUEST_INTERVAL_MS:'0',FALCO_QA_TRACE_FILE:traceFile,FALCO_QA_USAGE_FILE:path.join(directory,'usage.json')};
  delete env.NODE_TEST_CONTEXT;
  // Node's --import option expects an ESM module specifier. A raw Windows
  // absolute path (C:\...) is parsed as a URL with the unsupported `c:` scheme.
  // Keep the test entry point as a filesystem path, but pass the preload as a
  // canonical file:// URL so the child process behaves identically on Windows
  // and POSIX hosts.
  const mockLivePreloadUrl=new URL('../fixtures/release-a-mock-live.mjs',import.meta.url).href;
  assert.match(mockLivePreloadUrl,/^file:/,'The mocked-network preload must be passed as a file URL.');
  const liveSuitePath=fileURLToPath(new URL('../../falco-qa/falco-studio-copilot-v2/tests/live/use-cases.live.test.mjs',import.meta.url));
  const child=spawnSync(process.execPath,['--import',mockLivePreloadUrl,'--test','--test-reporter=tap',liveSuitePath],{env,encoding:'utf8',timeout:20000,maxBuffer:2**20});
  assert.equal(child.status,1,child.stderr); // intentionally mixed results, never a production run
  const ids=JSON.parse(await fs.readFile(new URL('../../falco-qa/falco-studio-copilot-v2/use-cases.json',import.meta.url),'utf8')).useCases
    .filter(item=>item.status!=='deprecated'&&item.testLevels?.includes('live')).map(item=>item.id);
  const trace=await fs.readFile(traceFile,'utf8');
  const diagnostics=collectLiveScenarioRecords(ids,trace);
  assert.equal(diagnostics.complete,true,`Live runner did not record all scenarios.\nstdout:\n${child.stdout}\nstderr:\n${child.stderr}`);
  assert.equal(diagnostics.recordedTraceCount,18);
  const byId=new Map(diagnostics.actionTraces.map(item=>[item.useCaseId,item]));
  assert.equal(byId.get('UC-STUDIO-WORKERS-DISCOVER').category,'response_quality');
  assert.ok(byId.get('UC-STUDIO-WORKERS-DISCOVER').actionTrace.length>0);
  assert.equal(byId.get('UC-REMOTE-WORKER-LOAD-FLOW').category,'reasoning');
  assert.equal(byId.get('UC-CREATE-FROM-OTHER-TAB').category,'infrastructure');
  assert.equal(byId.get('UC-CREATE-FROM-CREATE').status,'skipped');
  const summary=parseTestSummary(child.stdout);
  assert.equal(summary.total,18,child.stdout);
  assert.deepEqual([summary.passed,summary.failed,summary.skipped],[14,3,1],child.stdout);
  assert.deepEqual([diagnostics.actionTraces.filter(item=>item.status==='passed').length,diagnostics.actionTraces.filter(item=>item.status==='failed').length,diagnostics.actionTraces.filter(item=>item.status==='skipped').length],[14,3,1]);
});

test('runtime upgrade recognizes the exact shipped v1.11.0 action runtime without replacing custom sources',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-release-a-upgrade-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const config=normalizeConfig({name:'falco-release-a-test',business:'Synthetic QA'},root);await generate(config);
  const sources=JSON.parse(await fs.readFile(new URL('../fixtures/v1.11.0-action-runtime.json',import.meta.url),'utf8'));
  for(const [name,source] of Object.entries(sources))await fs.writeFile(path.join(config.output,name),source);
  const project=await readProject(root,config.name);
  const plan=await planRuntimeUpgrade(project);assert.equal(plan.needed,true);assert.deepEqual(plan.changes.map(item=>item.file).sort(),Object.keys(sources).sort());
  await fs.appendFile(path.join(config.output,'src/client-actions.mjs'),'\n// custom user change\n');
  await assert.rejects(planRuntimeUpgrade(project),/Customized or unknown/);
});


test('a failed continuation keeps its immutable action result and retryActionResult resumes the same workflow',async()=>{
  const calls=[],id=randomUUID();
  const client=createFalcoClient({endpoint:'https://test.invalid/chat',actions,actionProtocol:3,fetchImpl:async(_url,init)=>{
    const body=JSON.parse(init.body);calls.push(body);
    if(!body.actionResult)return Response.json({reply:'Opening.',action:first,actionRequestId:id,actionDefinition:actions[0]});
    if(calls.filter(item=>item.actionResult).length===1)return Response.json({error:'provider_timeout',message:'Timed out.',retryable:true,requestId:randomUUID()},{status:504});
    return Response.json({reply:'The action completed and the workflow is done.'});
  }});
  const proposal=await client.send('Open Create');
  const result={requestId:proposal.actionRequestId,action:proposal.action,status:'success',message:'Opened Create.'};
  await assert.rejects(client.completeAction(result),error=>error.code==='provider_timeout'&&error.retryable===true);
  assert.deepEqual(client.pendingAction,{requestId:id,action:first});
  const resumed=await client.retryActionResult();
  assert.match(resumed.reply,/workflow is done/);
  assert.equal(client.pendingAction,null);
  assert.equal(calls.length,3);
  assert.equal(calls[1].workflowId,calls[0].workflowId);
  assert.equal(calls[2].workflowId,calls[0].workflowId);
  assert.deepEqual(calls[1].actionResult,calls[2].actionResult);
  assert.equal(calls[1].workflowStep,calls[2].workflowStep);
});
