import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {buildStudioTestTask,testEnvironment,sanitizeTestOutput,normalizeTestDirectory,liveCredentialRequirements,createLiveQualificationEnvironment} from '../../falco-qa/lib/studio-test-runner.mjs';
import {formatTapResult,parseTapFailures,tapSummary} from '../../falco-qa/lib/tap-diagnostics.mjs';

async function fixture(t){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-studio-runner-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  for(const directory of ['tests/providers','tests/runtime']){
    await fs.mkdir(path.join(root,directory),{recursive:true});
    await fs.writeFile(path.join(root,directory,'example.test.mjs'),'');
  }
  return root;
}
const project={folder:'falco-demo',name:'falco-demo'};

test('test directory normalization accepts Windows and POSIX separators but emits canonical POSIX paths',()=>{
  assert.equal(normalizeTestDirectory(String.raw`tests\providers`),'tests/providers');
  assert.equal(normalizeTestDirectory('tests/providers'),'tests/providers');
  assert.equal(normalizeTestDirectory(String.raw`\tests\providers`),'tests/providers');
});


test('Studio runner exposes only the allowlisted provider/runtime/qualification tasks',async t=>{
  const root=await fixture(t);
  const providers=await buildStudioTestTask({task:'providers',folder:project.folder,project,root});
  assert.equal(providers.envMode,'minimal');
  assert.deepEqual(providers.args.slice(-1),['tests/providers/example.test.mjs']);
  const runtime=await buildStudioTestTask({task:'runtime',folder:project.folder,project,root});
  assert.deepEqual(runtime.args.slice(-1),['tests/runtime/example.test.mjs']);
  const regression=await buildStudioTestTask({task:'regression',folder:project.folder,project,root});
  assert.equal(regression.label,'Full local regression');
  assert.ok(regression.args.includes('tests/providers/example.test.mjs'));
  assert.ok(regression.args.includes('tests/runtime/example.test.mjs'));
  assert.ok(regression.args.filter(arg => typeof arg === 'string' && arg.startsWith('tests/')).every(arg => !arg.includes('\\')),
    'Studio runner must expose canonical forward-slash test paths on every operating system');
  const technical=await buildStudioTestTask({task:'technical',folder:project.folder,project,root});
  assert.equal(technical.args.at(-2),'technical');
  await assert.rejects(buildStudioTestTask({task:'powershell',folder:project.folder,project,root}),/Unsupported/);
});

test('live AI runner requires exact Worker name and bounded explicit request cap',async t=>{
  const root=await fixture(t);
  await assert.rejects(buildStudioTestTask({task:'live',folder:project.folder,project,root,confirmName:'wrong',maxChatRequests:20}),/exact Worker name/);
  await assert.rejects(buildStudioTestTask({task:'live',folder:project.folder,project,root,confirmName:project.name,maxChatRequests:501}),/attempt cap/);
  const plan=await buildStudioTestTask({task:'live',folder:project.folder,project,root,confirmName:project.name,maxProviderRequests:20});
  const legacyPlan=await buildStudioTestTask({task:'live',folder:project.folder,project,root,confirmName:project.name,maxChatRequests:20});
  assert.equal(legacyPlan.maxProviderRequests,20);
  assert.equal(plan.envMode,'scoped-live');assert.deepEqual(plan.args.slice(-7),['20','5000','1000','1000','true','3','fresh']);
  assert.equal(plan.maxProviderRequests,20);assert.equal(plan.scenarioDelayMs,5000);assert.equal(plan.turnDelayMs,1000);assert.equal(plan.fallbackDelayMs,1000);
  assert.equal(plan.adaptiveQuotaHandling,true);assert.equal(plan.maxRateLimitRetries,3);assert.ok(plan.timeoutMs>600000);
  const resumed=await buildStudioTestTask({task:'live',folder:project.folder,project,root,confirmName:project.name,maxProviderRequests:40,scenarioDelayMs:120000,turnDelayMs:5000,fallbackDelayMs:0,adaptiveQuotaHandling:false,maxRateLimitRetries:2,resumeLive:true});
  assert.deepEqual(resumed.args.slice(-7),['40','120000','5000','0','false','2','resume']);
  await assert.rejects(buildStudioTestTask({task:'live',folder:project.folder,project,root,confirmName:project.name,maxProviderRequests:20,scenarioDelayMs:700000}),/0 and 600 seconds/);
  await assert.rejects(buildStudioTestTask({task:'live',folder:project.folder,project,root,confirmName:project.name,maxProviderRequests:20,turnDelayMs:6000}),/1 and 5 seconds/);
  await assert.rejects(buildStudioTestTask({task:'live',folder:project.folder,project,root,confirmName:project.name,maxProviderRequests:20,maxRateLimitRetries:6}),/0 and 5/);
});

