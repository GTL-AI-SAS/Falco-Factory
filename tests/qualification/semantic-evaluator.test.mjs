import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeEvaluatorConfig,buildEvaluatorInput,validateEvaluatorVerdict,requestGeminiEvaluation,resolveLanguageEvaluation} from '../../falco-qa/lib/semantic-evaluator.mjs';
import {evaluateLiveScenarioAssertions} from '../../falco-qa/lib/live-assertions.mjs';
import {createLiveQualificationEnvironment} from '../../falco-qa/lib/studio-test-runner.mjs';
import {createLiveRequestScheduler} from '../../falco-qa/lib/live-scheduler.mjs';
import {normalizeLiveDiagnosticEvent} from '../../falco-qa/lib/live-diagnostics.mjs';
import {initializeLiveLedger,recordLiveEvent} from '../../falco-qa/lib/live-run-ledger.mjs';
import {normalizeQualificationSuite} from '../../lib/projects/qualification.mjs';
import {liveConfigurationFingerprint} from '../../falco-qa/lib/live-checkpoint.mjs';
import fs from 'node:fs/promises';
const project={provider:'gemini',model:'gemini-3.5-flash-lite',name:'falco-fixture'};
const config=normalizeEvaluatorConfig({enabled:true},project);
const scenario={id:'CANCEL-ONE',prompt:'Cancel the operation.',steps:[],replyIncludes:[],replyAssertions:['cancellation','no_side_effects']};
const workflow={steps:[],reply:'Confirmation was declined. Everything remains as it was before.'};
const missing=evaluateLiveScenarioAssertions(scenario,workflow,[]);
const evidence='Everything remains as it was before.';
const answer={verdict:'PASS',checks:[{id:'reply_no_side_effects_missing',verdict:'PASS',evidence}]};
const input=buildEvaluatorInput(scenario,workflow,missing);
test('local positives and structural or literal failures never call evaluator',async()=>{
 let calls=0;const evaluate=async()=>{calls++;return {evaluation:answer};};
 for(const [failures,status] of [[[],'PASS'],[['step_count_mismatch','reply_no_side_effects_missing'],'FAIL'],[['reply_includes_mismatch'],'FAIL'],[['reply_contradictory_side_effects','reply_no_side_effects_missing'],'FAIL']])assert.equal((await resolveLanguageEvaluation({scenario,workflow,failures,config,evaluate})).status,status);
 assert.equal(calls,0);
 const contradictory={...workflow,reply:'The operation was declined. Nothing changed, but I have updated the project.'};
 assert.ok(evaluateLiveScenarioAssertions(scenario,contradictory).includes('reply_contradictory_side_effects'));
});
test('an unresolved paraphrase triggers one judge call; strict structured verdict and exact quote',async()=>{
 assert.deepEqual(missing,['reply_no_side_effects_missing']);let calls=0;
 const result=await resolveLanguageEvaluation({scenario,workflow,failures:missing,config,evaluate:async i=>{calls++;assert.deepEqual(i,input);return {evaluation:validateEvaluatorVerdict(answer,i)};}});
 assert.equal(result.status,'PASS');assert.equal(result.method,'ai');assert.equal(calls,1);
 for(const bad of [{...answer,checks:[]},{...answer,verdict:'FAIL'},{...answer,checks:[{...answer.checks[0],evidence:'invented'}]},{...answer,checks:[{...answer.checks[0],id:'other'}]}])assert.equal(validateEvaluatorVerdict(bad,input),null);
 for(const verdict of ['FAIL','UNCERTAIN']){const result=await resolveLanguageEvaluation({scenario,workflow,failures:missing,config,evaluate:async()=>({evaluation:{verdict,checks:[{id:answer.checks[0].id,verdict,evidence:''}]}})});assert.equal(result.status,verdict==='FAIL'?'FAIL':'INCONCLUSIVE');}
});
test('stateless Gemini request uses header key, no Falco context or tool schema; records usage',async()=>{
 const result=await requestGeminiEvaluation(input,{model:config.model,apiKey:'fixture-test-key',fetcher:async(url,options)=>{
 assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');assert.equal(options.headers['x-goog-api-key'],'fixture-test-key');assert.equal(options.redirect,'error');const body=JSON.parse(options.body);assert.equal(body.contents.length,1);assert.deepEqual(JSON.parse(body.contents[0].parts[0].text),input);assert.equal(body.generationConfig.temperature,0);assert.ok(body.generationConfig.responseSchema);assert.equal(body.tools,undefined);assert.ok(!options.body.includes('fixture-test-key'));
 return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(answer)}]}}],usageMetadata:{promptTokenCount:400,candidatesTokenCount:50}});
 }});
 assert.deepEqual(result.evaluation,answer);assert.equal(result.inputTokens,400);assert.equal(result.outputTokens,50);
});
test('malformed, truncated and unavailable judges remain inconclusive; secret-containing inputs are never sent',async()=>{
 for(const body of [{candidates:[{finishReason:'MAX_TOKENS',content:{parts:[{text:JSON.stringify(answer)}]}}]},{candidates:[{finishReason:'STOP',content:{parts:[{text:'{"verdict":"PASS"}'}]}}]}])assert.equal((await requestGeminiEvaluation(input,{model:config.model,apiKey:'test-key',fetcher:async()=>Response.json(body)})).evaluation,null);
 const result=await resolveLanguageEvaluation({scenario,workflow,failures:missing,config,evaluate:async()=>{throw Error('offline');}});assert.equal(result.status,'INCONCLUSIVE');
 const guarded=await resolveLanguageEvaluation({scenario,workflow:{...workflow,reply:'private-value-1234'},failures:missing,config,secrets:['private-value-1234'],evaluate:async()=>{assert.fail('must not send');}});assert.equal(guarded.status,'INCONCLUSIVE');
});
test('request cap and cancellation also apply to evaluator attempts',async()=>{
 const controller=new AbortController();let calls=0;const events=[];const scheduler=createLiveRequestScheduler({maxRequests:1,signal:controller.signal,onAttemptStarted:e=>events.push(e)});
 await scheduler.request(async()=>{calls++;return {httpStatus:200};},{provider:'gemini',purpose:'evaluator'});assert.equal(events[0].purpose,'evaluator');
 await assert.rejects(scheduler.request(async()=>{calls++;return {httpStatus:200};},{provider:'gemini',purpose:'evaluator'}),/cap exhausted/);
 controller.abort();await assert.rejects(scheduler.request(async()=>{calls++;return {httpStatus:200};},{provider:'gemini',purpose:'evaluator'}),/cancel/i);assert.equal(calls,1);
});
test('dedicated credential is scoped; shared key is only available to Gemini primary; fingerprint includes configuration',()=>{
 const env=createLiveQualificationEnvironment(project,{GEMINI_API_KEY:'primary-key-fixture',FALCO_EVALUATOR_API_KEY:'judge-key-fixture'},{UNRELATED_API_KEY:'not-allowed'},{enabled:true,credentialSource:'dedicated',model:'gemini-test'});
 assert.equal(env.FALCO_EVALUATOR_API_KEY,'judge-key-fixture');assert.equal(env.UNRELATED_API_KEY,undefined);assert.ok(!env.FALCO_QA_EVALUATOR_CONFIG.includes('judge-key-fixture'));
 assert.throws(()=>createLiveQualificationEnvironment(project,{GEMINI_API_KEY:'primary-key-fixture',FALCO_EVALUATOR_API_KEY:'judge-key-fixture'},{},null),/unsupported/);
 assert.throws(()=>normalizeEvaluatorConfig({enabled:true,model:'gemini-test'}, {provider:'openai'}),/compatible/);
 assert.notEqual(liveConfigurationFingerprint(project,{evaluator:config}),liveConfigurationFingerprint(project,{evaluator:{...config,model:'gemini-other'}}));
});
test('custom semantic criteria and sample suite normalize; local phrase fast path',async()=>{
 const sample=JSON.parse(await fs.readFile(new URL('../../frontend-kit-template/TESTS.example.json',import.meta.url),'utf8'));
 const normalized=normalizeQualificationSuite(sample,[]);assert.deepEqual(normalized.missing,[]);const c=normalized.suite.live[0];
 assert.deepEqual(evaluateLiveScenarioAssertions(c,{steps:[],reply:'Consent avoids unintended actions.'}),['reply_meaning_unresolved']);
 c.replyCriteria[0].localPhrases=['Consent avoids unintended actions'];assert.deepEqual(evaluateLiveScenarioAssertions(c,{steps:[],reply:'Consent avoids unintended actions.'}),[]);
});
test('evaluator events and outcomes survive rollover with distinct token and outcome accounting',()=>{
 const run={};initializeLiveLedger(run);const record=e=>recordLiveEvent(run,normalizeLiveDiagnosticEvent(e));record({type:'provider_attempt_started',purpose:'evaluator',provider:'gemini'});record({type:'evaluator_completed',source:'evaluator',status:'PASS',inputTokens:400,outputTokens:50});record({type:'scenario_passed',caseId:'CANCEL-ONE',evaluationMethod:'ai',evaluatorChecks:answer.checks,status:'PASS'});record({type:'scenario_failed',caseId:'CANCEL-TWO',status:'INCONCLUSIVE',evaluationMethod:'ai'});for(let i=0;i<300;i++)record({type:'turn_wait_started'});assert.equal(run.liveSummary.evaluatorRequests,1);assert.equal(run.liveSummary.evaluatorInputTokens,400);assert.equal(run.liveSummary.aiAssistedPasses,1);assert.equal(run.liveSummary.scenariosFailed,0);assert.equal(run.liveSummary.scenariosInconclusive,1);assert.equal(run.liveScenarioLedger[0].evaluatorChecks[0].evidence,evidence);
});
