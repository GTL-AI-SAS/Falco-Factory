import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveFallbackQualification,fallbackProbeRequestCount,assertFallbackProbeResult,assertRateLimitFallbackResult} from '../../falco-qa/lib/fallback-adapter.mjs';
import {createLiveRequestScheduler} from '../../falco-qa/lib/live-scheduler.mjs';

test('fallback adapter resolves legacy single fallback without exposing credentials',()=>{
  const plan=resolveFallbackQualification({fallbackEnabled:true,fallbackProvider:'openai',fallbackModel:'gpt-4.1-mini',fallbackOnRateLimit:false},{FALLBACK_API_KEY:'fallback-secret'});
  assert.equal(plan.enabled,true);assert.equal(plan.valid,true);assert.deepEqual(plan.missing,[]);
  assert.equal(plan.entries[0].secretBinding,'FALLBACK_API_KEY');assert.equal(plan.credentials.FALLBACK_API_KEY,'fallback-secret');
  assert.equal(fallbackProbeRequestCount(plan),1, 'synthetic primary failure is local; only the successful fallback request consumes provider quota');
});

test('fallback adapter resolves ordered chain and counts opt-in rate-limit probe',()=>{
  const chain=[
    {provider:'openai',model:'gpt-4.1-mini',secretBinding:'FALCO_FALLBACK_1_API_KEY'},
    {provider:'anthropic',model:'claude-3-5-haiku',secretBinding:'FALCO_FALLBACK_2_API_KEY',onRateLimit:true},
  ];
  const plan=resolveFallbackQualification({fallbackEnabled:true,fallbackChain:chain},{FALCO_FALLBACK_1_API_KEY:'one',FALCO_FALLBACK_2_API_KEY:'two'});
  assert.equal(plan.valid,true);assert.deepEqual(plan.missing,[]);assert.equal(fallbackProbeRequestCount(plan),3, 'two successful fallback tier probes plus one rate-limit fallback request consume provider quota');
});

test('fallback adapter blocks missing local secrets and malformed config',()=>{
  const missing=resolveFallbackQualification({fallbackEnabled:true,fallbackProvider:'gemini',fallbackModel:'gemini-2.5-flash'},{});
  assert.deepEqual(missing.missing,['FALLBACK_API_KEY']);
  const invalid=resolveFallbackQualification({fallbackEnabled:true,fallbackProvider:'unknown',fallbackModel:'x'},{});
  assert.equal(invalid.valid,false);assert.equal(invalid.reason,'invalid_fallback_configuration');
});

test('fallback success diagnostics verify exact attempt order and final tier',()=>{
  const attempts=[
    {provider:'gemini',model:'gemini-2.5-flash-lite',fallback:false,status:'failure'},
    {provider:'openai',model:'gpt-4.1-mini',fallback:true,status:'failure'},
    {provider:'anthropic',model:'claude-3-5-haiku',fallback:true,status:'success'},
  ];
  const result={httpStatus:200,body:{providerDiagnostics:{fallbackEnabled:true,fallbackAttempted:true,fallbackUsed:true,finalProvider:'anthropic',fallbackTier:2,totalDurationMs:500,attempts}}};
  const checked=assertFallbackProbeResult(result,{primaryProvider:'gemini',primaryModel:'gemini-2.5-flash-lite',
    preceding:[{provider:'openai',model:'gpt-4.1-mini'}],target:{provider:'anthropic',model:'claude-3-5-haiku'}});
  assert.equal(checked.pass,true);assert.equal(checked.attemptCount,3);
});

test('fallback rate-limit diagnostics require a primary 429 and an opted-in fallback success',()=>{
  const result={httpStatus:200,body:{providerDiagnostics:{fallbackAttempted:true,fallbackUsed:true,finalProvider:'openai',attempts:[
    {provider:'gemini',model:'gemini-2.5-flash-lite',errorCode:'provider_rate_limited',status:'failure'},
    {provider:'openai',model:'gpt-4.1-mini',fallback:true,status:'success'},
  ]}}};
  assert.equal(assertRateLimitFallbackResult(result,{primaryProvider:'gemini',primaryModel:'gemini-2.5-flash-lite',target:{provider:'openai',model:'gpt-4.1-mini'}}).pass,true);
});

