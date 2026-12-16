import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { confirmBoundActionDetailed, runSequentialActionWorkflow } from '../../frontend-kit-template/core/falco-workflow.js';
import { createActionController } from '../../frontend-kit-template/actions/action-controller.js';
import { normalizeActions } from '../../frontend-kit-template/actions/action-contract.js';
import { createStudioCopilotHandlers } from '../../ui/copilot-actions.js';
import { recordCopilotLifecycleEvent } from '../../lib/studio/copilot-telemetry.mjs';

const ACCOUNT='a'.repeat(32);
const REQUEST=randomUUID();
const JOB='00000000-0000-4000-8000-000000000111';
const action={id:'studio.project.run_current',params:{workerName:'falco-lifecycle-test',mode:'deploy'}};
const project={name:'falco-lifecycle-test',folder:'falco-lifecycle-test',revision:'c'.repeat(64),accountId:ACCOUNT,
  authProfile:'falco-test',provider:'gemini',model:'gemini-2.5-flash',fallbackEnabled:false};

const manifest=normalizeActions([{id:'demo.confirm',description:'Confirm this controlled synthetic operation.',parameters:{name:{type:'string',maxLength:40}},
  requiresConfirmation:true,resultFields:['name']}]);
const demoAction={id:'demo.confirm',params:{name:'synthetic'}};

function localDeployHandler(api, overrides={}) {
  const events=[];
  let cleared=0;
  const handlers=createStudioCopilotHandlers({
    api,
    getLocalProjects:()=>[{name:project.name,folder:project.folder,revision:project.revision,accountId:ACCOUNT,authProfile:project.authProfile,provider:project.provider,model:project.model}],
    getCreateProvider:()=> 'gemini',getCreateApiKey:()=> 'test-only-provider-key',clearCreateApiKey:()=>{cleared++;},
    getCreateConfig:()=>{throw new Error('Create form must not be used for an existing local project.');},
    refreshProjects:async()=>{},
    ...overrides
  });
  return {handler:handlers['studio.project.run_current'],events,cleared:()=>cleared};
}

test('confirmation lifecycle: normal approval preserves the exact request and stable context',async()=>{
  const result=await confirmBoundActionDetailed({action:demoAction,requestId:REQUEST,getContext:()=>({account:'A',project:'P'}),confirm:async()=>({approved:true,reason:'user_confirmed'})});
  assert.deepEqual(result,{approved:true,reason:'approved'});
});

test('confirmation lifecycle: explicit user cancellation is distinct from context invalidation',async()=>{
  const result=await confirmBoundActionDetailed({action:demoAction,requestId:REQUEST,getContext:()=>({account:'A'}),confirm:async()=>({approved:false,reason:'user_declined'})});
  assert.deepEqual(result,{approved:false,reason:'user_declined'});
});

test('confirmation lifecycle: a changed project context invalidates approval',async()=>{
  let context={folder:'project-a',revision:'1'};
  const result=await confirmBoundActionDetailed({action:demoAction,requestId:REQUEST,getContext:()=>context,confirm:async()=>{context={folder:'project-b',revision:'2'};return true;}});
  assert.deepEqual(result,{approved:false,reason:'context_changed'});
});

test('confirmation lifecycle: a changed Cloudflare account invalidates approval',async()=>{
  let account=ACCOUNT;
  const result=await confirmBoundActionDetailed({action:demoAction,requestId:REQUEST,getContext:()=>({account}),confirm:async()=>{account='b'.repeat(32);return true;}});
  assert.deepEqual(result,{approved:false,reason:'context_changed'});
});

test('confirmation lifecycle: an expired confirmation cannot execute',async()=>{
  let now=1000;
  const result=await confirmBoundActionDetailed({action:demoAction,requestId:REQUEST,getContext:()=>({project:'same'}),maxAgeMs:100,
    now:()=>now,confirm:async()=>{now=1200;return true;}});
  assert.deepEqual(result,{approved:false,reason:'confirmation_expired'});
});

test('confirmation lifecycle: unavailable context fails closed before showing confirmation',async()=>{
  const result=await confirmBoundActionDetailed({action:demoAction,requestId:REQUEST,getContext:()=>{throw new Error('private context');},confirm:async()=>true});
  assert.deepEqual(result,{approved:false,reason:'context_unavailable_before'});
});

test('confirmation lifecycle: duplicate confirmation dispatches share one handler execution',async()=>{
  let executions=0;
  const controller=createActionController(manifest,{'demo.confirm':async()=>{executions++;await new Promise(resolve=>setTimeout(resolve,10));return {ok:true,data:{name:'synthetic'}};}});
  const first=controller.dispatch(demoAction,{requestId:REQUEST,confirmed:true});
  const second=controller.dispatch(demoAction,{requestId:REQUEST,confirmed:true});
  const [a,b]=await Promise.all([first,second]);
  assert.equal(executions,1);
  assert.deepEqual(a,b);
});

