import test from 'node:test';
import assert from 'node:assert/strict';
import {createInteractionEvidence,normalizeTelemetry,emitChatTelemetry} from '../../templates/worker/src/telemetry.mjs';
import {verifyInteractionEvidence} from '../../scripts/check-interaction-evidence.mjs';
import worker from '../../templates/worker/src/index.mjs';
const env={FALCO_TELEMETRY:'true',FALCO_TELEMETRY_CONFIG:JSON.stringify({profile:'full'}),FALCO_WORKER_NAME:'falco-test',FALCO_CONFIG_SHA:'test-hash',FALCO_FALLBACK_SECRET_CONFIGURED:'true',OPENAI_API_KEY:'bound-secret-value'};
const capture=()=>{const events=[];const emit=v=>events.push(JSON.parse(v));return {events,emit,audit:createInteractionEvidence(env,'req1','1.16.0',{emit})};};
function doc(events,kind){return events.filter(e=>e.kind===kind&&e.event==='falco_interaction_chunk').sort((a,b)=>a.chunkIndex-b.chunkIndex).map(e=>e.content).join('');}
test('full mode forces 100% capture with no expiry; legacy profiles unchanged',()=>{
  const cfg=normalizeTelemetry({profile:'full',samplingRate:0.1,capture:{userMessages:false}});assert.equal(cfg.samplingRate,1);assert.equal(cfg.debugUntil,null);assert.equal(cfg.capture.userMessages,true);assert.equal(cfg.capture.assistantResponses,true);assert.equal(createInteractionEvidence({...env,FALCO_TELEMETRY_CONFIG:'{"profile":"basic"}'},'r','v'),null);
});
test('chunking reconstructs exact multiline Unicode text, redacts bound secrets and does not redact config booleans',()=>{
  const {events,audit}=capture();const value='x'.repeat(1499)+'🐕\n'+'"\\\u0001'.repeat(4000)+'true';audit.record('user_request',value);assert.equal(doc(events,'user_request'),value);assert.ok(events.every(e=>Buffer.byteLength(JSON.stringify(e))<=12000));audit.record('assistant_response','bound-secret-value true');assert.equal(doc(events,'assistant_response'),'[REDACTED_BOUND_SECRET] true');
});
test('transport captures actual bodies, metadata, fallback/repair and excludes headers',async()=>{
  const {events,emit,audit}=capture();audit.record('user_request',{message:'hi'});
  for(const [provider,requestKind] of [['openai','initial'],['openai','schema_repair'],['gemini','initial']]){
    const raw=JSON.stringify({input:'exact prompt '+requestKind,system:'instructions'});const reply=JSON.stringify({usage:{input_tokens:123,output_tokens:12},text:'exact output'});
    const call=audit.wrapFetcher(async(_,options)=>{assert.equal(options.body,raw);return new Response(reply);},{provider,model:'test',providerAttemptId:provider,requestKind});
    const response=await call('https://example.test',{body:raw,headers:{Authorization:'NEVER_LOG_HEADER'}});assert.equal(await response.text(),reply);
  }
  audit.record('assistant_response',{reply:'done'});audit.finish({status:'ok',providers:{providerRequestCount:3},usage:{input:369,output:36}});emitChatTelemetry(env,{requestId:'req1',status:'ok'},{emit});
  assert.equal(verifyInteractionEvidence(events,['req1']).status,'PASS');assert.equal(events.filter(e=>e.kind==='provider_request').length,3);assert.doesNotMatch(JSON.stringify(events),/NEVER_LOG_HEADER|bound-secret-value/);
  const missing=events.filter(e=>e.kind!=='provider_response'||e.providerAttemptId!=='gemini');assert.equal(verifyInteractionEvidence(missing,['req1']).status,'FAIL');assert.equal(verifyInteractionEvidence(events,['missing']).status,'FAIL');
});
test('overflow is explicit and fails CI verification; final response and manifest still emitted',()=>{
  const {events,emit,audit}=capture();audit.record('user_request',{message:'hi'});audit.record('provider_request','x'.repeat(300000));audit.record('assistant_response',{reply:'ok'});audit.finish({status:'ok'});emitChatTelemetry(env,{requestId:'req1',status:'ok'},{emit});assert.ok(events.some(e=>e.reason==='invocation_log_budget_exceeded'));assert.ok(doc(events,'interaction_manifest'));assert.ok(doc(events,'assistant_response'));assert.equal(verifyInteractionEvidence(events,['req1']).status,'FAIL');
});
test('real Worker mock route emits user request, actual final response and manifest using existing telemetry',async t=>{
  const events=[];t.mock.method(console,'log',v=>events.push(JSON.parse(v)));
  const response=await worker.fetch(new Request('https://example.test/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:'  hello  ',history:[{role:'user',content:'past',secret:'must-not-log'}],turnstileToken:'never-log-verification'})}),{...env,PROVIDER:'mock',MODEL:'mock-v1',MOCK_REPLY:'actual reply',BUSINESS_NAME:'Test',CHAT_RATE_LIMITER:{limit:async()=>({success:true})}});
  assert.equal(response.status,200);assert.deepEqual(JSON.parse(doc(events,'assistant_response')),await response.json());assert.equal(JSON.parse(doc(events,'user_request')).message,'  hello  ');assert.doesNotMatch(JSON.stringify(events),/never-log-verification|must-not-log/);assert.equal(verifyInteractionEvidence(events,[response.headers.get('X-Falco-Request-Id')]).status,'PASS');
});

test('all three real provider adapters log the exact wire body and usage without network access',async t=>{
  const events=[],wire=[];t.mock.method(console,'log',v=>events.push(JSON.parse(v)));
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const provider=url.includes('googleapis')?'gemini':url.includes('openai')?'openai':'anthropic';wire.push({provider,body:options.body});
    if(provider==='gemini')return Response.json({candidates:[{content:{parts:[{text:'gemini response'}]},finishReason:'STOP'}],usageMetadata:{promptTokenCount:111,candidatesTokenCount:7,thoughtsTokenCount:3,cachedContentTokenCount:20}});
    if(provider==='openai')return Response.json({output_text:'openai response',usage:{input_tokens:222,output_tokens:8,input_tokens_details:{cached_tokens:30}}});
    return Response.json({content:[{type:'text',text:'anthropic response'}],usage:{input_tokens:333,output_tokens:9,cache_read_input_tokens:40}});
  });
  for(const provider of ['gemini','openai','anthropic']){
    const response=await worker.fetch(new Request('https://example.test/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:'hello',history:[{role:'user',content:'past'}]})}),{...env,PROVIDER:provider,MODEL:'test-model',GEMINI_API_KEY:'bound-google-key',ANTHROPIC_API_KEY:'bound-anthropic-key',BUSINESS_NAME:'Test',CHAT_RATE_LIMITER:{limit:async()=>({success:true})}});
    assert.equal(response.status,200);assert.equal((await response.json()).reply,provider+' response');
    const requestId=response.headers.get('X-Falco-Request-Id'),subset=events.filter(e=>e.requestId===requestId);
    assert.equal(doc(subset,'provider_request'),wire.at(-1).body);assert.equal(verifyInteractionEvidence(subset,[requestId]).status,'PASS');assert.ok(subset.some(e=>e.kind==='provider_request'&&e.providerAttemptId));
  }
  assert.doesNotMatch(JSON.stringify(events),/bound-google-key|bound-anthropic-key|bound-secret-value/);
});
test('Worker records invalid action proposal, schema repair and successful fallback as distinct actual requests',async t=>{
  const events=[],wire=[];t.mock.method(console,'log',v=>events.push(JSON.parse(v)));t.mock.method(console,'warn',()=>{});
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    wire.push(opts.body);
    if(url.includes('googleapis'))return Response.json({candidates:[{content:{parts:[{text:JSON.stringify({reply:'bad proposal',action:{id:'unknown.action',params:{}}})}]},finishReason:'STOP'}],usageMetadata:{promptTokenCount:100,candidatesTokenCount:10}});
    return Response.json({output_text:JSON.stringify({reply:'recovered'}),usage:{input_tokens:200,output_tokens:20}});
  });
  const response=await worker.fetch(new Request('https://example.test/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:'List local projects',history:[],actionProtocol:3})}),{...env,PROVIDER:'gemini',MODEL:'gemini-primary',GEMINI_API_KEY:'bound-google-key',FALCO_FALLBACK_ENABLED:'true',FALCO_FALLBACK_PROVIDER:'openai',FALCO_FALLBACK_MODEL:'gpt-fallback',FALLBACK_API_KEY:'bound-fallback-key',CLIENT_ACTIONS_JSON:JSON.stringify([{id:'studio.projects.list',description:'List local projects',parameters:{}}]),BUSINESS_NAME:'Test',CHAT_RATE_LIMITER:{limit:async()=>({success:true})}});
  assert.equal(response.status,200);const body=await response.json();assert.equal(body.reply,'recovered');assert.equal(body.providerDiagnostics.fallbackUsed,true);assert.equal(wire.length,3);
  const starts=events.filter(e=>e.kind==='provider_request'&&e.chunkIndex===0);assert.deepEqual(starts.map(e=>[e.provider,e.requestKind]),[['gemini','initial'],['gemini','schema_repair'],['openai','initial']]);assert.equal(starts[0].providerAttemptId,starts[1].providerAttemptId);assert.notEqual(starts[1].providerAttemptId,starts[2].providerAttemptId);
  for(let i=0;i<starts.length;i++){assert.equal(doc(events.filter(e=>e.providerRequestId===starts[i].providerRequestId),'provider_request'),wire[i]);}
  assert.equal(verifyInteractionEvidence(events,[response.headers.get('X-Falco-Request-Id')]).status,'PASS');assert.deepEqual(JSON.parse(doc(events,'interaction_manifest')).usage,{input:400,output:40});
});