test('local qualification arm forces primary outage and verifies a real fallback adapter response without external calls',async()=>{
  const fs=await import('node:fs/promises');const path=await import('node:path');
  const {runtimeFiles}=await import('../../lib/runtime/runtime-manifest.mjs');
  const {createLocalArm}=await import('../../falco-qa/lib/experiment.mjs');
  const {emptyExamples}=await import('../../lib/runtime/examples.mjs');
  const root=process.cwd();const runtimeSources=Object.fromEntries(await Promise.all(runtimeFiles.map(async file=>[file,await fs.readFile(path.join(root,'templates/worker',file),'utf8')])));
  const data={name:'falco-qualification-fixture',business:'Qualification fixture',provider:'gemini',model:'gemini-2.5-flash',knowledgeMode:'embedded',
    actions:[],instructions:'Answer briefly.',faq:'',library:emptyExamples(),runtimeSources};
  const arm=await createLocalArm(root,data,1,2000,'primary-key',{exactLibrary:true,fallbackConfig:{enabled:true,provider:'openai',model:'gpt-4.1-mini',onRateLimit:false,credentials:{FALLBACK_API_KEY:'fallback-key'}}});
  const original=globalThis.fetch;let fallbackCalls=0;
  try{
    globalThis.fetch=async(url,options)=>{fallbackCalls++;assert.match(String(url),/api\.openai\.com/);assert.match(options.headers.Authorization,/fallback-key/);return Response.json({output_text:'fallback healthy',status:'completed',usage:{input_tokens:5,output_tokens:2}});};
    const result=await arm.chat({message:'Say hello briefly. Do not propose actions.',history:[],actionProtocol:3},undefined,{forceProviderFailures:[{provider:'gemini',model:'gemini-2.5-flash',status:503}]});
    assert.equal(result.httpStatus,200);assert.equal(result.body.providerDiagnostics.fallbackUsed,true);assert.equal(result.body.providerDiagnostics.finalProvider,'openai');
    assert.equal(result.body.providerDiagnostics.attempts.length,2);assert.equal(result.body.providerDiagnostics.attempts[0].status,'failure');assert.equal(result.body.providerDiagnostics.attempts[1].status,'success');assert.equal(fallbackCalls,1);
  }finally{globalThis.fetch=original;await arm.close();}
});


test('local qualification arm routes primary and fallback provider HTTP attempts through one serialized scheduler without timeout-consuming pacing',async()=>{
  const fs=await import('node:fs/promises');const path=await import('node:path');
  const {runtimeFiles}=await import('../../lib/runtime/runtime-manifest.mjs');
  const {createLocalArm}=await import('../../falco-qa/lib/experiment.mjs');
  const {emptyExamples}=await import('../../lib/runtime/examples.mjs');
  const root=process.cwd();const runtimeSources=Object.fromEntries(await Promise.all(runtimeFiles.map(async file=>[file,await fs.readFile(path.join(root,'templates/worker',file),'utf8')])));
  const data={name:'falco-qualification-scheduled',business:'Scheduled qualification fixture',provider:'gemini',model:'gemini-2.5-flash',knowledgeMode:'embedded',
    actions:[],instructions:'Answer briefly.',faq:'',library:emptyExamples(),runtimeSources};
  let now=0;const attempts=[],diagnostics=[];
  const scheduler=createLiveRequestScheduler({maxRequests:4,now:()=>now,
    onAttemptStarted:event=>attempts.push({provider:event.provider,at:now})});
  const arm=await createLocalArm(root,data,1,2000,'primary-key',{exactLibrary:true,
    fallbackConfig:{enabled:true,provider:'openai',model:'gpt-4.1-mini',onRateLimit:false,credentials:{FALLBACK_API_KEY:'fallback-key'}},
    providerRequestScheduler:{request:(...args)=>scheduler.request(...args)},fallbackDelayMs:0,onDiagnostic:event=>diagnostics.push(event)});
  const original=globalThis.fetch;
  try{
    globalThis.fetch=async(url,options)=>{
      if(String(url).includes('api.openai.com')){
        assert.match(options.headers.Authorization,/fallback-key/);
        return Response.json({output_text:'fallback healthy',status:'completed',usage:{input_tokens:5,output_tokens:2}});
      }
      assert.match(String(url),/generativelanguage.googleapis.com/);
      assert.equal(options.headers['x-goog-api-key'],'primary-key');
      return Response.json({candidates:[{content:{parts:[{text:'primary healthy'}]}}]});
    };
    const result=await arm.chat({message:'Say hello briefly. Do not propose actions.',history:[],actionProtocol:3},undefined,
      {forceProviderFailures:[{provider:'gemini',model:'gemini-2.5-flash',status:503}]});
    assert.equal(result.httpStatus,200);
    assert.equal(result.body.providerDiagnostics.fallbackUsed,true);
    assert.deepEqual(attempts.map(item=>item.provider),['openai']);
    assert.deepEqual(attempts.map(item=>item.at),[0]);
    assert.equal(scheduler.calls,1,'the synthetic primary failure must not consume a real provider request slot');
    const primary=await arm.chat({message:'Say hello briefly. Do not propose actions.',history:[],actionProtocol:3});
    assert.equal(primary.httpStatus,200);
    assert.deepEqual(attempts.map(item=>item.provider),['openai','gemini']);
    assert.deepEqual(attempts.map(item=>item.at),[0,0]);
    assert.equal(scheduler.calls,2);
    assert.ok(diagnostics.some(event=>event.type==='provider_response_received'&&event.provider==='openai'));
    assert.ok(diagnostics.some(event=>event.type==='provider_response_received'&&event.provider==='gemini'));
    assert.ok(diagnostics.some(event=>event.type==='provider_chat_telemetry'&&event.source==='worker-runtime'));
    assert.equal(JSON.stringify(diagnostics).includes('primary-key'),false);
    assert.equal(JSON.stringify(diagnostics).includes('Say hello briefly'),false);
  }finally{globalThis.fetch=original;await arm.close();}
});