test('confirmation lifecycle: a reused request ID cannot be rebound to a different action',async()=>{
  let executions=0;
  const controller=createActionController(manifest,{'demo.confirm':async()=>{executions++;return {ok:true,data:{name:'synthetic'}};}});
  await controller.dispatch(demoAction,{requestId:REQUEST,confirmed:true});
  const mismatch=await controller.dispatch({id:'demo.confirm',params:{name:'different'}},{requestId:REQUEST,confirmed:true});
  assert.equal(mismatch.reason,'request_id_reused');
  assert.equal(executions,1);
});

test('confirmation lifecycle: duplicate action proposals stop after the first successful execution',async()=>{
  let executions=0,abandoned=0;
  const result=await runSequentialActionWorkflow({action:demoAction,requestId:REQUEST,
    execute:async(current,id)=>{executions++;return {result:{requestId:id,action:current,status:'success'}};},
    complete:async()=>({action:demoAction,actionRequestId:randomUUID()}),abandon:async()=>{abandoned++;}});
  assert.equal(result.status,'repeated_action');
  assert.equal(executions,1);
  assert.equal(abandoned,1);
});

test('confirmation lifecycle: mismatched actionRequestId is rejected before workflow continuation',async()=>{
  let continued=0;
  const result=await runSequentialActionWorkflow({action:demoAction,requestId:REQUEST,
    execute:async(current)=>({result:{requestId:randomUUID(),action:current,status:'success'}}),
    complete:async()=>{continued++;return {reply:'should not run'};}});
  assert.equal(result.status,'invalid_result');
  assert.equal(continued,0);
});

test('confirmation lifecycle: declined or expired action results terminate locally without model continuation',async()=>{
  const message='Confirmation was declined; no operation was executed.';
  let completions=0;
  const abandoned=[];
  const result=await runSequentialActionWorkflow({
    action:demoAction,
    requestId:REQUEST,
    execute:async(current,id)=>({result:{requestId:id,action:current,status:'cancelled',message}}),
    complete:async()=>{completions++;throw new Error('Cancelled actions must not request model continuation.');},
    abandon:async(value)=>{abandoned.push(value);}
  });
  assert.equal(result.status,'stopped');
  assert.equal(result.reply,message);
  assert.equal(completions,0);
  assert.equal(abandoned.length,1);
  assert.equal(abandoned[0].status,'cancelled');
  assert.equal(abandoned[0].requestId,REQUEST);
});

test('confirmation lifecycle: successful confirmation continues to the next validated action',async()=>{
  const next={id:'studio.project.run_current',params:{workerName:'falco-second-test',mode:'generate'}};
  let executions=0,completions=0;
  const result=await runSequentialActionWorkflow({action:demoAction,requestId:REQUEST,
    execute:async(current,id)=>{executions++;return {result:{requestId:id,action:current,status:'success'}};},
    complete:async()=>{completions++;return completions===1?{action:next,actionRequestId:randomUUID()}:{reply:'complete'};}});
  assert.equal(result.status,'complete');
  assert.equal(executions,2);
  assert.equal(completions,2);
});

test('existing local project deploy uses its saved account and revision, not the Create form',async()=>{
  const calls=[],events=[];
  const env=localDeployHandler(async(url,options={})=>{
    calls.push({url,options});
    if(url==='/api/projects/falco-lifecycle-test')return {project};
    if(url==='/api/jobs')return {job:{id:JOB,status:'queued',copilotActionRequestId:REQUEST}};
    if(url===`/api/jobs/${JOB}?name=${project.name}`)return {job:{id:JOB,status:'deployed',name:project.name,url:'https://falco-lifecycle-test.gtl-ai.workers.dev',accountId:ACCOUNT,readiness:'ready',copilotActionRequestId:REQUEST}};
    throw new Error('Unexpected API call '+url);
  });
  const result=await env.handler({workerName:project.name,mode:'deploy'},{requestId:REQUEST,onLifecycleEvent:event=>events.push(event)});
  assert.equal(result.ok,true);
  assert.equal(result.data.accountId,ACCOUNT);
  assert.equal(env.cleared(),1);
  const post=calls.find(call=>call.url==='/api/jobs');
  assert.equal(post.options.data.mode,'deploy');
  assert.equal(post.options.data.folder,project.folder);
  assert.equal(post.options.data.revision,project.revision);
  assert.equal(post.options.data.apiKey,'test-only-provider-key');
  assert.equal(post.options.headers['X-Falco-Copilot-Action-Request-Id'],REQUEST);
  assert.ok(events.some(event=>event.stage==='backend_request_started'));
  assert.ok(events.some(event=>event.stage==='backend_response_received'));
  assert.ok(events.some(event=>event.stage==='final_state'&&event.status==='success'));
  assert.doesNotMatch(JSON.stringify(events),/test-only-provider-key/);
});

