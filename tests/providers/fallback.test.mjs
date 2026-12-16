import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../../templates/worker/src/index.mjs';
import { ProviderError, postJson } from '../../templates/worker/src/providers/shared.mjs';
import { fallbackStatus, isFallbackEligible, runWithFallback } from '../../templates/worker/src/providers/orchestrator.mjs';
import { planRuntimeUpgrade } from '../../lib/runtime/runtime-upgrades.mjs';
import { falcoActions } from '../../copilot/actions.manifest.js';

const fallbackEnv = (overrides={}) => ({ PROVIDER:'gemini', MODEL:'gemini-primary', GEMINI_API_KEY:'primary-secret',
  FALCO_FALLBACK_ENABLED:'true', FALCO_FALLBACK_PROVIDER:'openai', FALCO_FALLBACK_MODEL:'gpt-fallback',
  FALCO_FALLBACK_ON_RATE_LIMIT:'false', FALLBACK_API_KEY:'fallback-secret', ...overrides });

test('fallback configuration is optional, validates provider/model and never returns secret values',()=>{
  assert.deepEqual(fallbackStatus({PROVIDER:'gemini'}),{enabled:false,valid:true,onRateLimit:false,credentialConfigured:false});
  const status=fallbackStatus(fallbackEnv());
  assert.equal(status.enabled,true); assert.equal(status.valid,true); assert.equal(status.credentialConfigured,true);
  assert.equal(JSON.stringify(status).includes('fallback-secret'),false);
  assert.equal(fallbackStatus(fallbackEnv({FALCO_FALLBACK_PROVIDER:'mock'})).valid,false);
  assert.equal(fallbackStatus(fallbackEnv({FALCO_FALLBACK_MODEL:'bad model'})).valid,false);
  assert.equal(fallbackStatus(fallbackEnv({FALCO_FALLBACK_ON_RATE_LIMIT:'sometimes'})).valid,false);
});

test('only transient provider failures qualify; rate limits require explicit policy',()=>{
  for(const code of ['provider_timeout','provider_unavailable','provider_upstream_unavailable'])
    assert.equal(isFallbackEligible(new ProviderError(code,503)),true,code);
  assert.equal(isFallbackEligible(new ProviderError('provider_rate_limited',503)),false);
  assert.equal(isFallbackEligible(new ProviderError('provider_rate_limited',503),{onRateLimit:true}),true);
  for(const code of ['provider_auth_failed','provider_model_not_found','provider_invalid_request','provider_blocked','provider_invalid_response','provider_output_truncated','provider_cancelled'])
    assert.equal(isFallbackEligible(new ProviderError(code,503),{onRateLimit:true}),false,code);
  assert.equal(isFallbackEligible(new Error('network failure')),false);
});


test('local Live QA can use a longer inference timeout without changing deployed Worker defaults',async()=>{
  const productionCalls=[];
  await runWithFallback({env:fallbackEnv({FALCO_LOCAL_QA_PRIMARY_TIMEOUT_MS:'30000',FALCO_LOCAL_QA_FALLBACK_TIMEOUT_MS:'15000',FALCO_LOCAL_QA_TOTAL_DEADLINE_MS:'90000'}),
    context:{message:'production default'},run:async context=>{productionCalls.push(context.timeoutMs);return 'ok';}});
  assert.deepEqual(productionCalls,[12000]);

  const localCalls=[];
  const localEnv=fallbackEnv({FALCO_LOCAL_QA:'true',FALCO_LOCAL_QA_PRIMARY_TIMEOUT_MS:'30000',
    FALCO_LOCAL_QA_FALLBACK_TIMEOUT_MS:'15000',FALCO_LOCAL_QA_TOTAL_DEADLINE_MS:'90000',FALCO_LOCAL_QA_FALLBACK_DELAY_MS:'0'});
  const result=await runWithFallback({env:localEnv,context:{message:'local QA'},run:async context=>{
    localCalls.push({provider:context.env.PROVIDER,timeoutMs:context.timeoutMs});
    if(context.env.PROVIDER==='gemini')throw new ProviderError('provider_timeout',504);
    return 'recovered';
  }});
  assert.deepEqual(localCalls,[{provider:'gemini',timeoutMs:30000},{provider:'openai',timeoutMs:15000}]);
  assert.equal(result.value,'recovered');
});

