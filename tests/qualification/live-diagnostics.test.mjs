import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeLiveDiagnosticEvent, normalizeRuntimeLogEvent } from '../../falco-qa/lib/live-diagnostics.mjs';

test('Live diagnostics accept only the bounded event vocabulary and safe metadata',()=>{
  const event=normalizeLiveDiagnosticEvent({
    type:'provider_attempt_started',source:'scheduler',caseId:'UC-STUDIO-NAVIGATE',provider:'gemini',
    model:'gemini-3.5-flash-lite',fallback:false,tier:0,attempt:2,calls:2,maxRequests:60,
    intervalMs:60_000,requestBody:'private prompt',apiKey:'never-store-this'
  },{now:1_000});
  assert.equal(event.type,'provider_attempt_started');
  assert.equal(event.provider,'gemini');
  assert.equal(event.model,'gemini-3.5-flash-lite');
  assert.equal(event.at,'1970-01-01T00:00:01.000Z');
  assert.equal(Object.hasOwn(event,'requestBody'),false);
  assert.equal(Object.hasOwn(event,'apiKey'),false);
  assert.equal(normalizeLiveDiagnosticEvent({type:'arbitrary_event'}),null);
});

test('Worker falco_provider_failure logs become useful structured diagnostics without raw payloads',()=>{
  const event=normalizeRuntimeLogEvent({
    event:'falco_provider_failure',requestId:'635eb91d-ea06-4c7a-b336-ddc620c43094',provider:'gemini',
    code:'provider_timeout',upstreamStatus:null,quotaType:null,fallbackAttempted:true,fallbackUsed:false,
    fallbackReason:'provider_timeout',attempts:[
      {attemptId:'primary-1',provider:'gemini',model:'gemini-3.5-flash-lite',fallback:false,tier:0,attempted:true,
        status:'failure',errorCode:'provider_timeout',durationMs:12006,retryable:true},
      {attemptId:'fallback-1',provider:'openai',model:'gpt-4.1-mini',fallback:true,tier:1,attempted:true,
        status:'failure',errorCode:'provider_timeout',durationMs:5010,retryable:true}
    ],rawBody:'private provider body',prompt:'private user prompt'
  });
  assert.equal(event.type,'provider_chat_failed');
  assert.equal(event.requestId,'635eb91d-ea06-4c7a-b336-ddc620c43094');
  assert.equal(event.fallbackAttempted,true);
  assert.equal(event.fallbackUsed,false);
  assert.equal(event.attempts.length,2);
  assert.equal(event.attempts[1].provider,'openai');
  assert.equal(event.attempts[1].durationMs,5010);
  assert.equal(JSON.stringify(event).includes('private'),false);
});

test('provider failure diagnostics retain safe action-schema reasons and field names, never values',()=>{
  const event=normalizeRuntimeLogEvent({event:'falco_provider_failure',provider:'gemini',code:'provider_invalid_response',
    fallbackAttempted:true,fallbackUsed:false,attempts:[{provider:'gemini',model:'gemini-3.5-flash-lite',fallback:false,
      status:'failure',errorCode:'provider_invalid_response',reason:'action_schema',repairAttempted:true,
      validation:{issues:['required_parameters_missing','untrusted_issue'],missingParameters:['workerName'],unexpectedParameters:['accountId'],invalidParameters:['authProfile'],actualValue:'private-value'},
      repairValidation:{issues:['parameter_values_invalid'],invalidParameters:['workerName']},
      requests:[{requestKind:'initial',input:5000,output:50},{requestKind:'schema_repair',input:5200,output:60}]}]});
  assert.equal(event.attempts[0].reason,'action_schema');
  assert.equal(event.attempts[0].repairAttempted,true);
  assert.deepEqual(event.attempts[0].validation,{issues:['required_parameters_missing'],missingParameters:['workerName'],unexpectedParameters:['accountId'],invalidParameters:['authProfile']});
  assert.equal(event.attempts[0].repairValidation.invalidParameters[0],'workerName');
  assert.deepEqual(event.attempts[0].requests.map(item=>item.requestKind),['initial','schema_repair']);
  assert.doesNotMatch(JSON.stringify(event),/private-value|actualValue|untrusted_issue/);
});