test('cancellation during fallback delay prevents the fallback HTTP request from starting or consuming the cap',async()=>{
  const fs=await import('node:fs/promises');const path=await import('node:path');
  const {runtimeFiles}=await import('../../lib/runtime/runtime-manifest.mjs');
  const {createLocalArm}=await import('../../falco-qa/lib/experiment.mjs');
  const {emptyExamples}=await import('../../lib/runtime/examples.mjs');
  const root=process.cwd();const runtimeSources=Object.fromEntries(await Promise.all(runtimeFiles.map(async file=>[file,await fs.readFile(path.join(root,'templates/worker',file),'utf8')])));
  const data={name:'falco-qualification-cancel-fallback',business:'Cancellation fixture',provider:'gemini',model:'gemini-2.5-flash',knowledgeMode:'embedded',
    actions:[],instructions:'Answer briefly.',faq:'',library:emptyExamples(),runtimeSources};
  const controller=new AbortController(),events=[];let providerFetches=0;
  const scheduler=createLiveRequestScheduler({maxRequests:4,onAttemptStarted:event=>events.push({type:'provider_attempt_started',provider:event.provider})});
  const arm=await createLocalArm(root,data,1,2000,'primary-key',{
    exactLibrary:true,
    fallbackConfig:{enabled:true,provider:'openai',model:'gpt-4.1-mini',onRateLimit:false,credentials:{FALLBACK_API_KEY:'fallback-key'}},
    providerRequestScheduler:{request:(...args)=>scheduler.request(...args)},
    fallbackDelayMs:1000,
    onDiagnostic:event=>events.push(event)
  });
  const original=globalThis.fetch;
  try{
    globalThis.fetch=async()=>{providerFetches++;return Response.json({output_text:'should not be called',status:'completed'});};
    const abortTimer=setTimeout(()=>controller.abort(),20);
    try{
      await arm.chat({message:'Say hello briefly.',history:[],actionProtocol:3},controller.signal,{
        forceProviderFailures:[{provider:'gemini',model:'gemini-2.5-flash',status:503}],caseId:'UC-CANCEL-FALLBACK'
      });
    }catch{}
    clearTimeout(abortTimer);
    assert.ok(events.some(event=>event.type==='fallback_delay_started'));
    assert.equal(providerFetches,0);
    assert.equal(scheduler.calls,0);
    assert.equal(events.some(event=>event.type==='provider_attempt_started'),false);
  }finally{
    globalThis.fetch=original;scheduler.close();controller.abort();await arm.close();
  }
});