test('local Live QA fallback pacing occurs before the provider timeout begins',async()=>{
  const calls=[];const started=Date.now();
  const env=fallbackEnv({FALCO_LOCAL_QA:'true',FALCO_LOCAL_QA_PRIMARY_TIMEOUT_MS:'30000',
    FALCO_LOCAL_QA_FALLBACK_TIMEOUT_MS:'15000',FALCO_LOCAL_QA_TOTAL_DEADLINE_MS:'90000',FALCO_LOCAL_QA_FALLBACK_DELAY_MS:'25'});
  const result=await runWithFallback({env,context:{message:'fallback pacing'},run:async context=>{
    calls.push({provider:context.env.PROVIDER,timeoutMs:context.timeoutMs});
    if(context.env.PROVIDER==='gemini')throw new ProviderError('provider_timeout',504);
    return 'fallback ok';
  }});
  assert.equal(result.value,'fallback ok');
  assert.equal(calls[1].timeoutMs,15000);
  assert.ok(Date.now()-started>=20);
});

test('primary success never calls fallback',async()=>{
  const calls=[];
  const outcome=await runWithFallback({env:fallbackEnv(),context:{message:'hello'},run:async context=>{calls.push(context);return 'primary result';}});
  assert.equal(outcome.value,'primary result'); assert.equal(calls.length,1);
  assert.equal(calls[0].env.PROVIDER,'gemini');
  assert.equal(outcome.diagnostics.fallbackAttempted,false);
  assert.equal(outcome.diagnostics.finalProvider,'gemini');
});

test('transient primary failure falls back once and preserves the logical action-result context',async()=>{
  const actionResult={requestId:'req-1',status:'success',action:{id:'studio.navigate',params:{view:'create'}}};
  const history=[{role:'user',content:'Open Create'}];
  const calls=[]; let totalUsage=0;
  const outcome=await runWithFallback({env:fallbackEnv(),context:{message:'Continue this workflow',history,actionResult,
    report:usage=>{totalUsage+=usage.input+usage.output;}},run:async context=>{
      calls.push(context);
      if(context.env.PROVIDER==='gemini') { context.report({input:10,output:2}); throw new ProviderError('provider_timeout',504); }
      context.report({input:20,output:4});
      return {reply:'Create is open'};
    }});
  assert.equal(calls.length,2); assert.equal(calls[0].env.PROVIDER,'gemini');
  assert.equal(calls[1].env.PROVIDER,'openai'); assert.equal(calls[1].env.OPENAI_API_KEY,'fallback-secret');
  assert.equal(calls[1].env.FALLBACK_API_KEY,'fallback-secret');
  assert.equal(calls[1].message,'Continue this workflow'); assert.equal(calls[1].history,history);
  assert.equal(calls[1].actionResult,actionResult);
  assert.equal(calls[0].timeoutMs,12000); assert.ok(calls[1].timeoutMs>0 && calls[1].timeoutMs<=8000);
  assert.equal(outcome.value.reply,'Create is open');
  assert.equal(outcome.diagnostics.fallbackAttempted,true); assert.equal(outcome.diagnostics.fallbackUsed,true);
  assert.equal(outcome.diagnostics.fallbackReason,'provider_timeout'); assert.equal(outcome.diagnostics.finalProvider,'openai');
  assert.deepEqual(outcome.diagnostics.attempts.map(x=>x.status),['failure','success']);
  assert.deepEqual(outcome.diagnostics.attempts.map(x=>x.usage),[{input:10,output:2},{input:20,output:4}]);
  assert.equal(totalUsage,36);
});

test('same-provider fallback uses the separate fallback credential and selected secondary model',async()=>{
  const calls=[];
  await runWithFallback({env:fallbackEnv({FALCO_FALLBACK_PROVIDER:'gemini',FALCO_FALLBACK_MODEL:'gemini-secondary'}),
    context:{message:'hello'},run:async context=>{calls.push(context.env);if(calls.length===1)throw new ProviderError('provider_unavailable',502);return 'ok';}});
  assert.equal(calls[1].PROVIDER,'gemini'); assert.equal(calls[1].MODEL,'gemini-secondary');
  assert.equal(calls[1].GEMINI_API_KEY,'fallback-secret');
});

test('rate-limit fallback is opt-in and missing fallback credentials skip the second attempt',async()=>{
  let calls=0;
  const noRateFallback=await runWithFallback({env:fallbackEnv(),context:{message:'x'},run:async()=>{calls++;throw new ProviderError('provider_rate_limited',503);}}).catch(e=>e);
  assert.equal(calls,1); assert.equal(noRateFallback.fallbackDiagnostics.fallbackAttempted,false);
  calls=0;
  const withRateFallback=await runWithFallback({env:fallbackEnv({FALCO_FALLBACK_ON_RATE_LIMIT:'true'}),context:{message:'x'},run:async c=>{calls++;if(calls===1)throw new ProviderError('provider_rate_limited',503);return 'recovered';}});
  assert.equal(calls,2); assert.equal(withRateFallback.value,'recovered');
  calls=0;
  const missing=await runWithFallback({env:fallbackEnv({FALLBACK_API_KEY:''}),context:{message:'x'},run:async()=>{calls++;throw new ProviderError('provider_timeout',504);}}).catch(e=>e);
  assert.equal(calls,1); assert.equal(missing.fallbackDiagnostics.fallbackSkipped,'missing_credential');
});

