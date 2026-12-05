import test from 'node:test';
import assert from 'node:assert/strict';
import {contentUsage,assertContentBudget,normalizeActions,estimateTokens,MAX_ACTION_BYTES,MAX_ACTIONS,needsExpandedKvRuntime,needsExpandedActionRuntime} from '../../frontend-kit-template/actions/action-contract.js';
import {loadBusinessKnowledge,KnowledgeUnavailableError} from '../../templates/worker/src/knowledge-store.mjs';
import {parseBundleBytes,verifyBundle,MAX_WORKER_BUNDLE_BYTES} from '../../lib/runtime/bundle-preflight.mjs';
import {readFile} from 'node:fs/promises';

const actions = n => Array.from({length:n},(_,i)=>({id:`demo.a${i}`,description:'Read record',parameters:{}}));
test('shared Embedded capacity is dynamically allocated with exact UTF-8 boundaries',()=>{
  const u=assertContentBudget('embedded',{instructions:'i'.repeat(2000),faq:'f'.repeat(254000)});
  assert.equal(u.used,256000);assert.equal(u.faqLimit,254000);assert.equal(u.remaining,0);
  assert.throws(()=>assertContentBudget('embedded',{instructions:'i'.repeat(2000),faq:'f'.repeat(254001)}),/Shared Embedded/);
  assert.equal(contentUsage('embedded',{faq:'é🙂'}).used,6);
  assert.throws(()=>assertContentBudget('embedded',{instructions:'\0',faq:''}),/null bytes/);
});
test('KV counts serialized bytes including escapes and revision metadata',()=>{
  const empty=contentUsage('kv',{});
  const faq='f'.repeat(1000000-empty.overhead-2), instructions='é';
  const u=assertContentBudget('kv',{faq,instructions});
  assert.equal(u.used,1000000);
  assert.equal(u.used,new TextEncoder().encode(JSON.stringify({version:1,instructions,faq,revision:'0'.repeat(64)})).length);
  assert.equal(contentUsage('kv',{faq:'"\n\\'}).faqAllocated,6);
  assert.throws(()=>assertContentBudget('kv',{faq:faq+'x',instructions}),/Shared KV/);
});
test('live token estimates are script-aware and no longer use arbitrary fixed warning thresholds',()=>{
  assert.equal(estimateTokens('hello world'),2);
  assert.equal(estimateTokens('one two three'),3);
  assert.equal(estimateTokens('你好'),2);
  assert.ok(contentUsage('embedded',{faq:'A detailed customer policy with dates and numbers 123456789'}).approximateTokens>0);
  assert.equal(Object.hasOwn(contentUsage('embedded',{faq:'x'}),'tokenWarning'),false);
});
test('32 actions permitted if normalized binding fits 4.8 KB; pretty formatting is not billed as binding size',()=>{
  assert.equal(MAX_ACTIONS,32);assert.equal(MAX_ACTION_BYTES,4800);
  assert.equal(normalizeActions(actions(32)).length,32);
  assert.throws(()=>normalizeActions(actions(33)),/32 entries/);
  assert.throws(()=>normalizeActions(actions(32).map(a=>({...a,description:'x'.repeat(240)}))),/4.8 KB/);
  const a=actions(32), formatted=JSON.stringify(a,null,32)+' '.repeat(5000);
  assert.deepEqual(normalizeActions(formatted),normalizeActions(a));
  assert.equal(needsExpandedActionRuntime(a),true);
  assert.equal(needsExpandedActionRuntime(actions(8)),false);
  assert.equal(needsExpandedKvRuntime({faq:'f'.repeat(96001),instructions:''}),true);
});
test('worker KV runtime accepts expanded shared content and rejects oversized envelopes',async()=>{
  const get=payload=>loadBusinessKnowledge({KNOWLEDGE_MODE:'kv',FALCO_KNOWLEDGE:{get:async()=>payload}});
  const faq='x'.repeat(400000),instructions='i'.repeat(30000);
  assert.deepEqual(await get({version:1,faq,instructions}),{faq,instructions});
  await assert.rejects(get({version:1,faq:'x'.repeat(1000000),instructions:''}),KnowledgeUnavailableError);
});
test('browser and Worker action contract stay byte-identical',async()=>{
  assert.equal(await readFile(new URL('../../templates/worker/src/action-contract.mjs',import.meta.url),'utf8'),await readFile(new URL('../../frontend-kit-template/actions/action-contract.js',import.meta.url),'utf8'));
});
test('Wrangler preflight parses only uncompressed upload size and fails closed',async()=>{
  assert.ok(parseBundleBytes('Total Upload: 256.00 KiB / gzip: 5.00 KiB')>=262144);
  assert.throws(()=>parseBundleBytes('gzip: 5 KiB'),/Total Upload/);
  let called=false;
  const size=await verifyBundle({output:process.cwd()},{wrangler:async(args)=>{called=true;assert.ok(args.includes('--dry-run'));return {code:0,stdout:'Total Upload: 256.00 KiB / gzip: 5.00 KiB',stderr:''};}});
  assert.ok(called&&size<MAX_WORKER_BUNDLE_BYTES);
  await assert.rejects(verifyBundle({output:process.cwd()},{wrangler:async()=>({code:0,stdout:'Total Upload: 65.00 MiB / gzip: 1.00 MiB',stderr:''})}),/64 MiB/);
});