test('Live AI credential status reveals availability only and supports primary plus configured fallback',()=>{
  const candidate={...project,provider:'anthropic',model:'claude-test',fallbackEnabled:true,fallbackProvider:'gemini',fallbackModel:'gemini-test'};
  const status=liveCredentialRequirements(candidate,{ANTHROPIC_API_KEY:'primary-secret-value'});
  assert.deepEqual(status.primary,{binding:'ANTHROPIC_API_KEY',configured:true});
  assert.equal(status.fallback.length,1);
  assert.deepEqual(status.fallback[0],{binding:'FALLBACK_API_KEY',provider:'gemini',model:'gemini-test',configured:false});
  assert.equal(JSON.stringify(status).includes('primary-secret-value'),false);
});

test('Live AI child environment contains only OS allowlist and the selected provider credentials',()=>{
  const candidate={...project,provider:'anthropic',model:'claude-test',fallbackEnabled:true,fallbackProvider:'gemini',fallbackModel:'gemini-test'};
  const primary='primary-live-key-123456',fallback='fallback-live-key-123456';
  const env=createLiveQualificationEnvironment(candidate,{ANTHROPIC_API_KEY:primary,FALLBACK_API_KEY:fallback},{
    PATH:'/usr/bin',TEMP:'/tmp',CLOUDFLARE_API_TOKEN:'cloudflare-private-token',OPENAI_API_KEY:'unrelated-provider-key',FALCO_LOCAL_TOKEN:'studio-session-secret',NODE_OPTIONS:'--require ./unexpected.js'
  });
  assert.equal(env.ANTHROPIC_API_KEY,primary);
  assert.equal(env.FALLBACK_API_KEY,fallback);
  assert.equal(env.PATH,'/usr/bin');
  assert.equal(env.TEMP,'/tmp');
  for(const key of ['CLOUDFLARE_API_TOKEN','OPENAI_API_KEY','FALCO_LOCAL_TOKEN','NODE_OPTIONS','FALCO_PROVIDER_API_KEY'])assert.equal(env[key],undefined);
});

test('Live AI credentials reuse process values and legacy aliases without exposing them in status',()=>{
  const candidate={...project,provider:'gemini',model:'gemini-test',fallbackEnabled:true,fallbackProvider:'openai',fallbackModel:'gpt-test'};
  const source={GEMINI_API_KEY:'primary-process-key-123',FALCO_FALLBACK_API_KEY:'legacy-fallback-key-123'};
  const status=liveCredentialRequirements(candidate,source);
  assert.equal(status.primary.configured,true);
  assert.equal(status.fallback[0].configured,true);
  const env=createLiveQualificationEnvironment(candidate,{},source);
  assert.equal(env.GEMINI_API_KEY,source.GEMINI_API_KEY);
  assert.equal(env.FALLBACK_API_KEY,source.FALCO_FALLBACK_API_KEY);
  assert.equal(env.FALCO_FALLBACK_API_KEY,undefined);
});