test('invalid credentials, safety refusals, invalid requests and cancellation never fall back',async()=>{
  for(const code of ['provider_auth_failed','provider_model_not_found','provider_invalid_request','provider_blocked','provider_invalid_response','provider_cancelled']) {
    let calls=0;
    const error=await runWithFallback({env:fallbackEnv(),context:{message:'x'},run:async()=>{calls++;throw new ProviderError(code,503);}}).catch(e=>e);
    assert.equal(calls,1,code); assert.equal(error.fallbackDiagnostics.fallbackAttempted,false,code);
  }
});

test('the combined deadline prevents a second provider attempt after the total budget expires',async()=>{
  let clock=1000,calls=0;
  const error=await runWithFallback({env:fallbackEnv(),now:()=>clock,context:{message:'x'},run:async()=>{calls++;clock+=27001;throw new ProviderError('provider_timeout',504);}}).catch(e=>e);
  assert.equal(calls,1); assert.equal(error.fallbackDiagnostics.fallbackAttempted,false);
});

test('an aborted client request is classified as cancellation and never starts fallback',async()=>{
  const controller=new AbortController();controller.abort();let calls=0;
  const error=await runWithFallback({env:fallbackEnv(),signal:controller.signal,context:{message:'cancel'},run:async()=>{calls++;return 'unexpected';}}).catch(e=>e);
  assert.equal(error.code,'provider_cancelled');assert.equal(calls,0);
  await assert.rejects(postJson('https://provider.example',{method:'GET'},async(_url,options)=>{
    assert.equal(options.signal.aborted,true);throw new DOMException('cancelled','AbortError');
  },{timeoutMs:1000,signal:controller.signal}),e=>e.code==='provider_cancelled');
});

test('fallback is skipped when the host cannot reserve a second provider-call budget slot',async()=>{
  let calls=0;
  const error=await runWithFallback({env:fallbackEnv(),context:{message:'budgeted'},
    beforeFallback:async()=>({allowed:false,reason:'budget_exhausted'}),
    run:async context=>{calls++;if(context.env.PROVIDER==='gemini')throw new ProviderError('provider_timeout',504);return 'should not run';}}).catch(e=>e);
  assert.equal(calls,1);assert.equal(error.fallbackDiagnostics.fallbackSkipped,'provider_budget_exhausted');
});

test('Worker health reports configured fallback safely and degrades when its secret is absent',async()=>{
  const base={BUSINESS_NAME:'Example',PROVIDER:'gemini',MODEL:'gemini-primary',GEMINI_API_KEY:'primary-secret',
    ALLOWED_ORIGIN:'https://workspace.example',CHAT_RATE_LIMITER:{limit:async()=>({success:true})},
    FALCO_FALLBACK_ENABLED:'true',FALCO_FALLBACK_PROVIDER:'openai',FALCO_FALLBACK_MODEL:'gpt-fallback'};
  const missing=await worker.fetch(new Request('https://falco.example/health'),base);
  assert.equal(missing.status,503); assert.equal((await missing.json()).error,'fallback_secret_missing');
  const ready=await worker.fetch(new Request('https://falco.example/health'),{...base,FALLBACK_API_KEY:'private-fallback'});
  assert.equal(ready.status,200); const body=await ready.json();
  assert.equal(body.fallback.enabled,true); assert.equal(body.fallback.provider,'openai');
  assert.equal(JSON.stringify(body).includes('private-fallback'),false);
});

