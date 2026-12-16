import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createLiveRequestScheduler,
  normalizeLiveScheduleOptions,
  waitForLiveDelay
} from '../../falco-qa/lib/live-scheduler.mjs';

const ok = () => ({ httpStatus:200, body:{reply:'ok'} });
const limited = (extra={}) => ({
  httpStatus:503,
  body:{error:'provider_rate_limited',providerStatus:429,...extra.body},
  retryAfterSeconds:extra.retryAfterSeconds,
  quotaType:extra.quotaType
});

test('Live schedule defaults separate scenario, turn and fallback pacing',()=>{
  assert.deepEqual(normalizeLiveScheduleOptions({maxRequests:40}),{
    scenarioDelayMs:5_000,turnDelayMs:1_000,fallbackDelayMs:1_000,
    adaptiveQuotaHandling:true,maxRetries:3,maxRequests:40
  });
  assert.deepEqual(normalizeLiveScheduleOptions({
    scenarioDelayMs:5_000,turnDelayMs:1_000,fallbackDelayMs:1_000,
    adaptiveQuotaHandling:true,maxRetries:3,maxRequests:32
  }),{
    scenarioDelayMs:5_000,turnDelayMs:1_000,fallbackDelayMs:1_000,
    adaptiveQuotaHandling:true,maxRetries:3,maxRequests:32
  });
  assert.throws(()=>normalizeLiveScheduleOptions({turnDelayMs:0}),/1 and 5 seconds/);
  assert.throws(()=>normalizeLiveScheduleOptions({fallbackDelayMs:6000}),/0 and 5 seconds/);
  assert.throws(()=>normalizeLiveScheduleOptions({scenarioDelayMs:600001}),/0 to 600000/);
});

test('provider HTTP attempts start immediately; no long pacing wait is inside provider timeout',async()=>{
  let now=1000;const starts=[];const scheduler=createLiveRequestScheduler({maxRequests:3,now:()=>now});
  await scheduler.request(async()=>{starts.push(now);return ok();},{caseId:'UC-ONE',provider:'gemini'});
  now+=25;
  await scheduler.request(async()=>{starts.push(now);return ok();},{caseId:'UC-TWO',provider:'openai'});
  assert.deepEqual(starts,[1000,1025]);
  assert.equal(scheduler.calls,2);
  assert.equal(scheduler.snapshot().providerHttpAttempts,2);
  assert.equal(scheduler.snapshot().providerResponses,2);
  assert.equal(scheduler.snapshot().providerFailures,0);
});

test('scheduler serializes concurrent provider attempts without imposing pacing delays',async()=>{
  let active=0,maxActive=0;const starts=[];let releaseFirst;
  const scheduler=createLiveRequestScheduler({maxRequests:3});
  const first=scheduler.request(async()=>{
    active++;maxActive=Math.max(maxActive,active);starts.push('first');
    await new Promise(resolve=>{releaseFirst=resolve;});
    active--;return ok();
  },{provider:'gemini'});
  await new Promise(resolve=>setImmediate(resolve));
  const second=scheduler.request(async()=>{
    active++;maxActive=Math.max(maxActive,active);starts.push('second');active--;return ok();
  },{provider:'openai'});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(starts,['first']);
  releaseFirst();
  await Promise.all([first,second]);
  assert.deepEqual(starts,['first','second']);
  assert.equal(maxActive,1);
});

test('provider 429 is returned to the Worker runtime and its Retry-After cooldown is recorded',async()=>{
  let now=1000;
  const rateLimits=[];
  const scheduler=createLiveRequestScheduler({maxRequests:4,now:()=>now,onRateLimit:event=>rateLimits.push(event)});
  const result=await scheduler.request(async()=>limited({retryAfterSeconds:120,quotaType:'short_window'}),{
    caseId:'UC-429',provider:'gemini',passThroughErrors:true
  });
  assert.equal(result.body.error,'provider_rate_limited');
  assert.equal(scheduler.calls,1);
  assert.equal(scheduler.snapshot().rateLimitResponses,1);
  assert.equal(scheduler.snapshot().providerFailures,1);
  assert.equal(scheduler.snapshot().providerCooldowns.gemini,121000);
  assert.equal(rateLimits.length,1);
  assert.equal(rateLimits[0].retryAfterSeconds,120);
});

test('quota classification is recorded without retrying inside the bounded provider attempt',async()=>{
  for(const quotaType of ['daily','monthly','exhausted']){
    let sends=0;
    const scheduler=createLiveRequestScheduler({maxRequests:3});
    const result=await scheduler.request(async()=>{sends++;return limited({quotaType});},{
      provider:'gemini',passThroughErrors:true
    });
    assert.equal(result.body.error,'provider_rate_limited');
    assert.equal(sends,1);
    assert.equal(scheduler.calls,1);
  }
});

