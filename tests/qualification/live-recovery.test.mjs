import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyLiveInterruption,transientProviderRetry} from '../../falco-qa/lib/live-recovery.mjs';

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
  assert.equal(classifyLiveInterruption({code:'local_runtime_failure',source:'runtime'}).resumeEligible,false);
  assert.equal(classifyLiveInterruption({code:'local_runtime_failure',source:'runtime'}).retryable,false);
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