test('Worker executes one bounded fallback request and exposes safe provider diagnostics',async t=>{
  const original=globalThis.fetch; const calls=[];
  t.after(()=>{globalThis.fetch=original;});
  globalThis.fetch=async(url,options)=>{
    calls.push({url:String(url),options});
    if(String(url).includes('generativelanguage.googleapis.com')) return new Response('unavailable',{status:503});
    if(String(url)==='https://api.openai.com/v1/responses') return Response.json({output_text:'Recovered through fallback',usage:{input_tokens:15,output_tokens:5}});
    throw new Error('unexpected provider URL');
  };
  const env={BUSINESS_NAME:'Example',PROVIDER:'gemini',MODEL:'gemini-primary',GEMINI_API_KEY:'primary-secret',
    ALLOWED_ORIGIN:'https://workspace.example',CHAT_RATE_LIMITER:{limit:async()=>({success:true})},
    FALCO_FALLBACK_ENABLED:'true',FALCO_FALLBACK_PROVIDER:'openai',FALCO_FALLBACK_MODEL:'gpt-fallback',FALLBACK_API_KEY:'fallback-secret'};
  const response=await worker.fetch(new Request('https://falco.example/chat',{method:'POST',headers:{Origin:'https://workspace.example','Content-Type':'application/json'},
    body:JSON.stringify({message:'Hello',history:[]})}),env);
  const body=await response.json();
  assert.equal(response.status,200); assert.equal(calls.length,2);
  assert.equal(calls[1].options.headers.Authorization,'Bearer fallback-secret');
  assert.equal(body.reply,'Recovered through fallback');
  assert.equal(body.providerDiagnostics.fallbackUsed,true);
  assert.equal(body.providerDiagnostics.finalProvider,'openai');
  assert.equal(body.providerDiagnostics.attempts[0].upstreamStatus,503);
  assert.equal(body.providerDiagnostics.attempts[1].usage.input,15);
  assert.equal(response.headers.get('X-Falco-Fallback-Used'),'true');
  assert.equal(response.headers.get('X-Falco-Provider'),'openai');
  assert.equal(JSON.stringify(body).includes('fallback-secret'),false);
});

test('Release C runtime files are recognized and can be upgraded to the fallback runtime without overwriting unknown files',async t=>{
  const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
  const root=path.join(repo,'templates/worker');
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'falco-release-c-upgrade-'));
  t.after(()=>fs.rm(tmp,{recursive:true,force:true}));
  const source=path.join(repo,'tests/fixtures/release-c-runtime');
  const files=['src/index.mjs','src/entry.mjs','src/budget-object.mjs','src/operations.mjs','src/knowledge-store.mjs','src/client-actions.mjs',
    'src/action-contract.mjs','src/examples.mjs','src/examples-data.mjs','src/providers/index.mjs','src/providers/mock.mjs','src/providers/openai.mjs',
    'src/providers/gemini.mjs','src/providers/anthropic.mjs','src/providers/shared.mjs'];
  for(const file of files){
    await fs.mkdir(path.dirname(path.join(tmp,file)),{recursive:true});
    const old=path.join(source,file), current=path.join(root,file);
    await fs.copyFile(await fs.stat(old).then(()=>old,()=>current),path.join(tmp,file));
  }
  const plan=await planRuntimeUpgrade({output:tmp});
  assert.equal(plan.needed,true);
  assert.ok(plan.changes.some(change=>change.file==='src/providers/orchestrator.mjs'&&change.oldSource===null));
  assert.ok(plan.changes.some(change=>change.file==='src/index.mjs'));
  assert.ok(await fs.stat(path.join(root,'src/providers/orchestrator.mjs')));
});

test('Release B runtime files are also recognized by the guarded fallback upgrade planner',async t=>{
  const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
  const root=path.join(repo,'templates/worker');
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'falco-release-b-upgrade-'));
  t.after(()=>fs.rm(tmp,{recursive:true,force:true}));
  const source=path.join(repo,'tests/fixtures/release-b-runtime');
  const files=['src/index.mjs','src/entry.mjs','src/budget-object.mjs','src/operations.mjs','src/knowledge-store.mjs','src/client-actions.mjs',
    'src/action-contract.mjs','src/examples.mjs','src/examples-data.mjs','src/providers/index.mjs','src/providers/mock.mjs','src/providers/openai.mjs',
    'src/providers/gemini.mjs','src/providers/anthropic.mjs','src/providers/shared.mjs'];
  for(const file of files){
    await fs.mkdir(path.dirname(path.join(tmp,file)),{recursive:true});
    const old=path.join(source,file), current=path.join(root,file);
    await fs.copyFile(await fs.stat(old).then(()=>old,()=>current),path.join(tmp,file));
  }
  const plan=await planRuntimeUpgrade({output:tmp});
  assert.equal(plan.needed,true);
  assert.ok(plan.changes.some(change=>change.file==='src/providers/orchestrator.mjs'&&change.oldSource===null));
});