test('actual primary and fallback HTTP attempts are counted independently',async()=>{
  const scheduler=createLiveRequestScheduler({maxRequests:4});
  await scheduler.request(async()=>ok(),{provider:'gemini',fallback:false,tier:0});
  await scheduler.request(async()=>ok(),{provider:'openai',fallback:true,tier:1});
  await scheduler.request(async()=>ok(),{provider:'anthropic',fallback:true,tier:2});
  const state=scheduler.snapshot();
  assert.equal(state.providerHttpAttempts,3);
  assert.equal(state.fallbackHttpAttempts,2);
  assert.equal(state.providerResponses,3);
});

test('synthetic failures do not consume provider HTTP request budget when they never enter the scheduler',async()=>{
  const scheduler=createLiveRequestScheduler({maxRequests:1});
  // A synthetic fallback policy failure is intentionally generated before
  // scheduler.request() by the isolated runtime adapter.
  const synthetic={httpStatus:503,body:{error:'synthetic_provider_failure'},synthetic:true};
  assert.equal(synthetic.synthetic,true);
  await scheduler.request(async()=>ok(),{provider:'gemini'});
  assert.equal(scheduler.calls,1);
  await assert.rejects(scheduler.request(async()=>ok(),{provider:'openai'}),error=>error.code==='request_budget_exhausted');
});

test('run interruption aborts active provider work and prevents every queued attempt after run_interrupted',async()=>{
  const controller=new AbortController();
  const events=[];
  const scheduler=createLiveRequestScheduler({maxRequests:5,signal:controller.signal,
    onAttemptStarted:event=>events.push({type:'provider_attempt_started',calls:event.calls})});
  let releaseFirst,sendCount=0;
  const first=scheduler.request(async signal=>{
    sendCount++;
    await new Promise((resolve,reject)=>{
      releaseFirst=resolve;
      signal.addEventListener('abort',()=>reject(Object.assign(new Error('aborted'),{name:'AbortError'})),{once:true});
    });
    return ok();
  },{provider:'gemini'});
  await new Promise(resolve=>setImmediate(resolve));
  const second=scheduler.request(async()=>{sendCount++;return ok();},{provider:'openai'});
  await new Promise(resolve=>setImmediate(resolve));
  scheduler.close();
  controller.abort();
  events.push({type:'run_interrupted'});
  releaseFirst();
  const results=await Promise.allSettled([first,second]);
  assert.equal(sendCount,1);
  assert.equal(scheduler.calls,1);
  assert.deepEqual(events,[{type:'provider_attempt_started',calls:1},{type:'run_interrupted'}]);
  assert.ok(results.some(result=>result.status==='rejected'));
  await scheduler.drain();
});

test('closing a scheduler prevents every subsequent provider request',async()=>{
  const scheduler=createLiveRequestScheduler({maxRequests:3});
  scheduler.close();
  let sends=0;
  await assert.rejects(scheduler.request(async()=>{sends++;return ok();}),error=>error.code==='cancelled');
  assert.equal(sends,0);
  assert.equal(scheduler.calls,0);
});

test('request cap exhaustion is immediate and counts actual HTTP attempts only',async()=>{
  const scheduler=createLiveRequestScheduler({maxRequests:1});
  let sends=0;
  await scheduler.request(async()=>{sends++;return ok();});
  await assert.rejects(scheduler.request(async()=>{sends++;return ok();}),error=>error.code==='request_budget_exhausted');
  assert.equal(sends,1);
  assert.equal(scheduler.calls,1);
});

test('waitForLiveDelay observes pause/resume and remains cancellable',async()=>{
  let now=0,paused=true;const phases=[];
  await waitForLiveDelay(1000,{
    now:()=>now,
    readControl:async()=>({paused,cancelled:false}),
    sleepImpl:async ms=>{now+=ms;if(now>=500)paused=false;},
    onProgress:event=>phases.push(event.phase),
    phase:'scenario_wait'
  });
  assert.equal(now,1000);
  assert.ok(phases.includes('paused'));
  assert.ok(phases.includes('scenario_wait'));

  const controller=new AbortController();
  const pending=waitForLiveDelay(60_000,{signal:controller.signal,phase:'turn_wait'});
  setTimeout(()=>controller.abort(),10);
  await assert.rejects(pending,error=>error.code==='cancelled');
});
