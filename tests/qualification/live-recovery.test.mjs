import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyLiveInterruption,transientProviderRetry,modelResponseRetry,runWithLiveProviderRetries,preserveLiveRequestError} from '../../falco-qa/lib/live-recovery.mjs';
import fs from 'node:fs/promises';
import {callFalcoChat,classifyFailureSource,resetLiveBudgetForTests} from '../../falco-qa/lib/live-client.mjs';

test('transient provider outage is resumable independently of prior completed scenario failures',()=>{
  for(const code of ['provider_timeout','provider_upstream_unavailable','provider_unavailable','provider_rate_limit_retry_exhausted']){
    assert.deepEqual(classifyLiveInterruption({code,source:'provider'}),{
      status:'INTERRUPTED',cancelled:false,resumeEligible:true,retryable:true,reason:'provider_outage'
    });
    // Regression: an earlier terminal FAIL/INCONCLUSIVE must not suppress resume.
    assert.equal(classifyLiveInterruption({code,source:'provider'},{priorScenarioFailure:true}).resumeEligible,true);
  }
});

test('operator cancellation preserves completed PASS/FAIL/INCONCLUSIVE outcomes and can be resumed deliberately',()=>{
  assert.deepEqual(classifyLiveInterruption({code:'cancelled',source:'scheduler'}),{
    status:'CANCELLED',cancelled:true,resumeEligible:true,retryable:false,reason:'operator_cancelled'
  });
});

test('scenario assertion failures and unrelated errors are not classified as resumable interruptions',()=>{
  assert.equal(classifyLiveInterruption({code:'scenario_assertion_failed',source:'scenario'}).resumeEligible,false);
  assert.equal(classifyLiveInterruption({code:'provider_invalid_response',source:'model'}).resumeEligible,false);
  assert.equal(classifyLiveInterruption({code:'local_runtime_failure',source:'runtime'}).resumeEligible,false);
  assert.equal(classifyLiveInterruption({code:'local_runtime_failure',source:'runtime'}).retryable,false);
});

test('completed model output rejected by the action contract is classified as model quality, not provider outage',async()=>{
  const keys=['FALCO_QA_LIVE_AUTHORIZED','FALCO_QA_MAX_REQUESTS','FALCO_QA_ENDPOINT','FALCO_QA_WORKER','FALCO_QA_ACTION_PROTOCOL'];
  const previous=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
  Object.assign(process.env,{FALCO_QA_LIVE_AUTHORIZED:'1',FALCO_QA_MAX_REQUESTS:'5',
    FALCO_QA_ENDPOINT:'https://falco-test.example.workers.dev/chat',FALCO_QA_WORKER:'falco-test',FALCO_QA_ACTION_PROTOCOL:'3'});
  resetLiveBudgetForTests();
  try {
    const responseBody={error:'provider_invalid_response',retryable:false,requestId:'a8c4f32d-37e0-4a1d-96a0-0b8c1e82c010',
      fallback:{attempted:true,used:false,reason:'provider_invalid_response',attempts:[{provider:'gemini',model:'gemini-3.5-flash-lite',
        fallback:false,status:'failure',errorCode:'provider_invalid_response',reason:'action_schema',repairAttempted:true,
        validation:{issues:['required_parameters_missing'],missingParameters:['workerName']},
        usage:{input:5000,output:60},requests:[{requestKind:'initial',input:2400,output:30},{requestKind:'schema_repair',input:2600,output:30}]}]}};
    await assert.rejects(callFalcoChat({message:'load falco-example',history:[],actionProtocol:3,
      fetchImpl:async()=>new Response(JSON.stringify(responseBody),{status:502,headers:{'Content-Type':'application/json'}})}),error=>{
      assert.equal(error.code,'provider_invalid_response');
      assert.equal(error.source,'model');
      assert.equal(error.retryable,false);
      assert.equal(error.providerDiagnostics.attempts[0].reason,'action_schema');
      assert.deepEqual(error.providerDiagnostics.attempts[0].validation.missingParameters,['workerName']);
      return true;
    });
  } finally {
    for(const key of keys){if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key];}
    resetLiveBudgetForTests();
  }
});

test('provider envelope failures without completed model generation remain provider interruptions',async()=>{
  const keys=['FALCO_QA_LIVE_AUTHORIZED','FALCO_QA_MAX_REQUESTS','FALCO_QA_ENDPOINT','FALCO_QA_WORKER','FALCO_QA_ACTION_PROTOCOL'];
  const previous=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
  Object.assign(process.env,{FALCO_QA_LIVE_AUTHORIZED:'1',FALCO_QA_MAX_REQUESTS:'5',
    FALCO_QA_ENDPOINT:'https://falco-test.example.workers.dev/chat',FALCO_QA_WORKER:'falco-test',FALCO_QA_ACTION_PROTOCOL:'3'});
  resetLiveBudgetForTests();
  try {
    const responseBody={error:'provider_invalid_response',retryable:false,fallback:{attempted:false,used:false,
      attempts:[{provider:'gemini',status:'failure',errorCode:'provider_invalid_response',reason:'malformed_json'}]}};
    await assert.rejects(callFalcoChat({message:'hello',history:[],actionProtocol:3,
      fetchImpl:async()=>new Response(JSON.stringify(responseBody),{status:502,headers:{'Content-Type':'application/json'}})}),error=>{
      assert.equal(error.source,'provider');
      return true;
    });
  } finally {
    for(const key of keys){if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key];}
    resetLiveBudgetForTests();
  }
});