test('action-enabled Falcos can fall back across providers and still return a validated action proposal',async t=>{
  const original=globalThis.fetch;const calls=[];t.after(()=>{globalThis.fetch=original;});
  globalThis.fetch=async(url,options)=>{
    calls.push({url:String(url),options});
    if(String(url).includes('generativelanguage.googleapis.com'))return new Response('upstream unavailable',{status:503});
    if(String(url)==='https://api.anthropic.com/v1/messages')return Response.json({
      content:[{type:'tool_use',name:'falco_action_response',input:{reply:'Opening Create.',action:{id:'studio.navigate',params:{view:'create'}}}}],
      stop_reason:'tool_use',usage:{input_tokens:30,output_tokens:12}
    });
    throw new Error('unexpected provider endpoint');
  };
  const actions=[{id:'studio.navigate',description:'Navigate to a Studio view',parameters:{view:{type:'string',enum:['create','manage']}}}];
  const env={BUSINESS_NAME:'Falco Studio',PROVIDER:'gemini',MODEL:'gemini-primary',GEMINI_API_KEY:'primary-secret',
    CLIENT_ACTIONS_JSON:JSON.stringify(actions),ALLOWED_ORIGIN:'https://workspace.example',CHAT_RATE_LIMITER:{limit:async()=>({success:true})},
    FALCO_FALLBACK_ENABLED:'true',FALCO_FALLBACK_PROVIDER:'anthropic',FALCO_FALLBACK_MODEL:'claude-fallback',FALLBACK_API_KEY:'anthropic-fallback-secret'};
  const response=await worker.fetch(new Request('https://falco.example/chat',{method:'POST',headers:{Origin:'https://workspace.example','Content-Type':'application/json'},
    body:JSON.stringify({message:'Open Create',history:[],actionProtocol:3})}),env);
  const body=await response.json();
  assert.equal(response.status,200);assert.equal(calls.length,2);
  assert.equal(calls[1].options.headers['x-api-key'],'anthropic-fallback-secret');
  assert.equal(body.action.id,'studio.navigate');assert.deepEqual(body.action.params,{view:'create'});
  assert.equal(body.providerDiagnostics.fallbackUsed,true);assert.equal(body.providerDiagnostics.finalProvider,'anthropic');
  assert.equal(JSON.stringify(body).includes('anthropic-fallback-secret'),false);
});

test('Worker-side rate limiting never invokes either AI provider or fallback',async t=>{
  const original=globalThis.fetch;let calls=0;t.after(()=>{globalThis.fetch=original;});
  globalThis.fetch=async()=>{calls++;throw new Error('provider must not be called');};
  const env={BUSINESS_NAME:'Example',PROVIDER:'gemini',MODEL:'gemini-primary',GEMINI_API_KEY:'primary-secret',
    ALLOWED_ORIGIN:'https://workspace.example',CHAT_RATE_LIMITER:{limit:async()=>({success:false})},
    FALCO_FALLBACK_ENABLED:'true',FALCO_FALLBACK_PROVIDER:'openai',FALCO_FALLBACK_MODEL:'gpt-fallback',FALLBACK_API_KEY:'fallback-secret'};
  const response=await worker.fetch(new Request('https://falco.example/chat',{method:'POST',headers:{Origin:'https://workspace.example','Content-Type':'application/json'},
    body:JSON.stringify({message:'Hello',history:[]})}),env);
  assert.equal(response.status,429);assert.equal(calls,0);
});

test('fallback reserves a second provider-call slot but records one logical request and both attempts',async t=>{
  const original=globalThis.fetch;const calls=[];let reservations=0,record;
  t.after(()=>{globalThis.fetch=original;});
  globalThis.fetch=async(url,options)=>{
    calls.push(String(url));
    if(String(url).includes('generativelanguage.googleapis.com'))return new Response('upstream unavailable',{status:503});
    return Response.json({output_text:'Recovered',usage:{input_tokens:12,output_tokens:4}});
  };
  const meter={reserve:async()=>({allowed:++reservations<=2,period:'2026-12-03',reason:reservations>2?'budget_exhausted':undefined}),
    record:async data=>{record=data;}};
  const env={BUSINESS_NAME:'Example',PROVIDER:'gemini',MODEL:'gemini-primary',GEMINI_API_KEY:'primary-secret',
    ALLOWED_ORIGIN:'https://workspace.example',CHAT_RATE_LIMITER:{limit:async()=>({success:true})},
    FALCO_BUDGET:JSON.stringify({day:2,month:5,breakerSeconds:60,maintenance:false,turnstile:false,turnstileHostname:''}),
    FALCO_BUDGET_DO:{getByName:()=>meter},FALCO_FALLBACK_ENABLED:'true',FALCO_FALLBACK_PROVIDER:'openai',
    FALCO_FALLBACK_MODEL:'gpt-fallback',FALLBACK_API_KEY:'fallback-secret'};
  const response=await worker.fetch(new Request('https://falco.example/chat',{method:'POST',headers:{Origin:'https://workspace.example','Content-Type':'application/json'},
    body:JSON.stringify({message:'Hello',history:[]})}),env);
  assert.equal(response.status,200);assert.equal(calls.length,2);assert.equal(reservations,2);
  assert.equal(record.logicalRequests,1);assert.equal(record.providerAttempts,2);assert.equal(record.fallbackAttempts,1);
  assert.equal(record.fallbackSuccesses,1);assert.deepEqual(record.usage,{input:12,output:4});
});