test('backend HTTP 4xx is a known rejection and is never retried',async()=>{
  let posts=0;
  const env=localDeployHandler(async(url)=>{
    if(url==='/api/projects/falco-lifecycle-test')return {project};
    if(url==='/api/jobs'){posts++;const error=new Error('Project revision conflict.');error.httpStatus=409;throw error;}
    throw new Error('Unexpected API call '+url);
  });
  const result=await env.handler({workerName:project.name,mode:'deploy'},{requestId:REQUEST});
  assert.equal(result.ok,false);
  assert.equal(result.code,'backend_rejected');
  assert.equal(posts,1);
});

test('backend HTTP 5xx is classified as unknown and is never retried',async()=>{
  let posts=0;
  const env=localDeployHandler(async(url)=>{
    if(url==='/api/projects/falco-lifecycle-test')return {project};
    if(url==='/api/jobs'){posts++;const error=new Error('Internal server error.');error.httpStatus=503;throw error;}
    throw new Error('Unexpected API call '+url);
  });
  const result=await env.handler({workerName:project.name,mode:'deploy'},{requestId:REQUEST});
  assert.equal(result.ok,undefined);
  assert.equal(result.code,'backend_outcome_unknown');
  assert.equal(posts,1);
});

test('backend timeout before acceptance is unknown and does not trigger a second POST',async()=>{
  let posts=0;
  const env=localDeployHandler(async(url)=>{
    if(url==='/api/projects/falco-lifecycle-test')return {project};
    if(url==='/api/jobs'){posts++;throw new TypeError('fetch failed');}
    throw new Error('Unexpected API call '+url);
  });
  const result=await env.handler({workerName:project.name,mode:'deploy'},{requestId:REQUEST});
  assert.equal(result.code,'backend_outcome_unknown');
  assert.equal(posts,1);
});

test('successful backend acceptance followed by a lost response remains unknown without replay',async()=>{
  let posts=0,serverSideJobs=0;
  const env=localDeployHandler(async(url)=>{
    if(url==='/api/projects/falco-lifecycle-test')return {project};
    if(url==='/api/jobs'){posts++;serverSideJobs++;throw new TypeError('connection reset after server accepted job');}
    throw new Error('Unexpected API call '+url);
  });
  const result=await env.handler({workerName:project.name,mode:'deploy'},{requestId:REQUEST});
  assert.equal(result.code,'backend_outcome_unknown');
  assert.equal(serverSideJobs,1);
  assert.equal(posts,1);
});

test('accepted backend job with an unavailable status remains unknown and is not resubmitted',async()=>{
  let posts=0,gets=0;
  const env=localDeployHandler(async(url)=>{
    if(url==='/api/projects/falco-lifecycle-test')return {project};
    if(url==='/api/jobs'){posts++;return {job:{id:JOB,status:'queued',copilotActionRequestId:REQUEST}};}
    if(url===`/api/jobs/${JOB}?name=${project.name}`){gets++;const error=new Error('Status unavailable.');error.httpStatus=503;throw error;}
    throw new Error('Unexpected API call '+url);
  });
  const result=await env.handler({workerName:project.name,mode:'deploy'},{requestId:REQUEST});
  assert.equal(result.code,'job_unconfirmed');
  assert.equal(posts,1);
  assert.equal(gets,1);
});

test('action-controller telemetry records one terminal outcome even if a timed-out handler finishes late',async()=>{
  const events=[];
  const controller=createActionController(manifest,{'demo.confirm':async()=>{await new Promise(resolve=>setTimeout(resolve,25));return {ok:true,data:{name:'synthetic'}};}},
    {onLifecycleEvent:event=>events.push(event)});
  const result=await controller.dispatch(demoAction,{requestId:randomUUID(),confirmed:true,timeoutMs:5});
  assert.equal(result.result.status,'unknown');
  await new Promise(resolve=>setTimeout(resolve,35));
  const terminal=events.filter(event=>event.stage==='handler_result');
  assert.equal(terminal.length,1);
  assert.equal(terminal[0].status,'unknown');
  assert.ok(events.some(event=>event.stage==='handler_invoked'));
});