test('Worker falco_chat telemetry maps to a content-free completion event',()=>{
  const event=normalizeRuntimeLogEvent({
    event:'falco_chat',requestId:'request-123',status:'ok',provider:'gemini',model:'gemini-3.5-flash-lite',
    latencyMs:842,inputTokens:100,outputTokens:20,fallbackAttempted:true,fallbackUsed:true,
    inputTokens:100,outputTokens:20,providerAttempts:[{provider:'gemini',model:'gemini-3.5-flash-lite',fallback:false,attempted:true,durationMs:12000},
      {provider:'openai',model:'gpt-4.1-mini',fallback:true,attempted:true,durationMs:500}]
  });
  assert.equal(event.type,'provider_chat_telemetry');
  assert.equal(event.durationMs,842);
  assert.equal(event.providerAttempts,2);
  assert.equal(event.inputTokens,100);
  assert.equal(event.outputTokens,20);
  assert.equal(event.fallbackUsed,true);
  assert.equal(event.attempts.length,2);
});


test('failed scenario diagnostics retain a redacted action trace and short reply excerpt',()=>{
  const event=normalizeLiveDiagnosticEvent({
    type:'scenario_failed',source:'scenario',caseId:'LIVE-CANCEL-WORKER-LOAD',status:'FAIL',
    diagnosticCategory:'response_quality',diagnosticStage:'response_assertions',
    diagnosticMessage:'Scenario assertions failed: reply_cancellation_missing.',
    assertionFailures:['reply_cancellation_missing','any_of_assertion_unmatched','untrusted_assertion'],
    anyOfMatch:{alternative:2,alternatives:3},
    actionTrace:[
      {request:1,stage:'initial_user_message',proposedAction:{id:'studio.worker.load',params:{workerName:'falco-example',accountId:'0123456789abcdef0123456789abcdef'}},finalReply:false},
      {step:1,stage:'simulated_action',action:{id:'studio.worker.load',params:{workerName:'falco-example',apiKey:'must-not-persist',authProfile:'private-profile',accountId:'0123456789abcdef0123456789abcdef'}},confirmationRequired:true,confirmationApproved:false,simulatedResultStatus:'cancelled',parameterMatch:{matched:false,mode:'any_of',alternatives:2,mismatch:{alternatives:[
        {alternative:1,missingFields:[],unexpectedFields:['authProfile'],mismatchedFields:['accountId'],typeMismatches:[],actualValue:'must-not-persist'},
        {alternative:2,missingFields:[],unexpectedFields:[],mismatchedFields:['authProfile','accountId'],typeMismatches:[]}
      ]}}},
      {request:2,stage:'after_action_result',completedAction:{id:'studio.worker.load',params:{workerName:'falco-example'}},finalReply:true,replyLength:80,replyPreview:'Se rechazó la confirmación. Contacta a private@example.com.'}
    ],prompt:'private user prompt',apiKey:'must-not-persist'
  });
  assert.equal(event.type,'scenario_failed');
  assert.equal(event.diagnosticCategory,'response_quality');
  assert.deepEqual(event.assertionFailures,['reply_cancellation_missing','any_of_assertion_unmatched']);
  assert.deepEqual(event.anyOfMatch,{alternative:2,alternatives:3});
  assert.deepEqual(event.actionTrace[1].parameterMatch,{matched:false,mode:'any_of',alternatives:2,mismatch:{alternatives:[
    {alternative:1,missingFields:[],unexpectedFields:['authProfile'],mismatchedFields:['accountId'],typeMismatches:[]},
    {alternative:2,missingFields:[],unexpectedFields:[],mismatchedFields:['authProfile','accountId'],typeMismatches:[]}
  ]}});
  assert.equal(event.actionTrace[0].proposedAction.params.accountId,'[REDACTED]');
  assert.equal(event.actionTrace[1].action.params.apiKey,'[REDACTED]');
  assert.match(event.actionTrace[2].replyPreview,/\[REDACTED_EMAIL\]/);
  assert.doesNotMatch(JSON.stringify(event),/private@example.com|0123456789abcdef|must-not-persist|private user prompt|private-profile/);
});

test('interrupted scenarios retain a safe action trace for the exact failed workflow step',()=>{
  const event=normalizeLiveDiagnosticEvent({type:'scenario_interrupted',source:'scenario',caseId:'UC-REMOTE-WORKER-LOAD-FLOW',status:'ERROR',
    actionTrace:[{request:1,stage:'initial_user_message',proposedAction:{id:'studio.connections.list',params:{}},finalReply:false},
      {step:1,stage:'simulated_action',action:{id:'studio.connections.list',params:{}},simulatedResultStatus:'success'},
      {request:2,stage:'provider_failure'}],
    attempts:[{provider:'gemini',status:'failure',errorCode:'provider_invalid_response',reason:'action_schema',
      validation:{issues:['unexpected_parameters'],unexpectedParameters:['authProfile']}}]});
  assert.equal(event.actionTrace.length,3);
  assert.equal(event.actionTrace[1].action.id,'studio.connections.list');
  assert.equal(event.attempts[0].reason,'action_schema');
  assert.deepEqual(event.attempts[0].validation.unexpectedParameters,['authProfile']);
});