test('budget exhaustion blocks the fallback provider before a second upstream request',async t=>{
  const original=globalThis.fetch;const calls=[];let reservations=0,record;
  t.after(()=>{globalThis.fetch=original;});
  globalThis.fetch=async url=>{calls.push(String(url));return new Response('upstream unavailable',{status:503});};
  const meter={reserve:async()=>({allowed:++reservations===1,period:'2026-12-03',reason:reservations>1?'budget_exhausted':undefined}),
    record:async data=>{record=data;}};
  const env={BUSINESS_NAME:'Example',PROVIDER:'gemini',MODEL:'gemini-primary',GEMINI_API_KEY:'primary-secret',
    ALLOWED_ORIGIN:'https://workspace.example',CHAT_RATE_LIMITER:{limit:async()=>({success:true})},
    FALCO_BUDGET:JSON.stringify({day:1,month:1,breakerSeconds:60,maintenance:false,turnstile:false,turnstileHostname:''}),
    FALCO_BUDGET_DO:{getByName:()=>meter},FALCO_FALLBACK_ENABLED:'true',FALCO_FALLBACK_PROVIDER:'openai',
    FALCO_FALLBACK_MODEL:'gpt-fallback',FALLBACK_API_KEY:'fallback-secret'};
  const response=await worker.fetch(new Request('https://falco.example/chat',{method:'POST',headers:{Origin:'https://workspace.example','Content-Type':'application/json'},
    body:JSON.stringify({message:'Hello',history:[]})}),env);
  const body=await response.json();
  assert.equal(response.status,503);assert.equal(calls.length,1);assert.equal(reservations,2);
  assert.equal(body.fallback.skipped,'provider_budget_exhausted');assert.equal(record.logicalRequests,1);
  assert.equal(record.providerAttempts,1);assert.equal(record.fallbackAttempts,0);
});

test('budget authorization must explicitly allow the second request; absent reply fails closed',async()=>{
  let calls=0;
  const failure=await runWithFallback({env:fallbackEnv(),context:{message:'x'},beforeFallback:async()=>undefined,
    run:async()=>{calls++;throw new ProviderError('provider_unavailable',502);}}).catch(e=>e);
  assert.equal(calls,1);assert.equal(failure.fallbackDiagnostics.fallbackSkipped,'provider_budget_unavailable');
});

test('client cancellation during an in-flight attempt aborts the provider and never falls back',async()=>{
  const controller=new AbortController();let calls=0,attemptSignal;
  const promise=runWithFallback({env:fallbackEnv(),context:{message:'x'},signal:controller.signal,
    run:async context=>{calls++;attemptSignal=context.signal;return new Promise(()=>{});}});
  await Promise.resolve();controller.abort();
  const failure=await promise.catch(e=>e);
  assert.equal(failure.code,'provider_cancelled');assert.equal(calls,1);assert.equal(attemptSignal.aborted,true);
  assert.equal(failure.fallbackDiagnostics.fallbackAttempted,false);
});

test('two failing providers return one safe final error with both attempts and no third call',async()=>{
  let calls=0;
  const failure=await runWithFallback({env:fallbackEnv(),context:{message:'x'},run:async()=>{calls++;
    throw new ProviderError('provider_upstream_unavailable',503,{upstreamStatus:503});}}).catch(e=>e);
  assert.equal(calls,2);assert.equal(failure.code,'provider_upstream_unavailable');
  assert.equal(failure.fallbackDiagnostics.finalProvider,null);assert.equal(failure.fallbackDiagnostics.fallbackUsed,false);
  assert.deepEqual(failure.fallbackDiagnostics.attempts.map(a=>a.upstreamStatus),[503,503]);
});