test('structured lifecycle telemetry persists only allowlisted, secret-free fields',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'falco-copilot-telemetry-'));
  try{
    const base={stage:'backend_request_started',at:new Date().toISOString(),actionId:'studio.project.run_current',requestId:REQUEST,
      workerName:project.name,mode:'deploy',method:'POST',endpoint:'/api/jobs',folder:project.folder,revision:project.revision,
      accountIdMasked:'aaaaaa…aaaa',apiKey:'never-persist-this',providerCredential:'never-persist-this-either'};
    await Promise.all([
      recordCopilotLifecycleEvent(root,base),
      recordCopilotLifecycleEvent(root,{...base,stage:'confirmation_displayed'}),
      recordCopilotLifecycleEvent(root,{...base,stage:'provider_attempts',workflowId:REQUEST,provider:'gemini',
        model:'gemini-3.5-flash-lite',attemptCount:2,fallbackUsed:true,continuationStatus:'failed',apiKey:'never-persist-this'}),
      recordCopilotLifecycleEvent(root,{...base,stage:'provider_attempt',workflowId:REQUEST,provider:'gemini',
        model:'gemini-3.5-flash-lite',attemptNumber:1,attemptId:'a1000000-0000-4000-8000-000000000001',
        workerRequestId:'a2000000-0000-4000-8000-000000000001',tier:0,fallback:false,status:'failed',
        errorCode:'provider_timeout',retryable:true,durationMs:27000,upstreamStatus:504,continuationStatus:'failed',apiKey:'never-persist-this'}),
      recordCopilotLifecycleEvent(root,{...base,stage:'proposal_repaired',workflowId:REQUEST,
        proposedActionId:'studio.worker.inspect',repairedActionId:'studio.worker.inspect',
        validation:['required_parameters_missing'],repairAttempted:true,repairSucceeded:true}),
      recordCopilotLifecycleEvent(root,{...base,stage:'continuation_failed',workflowId:REQUEST,
        errorCode:'copilot_timeout',retryable:true,attemptNumber:2,timeoutMs:28000,durationMs:58000,outcome:'unknown'}),
      recordCopilotLifecycleEvent(root,{...base,stage:'chat_request_failed',actionId:'studio.copilot.chat',
        requestId:'d1000000-0000-4000-8000-000000000001',status:'failed',errorCode:'copilot_timeout',retryable:true,
        attemptNumber:1,timeoutMs:28000,durationMs:28000,outcome:'unknown'})
    ]);
    const file=path.join(root,'.falco-operations','copilot-lifecycle.json');
    const entries=JSON.parse(await readFile(file,'utf8'));
    assert.equal(entries.length,7);
    assert.ok(entries.some(entry=>entry.requestId===REQUEST&&entry.actionId==='studio.project.run_current'));
    assert.ok(entries.some(entry=>entry.requestId==='d1000000-0000-4000-8000-000000000001'&&entry.actionId==='studio.copilot.chat'));
    assert.ok(entries.every(entry=>entry.accountIdMasked==='aaaaaa…aaaa'));
    assert.doesNotMatch(JSON.stringify(entries),/never-persist-this|providerCredential|apiKey/);
    assert.ok(entries.some(entry=>entry.stage==='provider_attempts'&&entry.workflowId===REQUEST&&entry.provider==='gemini'&&
      entry.attemptCount===2&&entry.fallbackUsed===true&&entry.continuationStatus==='failed'));
    assert.ok(entries.some(entry=>entry.stage==='provider_attempt'&&entry.attemptNumber===1&&entry.tier===0&&
      entry.errorCode==='provider_timeout'&&entry.retryable===true&&entry.durationMs===27000&&entry.upstreamStatus===504));
    assert.ok(entries.some(entry=>entry.stage==='proposal_repaired'&&entry.proposedActionId==='studio.worker.inspect'&&
      entry.repairedActionId==='studio.worker.inspect'&&entry.validation[0]==='required_parameters_missing'&&entry.repairSucceeded===true));
    assert.ok(entries.some(entry=>entry.stage==='continuation_failed'&&entry.errorCode==='copilot_timeout'&&entry.retryable===true&&entry.outcome==='unknown'));
    assert.ok(entries.some(entry=>entry.stage==='chat_request_failed'&&entry.actionId==='studio.copilot.chat'&&entry.errorCode==='copilot_timeout'));
    assert.ok(entries.every(entry=>['backend_request_started','confirmation_displayed','provider_attempts','provider_attempt','proposal_repaired','continuation_failed','chat_request_failed'].includes(entry.stage)));
  }finally{await rm(root,{recursive:true,force:true});}
});

test('structured lifecycle telemetry rejects unknown stages and malformed request IDs',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'falco-copilot-telemetry-invalid-'));
  try{
    await assert.rejects(()=>recordCopilotLifecycleEvent(root,{stage:'execute-anything',requestId:'not-a-uuid',actionId:'studio.project.run_current'}),error=>error.statusCode===400);
  }finally{await rm(root,{recursive:true,force:true});}
});