test('adaptive quota handling skips a fallback provider while its Retry-After cooldown is active',async()=>{
  const fs=await import('node:fs/promises');const path=await import('node:path');
  const {runtimeFiles}=await import('../../lib/runtime/runtime-manifest.mjs');
  const {createLocalArm}=await import('../../falco-qa/lib/experiment.mjs');
  const {emptyExamples}=await import('../../lib/runtime/examples.mjs');
  const root=process.cwd();const runtimeSources=Object.fromEntries(await Promise.all(runtimeFiles.map(async file=>[file,await fs.readFile(path.join(root,'templates/worker',file),'utf8')])));
  const data={name:'falco-qualification-cooldown',business:'Cooldown fixture',provider:'gemini',model:'gemini-2.5-flash',knowledgeMode:'embedded',
    actions:[],instructions:'Answer briefly.',faq:'',library:emptyExamples(),runtimeSources};
  const events=[];let providerFetches=0;
  const scheduler=createLiveRequestScheduler({maxRequests:4,providerCooldowns:{openai:Date.now()+60_000}});
  const arm=await createLocalArm(root,data,1,2000,'primary-key',{
    exactLibrary:true,
    fallbackConfig:{enabled:true,provider:'openai',model:'gpt-4.1-mini',onRateLimit:true,credentials:{FALLBACK_API_KEY:'fallback-key'}},
    providerRequestScheduler:scheduler,adaptiveQuotaHandling:true,fallbackDelayMs:0,
    onDiagnostic:event=>events.push(event)
  });
  const original=globalThis.fetch;
  try{
    globalThis.fetch=async()=>{providerFetches++;return Response.json({output_text:'should not be called',status:'completed'});};
    const result=await arm.chat({message:'Say hello briefly.',history:[],actionProtocol:3},undefined,{
      forceProviderFailures:[{provider:'gemini',model:'gemini-2.5-flash',status:429}],caseId:'UC-COOLDOWN'
    });
    assert.notEqual(result.httpStatus,200);
    assert.ok(events.some(event=>event.type==='provider_cooldown_skipped'&&event.provider==='openai'));
    assert.equal(providerFetches,0);
    assert.equal(scheduler.calls,0);
  }finally{globalThis.fetch=original;scheduler.close();await arm.close();}
});

test('local qualification captures sanitized provider timeout diagnostics and the existing Worker failure log',async()=>{
  const fs=await import('node:fs/promises');const path=await import('node:path');
  const {runtimeFiles}=await import('../../lib/runtime/runtime-manifest.mjs');
  const {createLocalArm}=await import('../../falco-qa/lib/experiment.mjs');
  const {emptyExamples}=await import('../../lib/runtime/examples.mjs');
  const root=process.cwd();const runtimeSources=Object.fromEntries(await Promise.all(runtimeFiles.map(async file=>[file,await fs.readFile(path.join(root,'templates/worker',file),'utf8')])));
  const data={name:'falco-qualification-timeout-fixture',business:'Timeout fixture',provider:'gemini',model:'gemini-2.5-flash',knowledgeMode:'embedded',
    actions:[],instructions:'Answer briefly.',faq:'',library:emptyExamples(),runtimeSources};
  const diagnostics=[];const arm=await createLocalArm(root,data,1,2000,'primary-key',{exactLibrary:true,onDiagnostic:event=>diagnostics.push(event)});
  const original=globalThis.fetch;
  try{
    globalThis.fetch=async()=>{const error=new Error('sensitive upstream message must not be captured');error.name='AbortError';throw error;};
    const result=await arm.chat({message:'Private prompt must not be captured.',history:[],actionProtocol:3});
    assert.equal(result.httpStatus,504);
    assert.equal(result.body.error,'provider_timeout');
    assert.ok(diagnostics.some(event=>event.type==='provider_transport_failed'&&event.errorCode==='provider_timeout'));
    const workerFailure=diagnostics.find(event=>event.type==='provider_chat_failed');
    assert.ok(workerFailure);
    assert.equal(workerFailure.provider,'gemini');
    assert.equal(workerFailure.attempts[0].errorCode,'provider_timeout');
    assert.equal(JSON.stringify(diagnostics).includes('sensitive upstream message'),false);
    assert.equal(JSON.stringify(diagnostics).includes('Private prompt'),false);
    assert.equal(JSON.stringify(diagnostics).includes('primary-key'),false);
  }finally{globalThis.fetch=original;await arm.close();}
});