test('Wrangler dry-run failure retains bounded stdout/stderr diagnostics with credential redaction',async()=>{
  const privateToken='sk-proj-THIS_IS_A_PRIVATE_TEST_TOKEN_123456789';
  await assert.rejects(verifyBundle({output:process.cwd(),accountId:'a'.repeat(32)},{wrangler:async(args,options)=>{
    assert.ok(args.includes('--dry-run'));
    assert.equal(options.cwd,process.cwd());
    return {code:1,stdout:'wrangler bundling falco-test\nGEMINI_API_KEY='+privateToken,stderr:'Error: Cannot find module ./src/missing.mjs\nAuthorization: Bearer abcdefghijklmnopqrstuvwxyz123456'};
  }}),error=>{
    assert.equal(error.code,'wrangler_dry_run_failed');
    assert.match(error.message,/No deployment was performed/);
    assert.equal(error.diagnostics.tool,'Wrangler');
    assert.equal(error.diagnostics.stage,'bundle-preflight');
    assert.equal(error.diagnostics.exitCode,1);
    assert.match(error.diagnostics.stdout,/wrangler bundling falco-test/);
    assert.match(error.diagnostics.stderr,/Cannot find module/);
    const output=JSON.stringify(error.diagnostics);
    assert.ok(!output.includes(privateToken));
    assert.ok(!output.includes('abcdefghijklmnopqrstuvwxyz123456'));
    assert.ok(output.includes('[REDACTED]'));
    return true;
  });
});

test('expanded KV publication refuses to write anything until a live runtime check succeeds',async t=>{
  const {mkdtemp,writeFile,rm}=await import('node:fs/promises');
  const {default:os}=await import('node:os');
  const {default:path}=await import('node:path');
  const {publishKv}=await import('../../lib/runtime/knowledge-kv.mjs');
  const output=await mkdtemp(path.join(os.tmpdir(),'falco-expanded-kv-'));
  t.after(()=>rm(output,{recursive:true,force:true}));
  const project={name:'falco-expanded-kv',output,accountId:'a'.repeat(32),faq:'f'.repeat(150000),instructions:'i'.repeat(40000)};
  await writeFile(path.join(output,'wrangler.json'),JSON.stringify({name:project.name,account_id:project.accountId,kv_namespaces:[{binding:'FALCO_KNOWLEDGE',id:'b'.repeat(32)}]}));
  const stored=new Map();let writes=0,verified=false;
  const wrangler=async args=>{
    const [,,command,key]=args;
    if(command==='get')return {code:0,stdout:stored.get(key)??'Value not found',stderr:''};
    assert.equal(command,'put');assert.equal(verified,true);writes++;
    stored.set(key,await readFile(args[args.indexOf('--path')+1],'utf8'));
    return {code:0,stdout:'ok',stderr:''};
  };
  await assert.rejects(publishKv(project,{wrangler}),/verified live Falco/);assert.equal(writes,0);
  await assert.rejects(publishKv(project,{wrangler,verifyExpandedRuntime:async()=>{throw Error('old live runtime');}}),/old live runtime/);assert.equal(writes,0);
  const result=await publishKv(project,{wrangler,verifyExpandedRuntime:async()=>{verified=true;}});
  assert.equal(writes,2);assert.equal(JSON.parse(stored.get('knowledge:active')).revision,result.revision);
});
test('both Studio budget panels expose token composition and model-context meters',async()=>{
  const html=await readFile(new URL('../../ui/index.html',import.meta.url),'utf8');
  const app=await readFile(new URL('../../ui/app.js',import.meta.url),'utf8');
  for(const id of ['createContentBudget','manageContentBudget']){
    const start=html.indexOf(`id="${id}"`);
    assert.ok(start>=0,`missing ${id}`);
    const block=html.slice(start,html.indexOf('</section>',start));
    for(const name of ['tokens','tokenSource','tokenContext','baseSegment','instructionsSegment','faqSegment','actionsSegment','baseTokens','tokenContextPanel','tokenMeter','tokenFill','measureButton','tokenStatus','tokenWarning']) assert.ok(block.includes(`data-budget="${name}"`),`${id} missing ${name}`);
  }
  assert.match(app,/api\('\/api\/provider-token-count'/);
  assert.match(app,/sounds\.play\('storage80'\)/);
  assert.match(app,/sounds\.play\('storage100'\)/);
  assert.match(app,/sounds\.play\('tokens80'\)/);
  assert.match(app,/sounds\.play\('tokens100'\)/);
});