test('fallback disabled preserves one attempt even on a timeout',async()=>{
  let calls=0;
  const failure=await runWithFallback({env:fallbackEnv({FALCO_FALLBACK_ENABLED:'false'}),context:{message:'x'},run:async()=>{calls++;throw new ProviderError('provider_timeout',504);}}).catch(e=>e);
  assert.equal(calls,1);assert.equal(failure.fallbackDiagnostics.fallbackEnabled,false);assert.equal(failure.fallbackDiagnostics.fallbackAttempted,false);
});

test('QA summarizes reported provider attempts without copying credentials, raw errors or prompt content',async()=>{
  const {summarizeProviderDiagnostics}=await import('../../falco-qa/lib/live-client.mjs');
  const raw={finalProvider:'openai',fallbackUsed:true,fallbackAttempted:true,fallbackReason:'provider_timeout',totalDurationMs:500,
    attempts:[{provider:'gemini',status:'failure',errorCode:'provider_timeout',durationMs:400,apiKey:'private'},{provider:'openai',status:'success',fallback:true,durationMs:100,usage:{input:3,output:2},prompt:'private'}]};
  const safe=summarizeProviderDiagnostics(raw);
  assert.equal(safe.providerAttempts,2);assert.equal(safe.fallbackUsed,true);assert.equal(safe.finalProvider,'openai');
  assert.deepEqual(safe.attempts[1].usage,{input:3,output:2});assert.doesNotMatch(JSON.stringify(safe),/private/);
  assert.equal(summarizeProviderDiagnostics(undefined),null);
});


test('ordered fallback chain preserves one continuation context across independent provider credentials',async()=>{
  const chain=[
    {provider:'openai',model:'gpt-fallback-1',secretBinding:'FALCO_FALLBACK_1_API_KEY'},
    {provider:'anthropic',model:'claude-fallback-2',secretBinding:'FALCO_FALLBACK_2_API_KEY'},
    {provider:'gemini',model:'gemini-fallback-3',secretBinding:'FALCO_FALLBACK_3_API_KEY'}
  ];
  const env={PROVIDER:'gemini',MODEL:'gemini-primary',GEMINI_API_KEY:'primary-secret',
    FALCO_FALLBACK_CHAIN_JSON:JSON.stringify(chain),FALCO_FALLBACK_1_API_KEY:'openai-secret',
    FALCO_FALLBACK_2_API_KEY:'anthropic-secret',FALCO_FALLBACK_3_API_KEY:'gemini-secret'};
  const actionResult={requestId:'8c0d4e6c-9c92-4ef2-9a13-6c58d9a45a01',status:'success',
    action:{id:'studio.connections.verify',params:{accountId:'a'.repeat(32)}}};
  const calls=[];
  const outcome=await runWithFallback({env,context:{message:'Continue',history:[{role:'user',content:'Inspect Worker'}],
    actionResult,workflowId:'1c0d4e6c-9c92-4ef2-9a13-6c58d9a45a02',workflowStep:1},
    run:async context=>{
      calls.push(context);
      if(context.env.PROVIDER==='gemini'&&context.env.MODEL==='gemini-primary')throw new ProviderError('provider_timeout',504);
      if(context.env.PROVIDER==='openai')throw new ProviderError('provider_upstream_unavailable',503);
      if(context.env.PROVIDER==='anthropic')return {reply:'Inspection complete'};
      throw new Error('third fallback should not run');
    }});
  assert.equal(calls.length,3);
  assert.deepEqual(calls.map(item=>[item.env.PROVIDER,item.env.MODEL]),[
    ['gemini','gemini-primary'],['openai','gpt-fallback-1'],['anthropic','claude-fallback-2']]);
  assert.equal(calls[1].env.OPENAI_API_KEY,'openai-secret');
  assert.equal(calls[2].env.ANTHROPIC_API_KEY,'anthropic-secret');
  assert.equal(calls[2].actionResult,actionResult);
  assert.equal(outcome.diagnostics.finalProvider,'anthropic');
  assert.equal(outcome.diagnostics.fallbackTier,2);
  assert.deepEqual(outcome.diagnostics.attempts.map(item=>item.tier),[0,1,2]);
  assert.equal(outcome.diagnostics.attempts[2].workflowId,'1c0d4e6c-9c92-4ef2-9a13-6c58d9a45a02');
  assert.equal(JSON.stringify(outcome.diagnostics).includes('anthropic-secret'),false);
});