test('Live AI credential environment supports ordered fallback-chain bindings independently',()=>{
  const candidate={...project,provider:'gemini',model:'gemini-primary',fallbackEnabled:true,fallbackChain:[
    {provider:'openai',model:'gpt-fallback',secretBinding:'FALCO_FALLBACK_1_API_KEY',onRateLimit:false},
    {provider:'anthropic',model:'claude-fallback',secretBinding:'FALCO_FALLBACK_2_API_KEY',onRateLimit:true},
  ]};
  const one='ordered-fallback-one-123',two='ordered-fallback-two-456';
  const status=liveCredentialRequirements(candidate,{});
  assert.deepEqual(status.fallback.map(entry=>entry.binding),['FALCO_FALLBACK_1_API_KEY','FALCO_FALLBACK_2_API_KEY']);
  const env=createLiveQualificationEnvironment(candidate,{GEMINI_API_KEY:'primary-gemini-key-123',FALCO_FALLBACK_1_API_KEY:one,FALCO_FALLBACK_2_API_KEY:two},{});
  assert.equal(env.GEMINI_API_KEY,'primary-gemini-key-123');
  assert.equal(env.FALCO_FALLBACK_1_API_KEY,one);
  assert.equal(env.FALCO_FALLBACK_2_API_KEY,two);
  assert.equal(env.FALLBACK_API_KEY,undefined);
});

test('Live AI credential preflight rejects missing, malformed and unrequested credentials before spawning',()=>{
  const candidate={...project,provider:'openai',model:'gpt-test'};
  assert.throws(()=>createLiveQualificationEnvironment(candidate,{},{}),/Missing required Live AI credentials: OPENAI_API_KEY/);
  assert.throws(()=>createLiveQualificationEnvironment(candidate,{OPENAI_API_KEY:'short'},{}),/is invalid/);
  assert.throws(()=>createLiveQualificationEnvironment(candidate,{OPENAI_API_KEY:'valid-primary-key',CLOUDFLARE_API_TOKEN:'not-allowed'},{}),/unsupported provider credential field/);
});

test('Studio runner rejects traversal and does not inherit provider credentials for local tests',async t=>{
  const root=await fixture(t);
  await assert.rejects(buildStudioTestTask({task:'providers',folder:'../secret',project:{...project,folder:'../secret'},root}),/valid local Falco/);
  const env=testEnvironment({PATH:'/bin',GEMINI_API_KEY:'private-provider-key',FALCO_LOCAL_TOKEN:'private-local-token',TEMP:'/tmp'});
  assert.deepEqual(env,{PATH:'/bin',TEMP:'/tmp'});
});

test('TAP diagnostics identify the failed test and assertion without returning unrelated tests',()=>{
  const tap=`TAP version 13\n# Subtest: secret file permissions are private\nnot ok 2 - secret file permissions are private\n  ---\n  error: |\n    Expected values to be strictly equal:\n    420 !== 384\n  code: ERR_ASSERTION\n  ...\n1..2\n# tests 2\n# pass 1\n# fail 1\n`;
  const failures=parseTapFailures(tap);
  assert.equal(failures.length,1);
  assert.equal(failures[0].name,'secret file permissions are private');
  assert.match(failures[0].diagnostic,/420 !== 384/);
  assert.deepEqual(tapSummary(tap),{total:2,passed:1,failed:1,skipped:-1,cancelled:-1});
});

test('default TAP presentation shows suite totals and failures only while retaining the full-log reference',()=>{
  const tap=`TAP version 13\n# Subtest: passing test should stay hidden\nok 1 - passing test should stay hidden\n# Subtest: useful failure\nnot ok 2 - useful failure\n  ---\n  location: file.test.mjs:4:1\n  error: Expected true to be false\n  code: ERR_ASSERTION\n  ...\n1..2\n# tests 2\n# pass 1\n# fail 1\n# skipped 0\n# cancelled 0\n`;
  const output=formatTapResult(tap,{label:'Full local regression',status:'failed',durationMs:1250,logFile:'.falco-operations/run.tap'});
  assert.match(output,/Tests: 2 · Passed: 1 · Failed: 1/);
  assert.match(output,/\[2\] useful failure/);
  assert.match(output,/ERR_ASSERTION/);
  assert.match(output,/Full TAP log saved: \.falco-operations\/run\.tap/);
  assert.doesNotMatch(output,/passing test should stay hidden|ok 1 -/);
});

test('test output redacts environment secrets before it is returned to the UI',()=>{
  const output=sanitizeTestOutput('Authorization: Bearer abc123456789\nGEMINI_API_KEY=very-private-value',{GEMINI_API_KEY:'very-private-value'});
  assert.doesNotMatch(output,/abc123456789|very-private-value/);
  assert.match(output,/REDACTED/);
});
