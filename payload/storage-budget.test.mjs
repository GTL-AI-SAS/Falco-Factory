import test from 'node:test';
import assert from 'node:assert/strict';
import {contentUsage,assertContentBudget,normalizeActions,MAX_ACTION_BYTES,MAX_ACTIONS,needsExpandedKvRuntime,needsExpandedActionRuntime} from '../templates/worker/src/action-contract.mjs';
import {loadBusinessKnowledge,KnowledgeUnavailableError} from '../templates/worker/src/knowledge-store.mjs';
import {parseBundleBytes,verifyBundle,MAX_WORKER_BUNDLE_BYTES} from '../lib/bundle-preflight.mjs';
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
test('storage and estimated token warnings use independent thresholds',()=>{
  assert.equal(contentUsage('embedded',{faq:'x'.repeat(204799)}).contentWarning,false);
  assert.equal(contentUsage('embedded',{faq:'x'.repeat(204800)}).contentWarning,true);
  assert.equal(contentUsage('embedded',{faq:'x'.repeat(32000)}).tokenWarning,'elevated');
  assert.equal(contentUsage('embedded',{faq:'x'.repeat(64000)}).tokenWarning,'high');
  assert.equal(contentUsage('embedded',{faq:'x'.repeat(64000)}).contentWarning,false);
  assert.equal(contentUsage('embedded',{actions:normalizeActions(actions(2))}).actionCount,2);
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
  assert.equal(await readFile(new URL('../templates/worker/src/action-contract.mjs',import.meta.url),'utf8'),await readFile(new URL('../frontend-kit-template/actions/action-contract.js',import.meta.url),'utf8'));
});
test('Wrangler preflight parses only uncompressed upload size and fails closed',async()=>{
  assert.ok(parseBundleBytes('Total Upload: 256.00 KiB / gzip: 5.00 KiB')>=262144);
  assert.throws(()=>parseBundleBytes('gzip: 5 KiB'),/Total Upload/);
  let called=false;
  const size=await verifyBundle({output:process.cwd()},{wrangler:async(args)=>{called=true;assert.ok(args.includes('--dry-run'));return {code:0,stdout:'Total Upload: 256.00 KiB / gzip: 5.00 KiB',stderr:''};}});
  assert.ok(called&&size<MAX_WORKER_BUNDLE_BYTES);
  await assert.rejects(verifyBundle({output:process.cwd()},{wrangler:async()=>({code:0,stdout:'Total Upload: 65.00 MiB / gzip: 1.00 MiB',stderr:''})}),/64 MiB/);
});

test('expanded KV publication refuses to write anything until a live runtime check succeeds',async t=>{
  const {mkdtemp,writeFile,rm}=await import('node:fs/promises');
  const {default:os}=await import('node:os');
  const {default:path}=await import('node:path');
  const {publishKv}=await import('../lib/knowledge-kv.mjs');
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
test('both Studio budget panels have all required elements and render warning transitions',async()=>{
  const {runInNewContext}=await import('node:vm');
  const html=await readFile(new URL('../ui/index.html',import.meta.url),'utf8');
  const app=await readFile(new URL('../ui/app.js',import.meta.url),'utf8');
  const helper=app.slice(app.indexOf('  function editorBudget('),app.indexOf('  function updateSummary()'));
  assert.ok(helper.includes('renderContentBudget'));
  const nodes=new Map();
  function node(id){if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',hidden:true,dataset:{},classList:{toggle(){}}});return nodes.get(id);}
  for(const id of ['createContentBudget','manageContentBudget']){
    assert.match(html,new RegExp(`id="${id}"`));
    const block=html.slice(html.indexOf(`id="${id}"`),html.indexOf('</section>',html.indexOf(`id="${id}"`)));
    const names=['shared','action','tokens','actionMeter','storageWarning','actionWarning','tokenWarning'];
    for(const name of names)assert.ok(block.includes(`data-budget="${name}"`),`${id} missing ${name}`);
    node(id).querySelector=selector=>node(id+':'+selector);
  }
  const ctx={contentUsage,MAX_ACTIONS,$:node,readActionEditor:id=>normalizeActions(JSON.parse(node(id).value||'[]'))};
  runInNewContext(helper,ctx);
  node('instructions').value='x'.repeat(2000);node('faq').value='x'.repeat(203000);
  assert.equal(ctx.renderContentBudget('create','embedded'),false);
  assert.equal(node('createContentBudget:[data-budget="storageWarning"]').hidden,false);
  assert.equal(node('createContentBudget:[data-budget="tokenWarning"]').hidden,false);
  assert.match(node('faqSize').textContent,/254\.0 KB available/);
  node('faq').value='x'.repeat(254001);assert.equal(ctx.renderContentBudget('create','embedded'),true);
  node('manageFaq').value='x'.repeat(400000);node('manageInstructions').value='x'.repeat(100000);
  assert.equal(ctx.renderContentBudget('manage','kv'),false);
  assert.equal(node('manageContentBudget:[data-budget="storageWarning"]').hidden,true);
  assert.equal(node('manageContentBudget:[data-budget="tokenWarning"]').hidden,false);
  node('manageActions').value='bad JSON';assert.equal(ctx.renderContentBudget('manage','kv'),true);
});