test('request error preservation keeps model source and provider diagnostics intact',()=>{
  const original=Object.assign(new Error('invalid action proposal'),{code:'provider_invalid_response',source:'model',providerDiagnostics:{attempts:[{reason:'action_schema'}]}});
  const preserved=preserveLiveRequestError(original);
  assert.equal(preserved,original);
  assert.equal(preserved.source,'model');
  assert.equal(preserved.providerDiagnostics.attempts[0].reason,'action_schema');
  const scheduler=preserveLiveRequestError(new Error('ignored'),Object.assign(new Error('budget'),{code:'request_budget_exhausted',source:'scheduler'}));
  assert.equal(scheduler.code,'request_budget_exhausted');
  assert.equal(scheduler.source,'scheduler');
  const unknown=preserveLiveRequestError(new Error('unexpected local failure'));
  assert.equal(unknown.code,'local_runtime_failure');
  assert.equal(unknown.source,'runtime');
});


test('transient provider failures receive two bounded retries with increasing backoff',()=>{
  for(const code of ['provider_timeout','provider_upstream_unavailable','provider_unavailable']){
    assert.deepEqual(transientProviderRetry(code,0),{retryAttempt:1,maxRetries:2,waitMs:1500,errorCode:code});
    assert.deepEqual(transientProviderRetry(code,1),{retryAttempt:2,maxRetries:2,waitMs:4000,errorCode:code});
    assert.equal(transientProviderRetry(code,2),null);
  }
  for(const code of ['provider_rate_limited','provider_auth_failed','provider_quota_exhausted','scenario_assertion_failed'])
    assert.equal(transientProviderRetry(code,0),null,code);
});


test('invalid model response gets one bounded retry after Worker schema repair and fallback are exhausted',()=>{
  assert.deepEqual(modelResponseRetry('provider_invalid_response',0),{
    retryAttempt:1,maxRetries:1,waitMs:1500,errorCode:'provider_invalid_response'
  });
  assert.equal(modelResponseRetry('provider_invalid_response',1),null);
  assert.deepEqual(modelResponseRetry('provider_empty_response',0),{retryAttempt:1,maxRetries:1,waitMs:1500,errorCode:'provider_empty_response'});
  for(const code of ['provider_blocked','provider_output_truncated','provider_auth_failed','provider_rate_limited','scenario_assertion_failed'])
    assert.equal(modelResponseRetry(code,0),null,code);
});

test('Live provider retry runner repeats an invalid response once without consuming scenario attempts',async()=>{
  let sends=0;const waits=[];const retries=[];
  const result=await runWithLiveProviderRetries(async()=>{
    sends++;
    return sends===1?{httpStatus:502,body:{error:'provider_invalid_response'}}:{httpStatus:200,body:{reply:'recovered'}};
  },{wait:async retry=>waits.push(retry.waitMs),onRetry:retry=>retries.push(retry)});
  assert.equal(sends,2);assert.deepEqual(waits,[1500]);
  assert.equal(result.body.reply,'recovered');
  assert.deepEqual(retries.map(({retryKind,retryAttempt,maxRetries,errorCode})=>({retryKind,retryAttempt,maxRetries,errorCode})),[
    {retryKind:'model_response',retryAttempt:1,maxRetries:1,errorCode:'provider_invalid_response'}
  ]);
});

test('Live provider retry runner exhausts bounded retries and does not retry scenario or quota failures',async()=>{
  let sends=0;const waits=[];
  const failed=await runWithLiveProviderRetries(async()=>{sends++;return {httpStatus:502,body:{error:'provider_invalid_response'}};},{wait:async retry=>waits.push(retry.waitMs)});
  assert.equal(sends,2);assert.equal(failed.body.error,'provider_invalid_response');assert.deepEqual(waits,[1500]);
  sends=0;
  const quota=await runWithLiveProviderRetries(async()=>{sends++;return {httpStatus:503,body:{error:'provider_rate_limited'}};},{wait:async()=>assert.fail('rate limits use the separate Retry-After policy')});
  assert.equal(sends,1);assert.equal(quota.body.error,'provider_rate_limited');
});

test('Live provider retry runner retries thrown transport errors but preserves non-retryable errors',async()=>{
  let sends=0;const waits=[];
  const result=await runWithLiveProviderRetries(async()=>{sends++;if(sends===1)throw Object.assign(new Error('temporary'),{code:'provider_timeout'});return {httpStatus:200,body:{reply:'ok'}};},{wait:async retry=>waits.push(retry.waitMs)});
  assert.equal(sends,2);assert.equal(result.body.reply,'ok');assert.deepEqual(waits,[1500]);
  await assert.rejects(runWithLiveProviderRetries(async()=>{throw Object.assign(new Error('auth'),{code:'provider_auth_failed'});}),error=>error.code==='provider_auth_failed');
});

test('the local Live AI runner treats an unusable completed reply as a scenario failure, never as an outage',async()=>{
  const body=attempt=>({error:'provider_invalid_response',providerDiagnostics:{attempts:[attempt]}});
  assert.equal(classifyFailureSource(502,body({reason:'malformed_json',requests:[{requestKind:'initial',input:6167,output:28}]})),'model');
  assert.equal(classifyFailureSource(502,body({reason:'malformed_json'})),'provider','without a completed generation it stays an outage');
  assert.equal(classifyFailureSource(503,{error:'provider_upstream_unavailable'}),'provider');
  const runner=await fs.readFile(new URL('../../falco-qa/qualification-cli.mjs',import.meta.url),'utf8');
  assert.match(runner,/classifyFailureSource\(result\?\.httpStatus,result\?\.body\)==='model'\?'model':'provider'/);
});