test('ordered chain may skip a fallback tier whose rate-limit policy is disabled',async()=>{
  const env={PROVIDER:'gemini',MODEL:'gemini-primary',GEMINI_API_KEY:'primary-secret',
    FALCO_FALLBACK_CHAIN_JSON:JSON.stringify([
      {provider:'openai',model:'gpt-one',secretBinding:'FALCO_FALLBACK_1_API_KEY',onRateLimit:false},
      {provider:'anthropic',model:'claude-two',secretBinding:'FALCO_FALLBACK_2_API_KEY',onRateLimit:true}
    ]),FALCO_FALLBACK_1_API_KEY:'key-one',FALCO_FALLBACK_2_API_KEY:'key-two'};
  const calls=[];
  const outcome=await runWithFallback({env,context:{message:'Hello'},run:async context=>{
    calls.push(context.env.PROVIDER);
    if(calls.length===1)throw new ProviderError('provider_rate_limited',503);
    return 'recovered';
  }});
  assert.deepEqual(calls,['gemini','anthropic']);
  assert.equal(outcome.diagnostics.finalProvider,'anthropic');
  assert.equal(outcome.diagnostics.attempts[1].tier,2);
});

test('malformed ordered fallback configuration fails closed without exposing secret bindings',()=>{
  const status=fallbackStatus({FALCO_FALLBACK_CHAIN_JSON:JSON.stringify([
    {provider:'openai',model:'gpt-one',secretBinding:'FALLBACK_API_KEY'}
  ])});
  assert.equal(status.enabled,true);
  assert.equal(status.valid,false);
  assert.equal(status.credentialConfigured,false);
  assert.equal(JSON.stringify(status).includes('FALLBACK_API_KEY'),false);
});

test('Worker repairs one invalid model action proposal before returning an executable proposal',async t=>{
  const original=globalThis.fetch;const calls=[];t.after(()=>{globalThis.fetch=original;});
  globalThis.fetch=async(url,options)=>{
    if(!String(url).includes('generativelanguage.googleapis.com'))throw new Error('unexpected endpoint');
    const request=JSON.parse(options.body);
    calls.push(request);
    const repair=request.systemInstruction.parts[0].text.includes('BOUNDED ACTION-PROPOSAL REPAIR');
    const response=repair
      ? {reply:'Opening Create.',action:{id:'studio.navigate',params:{view:'create'}}}
      : {reply:'I will open Create.',action:{id:'studio.not_registered',params:{view:'create'}}};
    return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(response)}]},finishReason:'STOP'}],usageMetadata:{promptTokenCount:20,candidatesTokenCount:10}});
  };
  const actions=falcoActions;
  const env={BUSINESS_NAME:'Falco Studio',PROVIDER:'gemini',MODEL:'gemini-primary',GEMINI_API_KEY:'primary-secret',
    CLIENT_ACTIONS_JSON:JSON.stringify(actions),ALLOWED_ORIGIN:'https://workspace.example',
    CHAT_RATE_LIMITER:{limit:async()=>({success:true})}};
  const response=await worker.fetch(new Request('https://falco.example/chat',{method:'POST',headers:{Origin:'https://workspace.example','Content-Type':'application/json'},
    body:JSON.stringify({message:'Open Create',history:[],actionProtocol:3,workflowId:'1c0d4e6c-9c92-4ef2-9a13-6c58d9a45a02',workflowStep:1})}),env);
  const body=await response.json();
  assert.equal(response.status,200);
  assert.equal(calls.length,2);
  assert.match(calls[0].systemInstruction.parts[0].text,/Scope discipline/);
  assert.equal(body.action.id,'studio.navigate');
  assert.equal(body.action.params.view,'create');
  assert.equal(body.providerDiagnostics.attempts[0].repairAttempted,true);
  assert.deepEqual(body.providerDiagnostics.attempts[0].repairValidation.issues,['action_id_unknown']);
  assert.equal(body.providerDiagnostics.workflowId,'1c0d4e6c-9c92-4ef2-9a13-6c58d9a45a02');
});


test('an explicitly disabled ordered chain retains metadata but does not attempt fallback',async()=>{
  const chain=[{provider:'openai',model:'gpt-one',secretBinding:'FALCO_FALLBACK_1_API_KEY'}];
  const env={PROVIDER:'gemini',MODEL:'gemini-primary',GEMINI_API_KEY:'primary-secret',
    FALCO_FALLBACK_ENABLED:'false',FALCO_FALLBACK_CHAIN_JSON:JSON.stringify(chain),
    FALCO_FALLBACK_1_API_KEY:'fallback-secret'};
  assert.equal(fallbackStatus(env).enabled,false);
  let calls=0;
  await assert.rejects(runWithFallback({env,context:{message:'Hello'},run:async context=>{
    calls++;if(context.env.PROVIDER==='gemini')throw new ProviderError('provider_timeout',504);return 'unexpected';
  }}),error=>error.code==='provider_timeout');
  assert.equal(calls,1);
});