test('flaky scenario retry events preserve only bounded attempt history and retry metadata',()=>{
  const event=normalizeLiveDiagnosticEvent({type:'scenario_retry_scheduled',source:'scenario',caseId:'UC-STUDIO-WORKER-LOAD',repeat:1,
    status:'running',scenarioAttempt:2,nextScenarioAttempt:3,maxScenarioAttempts:3,retryReason:'second_attempt_passed_needs_confirmation',
    attemptHistory:[{attempt:1,status:'FAIL',diagnosticCategory:'reasoning',assertionFailures:['unexpected_action','not-a-real-assertion']},
      {attempt:2,status:'PASS',evaluationMethod:'ai'}],prompt:'private prompt',apiKey:'private-key'});
  assert.equal(event.type,'scenario_retry_scheduled');
  assert.equal(event.scenarioAttempt,2);
  assert.equal(event.nextScenarioAttempt,3);
  assert.equal(event.maxScenarioAttempts,3);
  assert.deepEqual(event.attemptHistory,[{attempt:1,status:'FAIL',diagnosticCategory:'reasoning',assertionFailures:['unexpected_action']},{attempt:2,status:'PASS',evaluationMethod:'ai'}]);
  assert.doesNotMatch(JSON.stringify(event),/private prompt|private-key|not-a-real-assertion/);
});


test('transient retry events retain bounded retry metadata and safe transport codes',()=>{
  const retry=normalizeLiveDiagnosticEvent({type:'provider_transport_retry_scheduled',source:'scheduler',caseId:'UC-NAVIGATE',
    provider:'gemini',model:'gemini-3.5-flash-lite',retryAttempt:1,maxRetries:2,waitMs:1500,errorCode:'provider_unavailable',
    attempts:[{provider:'gemini',model:'gemini-3.5-flash-lite',fallback:false,status:'failure',errorCode:'provider_unavailable',durationMs:30000}],
    apiKey:'private-key'});
  assert.equal(retry.type,'provider_transport_retry_scheduled');
  assert.equal(retry.retryAttempt,1);assert.equal(retry.maxRetries,2);assert.equal(retry.waitMs,1500);
  assert.equal(retry.attempts[0].errorCode,'provider_unavailable');
  const responseRetry=normalizeLiveDiagnosticEvent({type:'provider_response_retry_scheduled',source:'scheduler',caseId:'UC-NAVIGATE',
    retryAttempt:1,maxRetries:1,waitMs:1500,errorCode:'provider_invalid_response',message:'Retrying invalid model output.'});
  assert.equal(responseRetry.type,'provider_response_retry_scheduled');
  assert.equal(responseRetry.errorCode,'provider_invalid_response');
  const transport=normalizeLiveDiagnosticEvent({type:'provider_transport_failed',source:'provider-transport',caseId:'UC-NAVIGATE',
    provider:'gemini',model:'gemini-3.5-flash-lite',errorCode:'provider_unavailable',transportCode:'ECONNRESET',rawError:'secret'});
  assert.equal(transport.transportCode,'ECONNRESET');
  assert.equal(Object.hasOwn(transport,'rawError'),false);
  assert.equal(normalizeLiveDiagnosticEvent({type:'provider_transport_failed',transportCode:'SOME_SECRET'}).transportCode,undefined);
});


test('local fallback pacing logs become safe timeline events',()=>{
  const started=normalizeRuntimeLogEvent({event:'falco_fallback_delay',status:'started',provider:'openai',model:'gpt-fallback',tier:1,waitMs:1000});
  const completed=normalizeRuntimeLogEvent({event:'falco_fallback_delay',status:'completed',provider:'openai',model:'gpt-fallback',tier:1,waitMs:1000});
  assert.equal(started.type,'fallback_delay_started');
  assert.equal(completed.type,'fallback_delay_completed');
  assert.equal(started.waitMs,1000);
  assert.equal(started.provider,'openai');
});
