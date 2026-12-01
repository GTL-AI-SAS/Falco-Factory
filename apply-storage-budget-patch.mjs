import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

// Source-aware, local-only patch. Prepare every replacement before touching the checkout.
const root = path.resolve(process.argv.find(arg=>arg.startsWith('--root='))?.slice(7) || process.cwd());
const checkOnly = process.argv.includes('--check');
const payloadRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), 'payload');
const payload = name => fs.readFile(path.join(payloadRoot,name),'utf8');
const original = new Map(), pending = new Map();
const normalize = s => s.replace(/\r\n/g,'\n');
const digest = s => createHash('sha256').update(normalize(s)).digest('hex');
const gitBlob = s => { const b=Buffer.from(normalize(s));return createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex'); };
async function read(file) {
  if (pending.has(file)) return pending.get(file);
  const target=path.join(root,file), stat=await fs.lstat(target);
  if (!stat.isFile() || stat.isSymbolicLink()) throw Error('Not a regular source file: '+file);
  const value=normalize(await fs.readFile(target,'utf8'));original.set(file,value);return value;
}
async function modify(file, fn) { const before=await read(file);const after=fn(before);if (after!==before)pending.set(file,after); }
function one(s, old, next, label='source anchor') {
  const index=s.indexOf(old);
  if(index<0 || s.indexOf(old,index+old.length)>=0) throw Error(`Missing or ambiguous ${label}: ${old.slice(0,120)}`);
  return s.slice(0,index)+next+s.slice(index+old.length);
}
function rx(s, pattern, next, label='source anchor') {
  const found=[...s.matchAll(new RegExp(pattern.source,pattern.flags.includes('g')?pattern.flags:pattern.flags+'g'))];
  if(found.length!==1)throw Error(`Missing or ambiguous ${label}: ${pattern}`);
  return s.replace(pattern,next);
}
async function add(file, source) {
  const target=path.join(root,file);
  if(await fs.lstat(target).catch(e=>e.code==='ENOENT'?null:Promise.reject(e)))throw Error(`Refusing to overwrite new-file target ${file}`);
  pending.set(file,source);
}
const VERSION='1.10.0';
const runtimePaths=['templates/worker/src/index.mjs','templates/worker/src/knowledge-store.mjs','templates/worker/src/action-contract.mjs'];
const supportedRuntimeBlobs=[
  new Set(['3b6b00205dbbd11c02d05b084bfc207fc50b85e8']),
  new Set(['670f6286f35fb720c381d11ccda0e55dbf792f6c']),
  new Set(['cd56f6ef55e369df7299c11703e78b6a48242540'])
];
async function prepare() {
  const pkg=JSON.parse(await read('package.json'));
  if(pkg.name!=='@gtl-ai/falco-factory')throw Error('Run this patch from your Falco Factory repository root.');
  if(pkg.version===VERSION) { console.log('Already at 1.10.0; no files modified.'); return false; }
  if(!['1.9.2','1.9.3'].includes(pkg.version))throw Error(`Unsupported baseline ${pkg.version}. Requires Falco Factory v1.9.2 or v1.9.3.`);
  const oldRuntime=await Promise.all(runtimePaths.map(read));
  for(let i=0;i<runtimePaths.length;i++) if(!supportedRuntimeBlobs[i].has(gitBlob(oldRuntime[i])))throw Error(`Unknown/customized runtime template ${runtimePaths[i]}; refusing to register it as official. Use the original release template or review manually.`);
  const [indexHash,knowledgeHash,contractHash]=oldRuntime.map(digest);
  if(await read('frontend-kit-template/actions/action-contract.js')!==oldRuntime[2])throw Error('Browser and Worker action contract differ. Restore the official matching files before applying this patch.');
  const helper=await payload('budget-exports.txt');
  const contract=one(one(one(one(oldRuntime[2], 'export const MAX_ACTION_BYTES = 3900;', 'export const MAX_ACTION_BYTES = 4800;'),
    'const bytes = value => new TextEncoder().encode(JSON.stringify(value)).byteLength;', 'const bytes = value => new TextEncoder().encode(JSON.stringify(value)).byteLength;\n'+helper),
    "if (new TextEncoder().encode(raw).byteLength > MAX_ACTION_BYTES) invalid('manifest exceeds 3.9 KB.');", "if (utf8Bytes(raw) > MAX_ACTION_INPUT_BYTES) invalid('manifest input exceeds 64 KB before normalization.');"),
    "if (!Array.isArray(raw) || raw.length > 8) invalid('use an array with at most 8 entries.');", "if (!Array.isArray(raw) || raw.length > MAX_ACTIONS) invalid('use an array with at most 32 entries.');")
    .replace("invalid('manifest exceeds 3.9 KB.')","invalid('manifest exceeds 4.8 KB.')");
  pending.set(runtimePaths[2],contract);pending.set('frontend-kit-template/actions/action-contract.js',contract);
  await modify(runtimePaths[1],s=>{
    s=one(s,"import { businessInstructions, faqText } from './business-context.mjs';", "import { businessInstructions, faqText } from './business-context.mjs';\nimport { assertContentBudget } from './action-contract.mjs';");
    s=one(s,"const MAX_FAQ_BYTES = 96000;\nconst MAX_INSTRUCTIONS_BYTES = 24000;\nconst utf8 = value => new TextEncoder().encode(value).byteLength;",'');
    s=one(s,"if (mode === 'embedded') return { instructions: businessInstructions, faq: faqText };", "if (mode === 'embedded') {\n    try { assertContentBudget(mode,{instructions:businessInstructions,faq:faqText}); } catch { throw new KnowledgeUnavailableError(); }\n    return { instructions: businessInstructions, faq: faqText };\n  }");
    return one(s,"if (!data || data.version !== 1 || typeof data.instructions !== 'string' || typeof data.faq !== 'string' ||\n    utf8(data.instructions) > MAX_INSTRUCTIONS_BYTES || utf8(data.faq) > MAX_FAQ_BYTES) throw new KnowledgeUnavailableError();", "if (!data || data.version !== 1 || typeof data.instructions !== 'string' || typeof data.faq !== 'string') throw new KnowledgeUnavailableError();\n  try { assertContentBudget('kv',data); } catch { throw new KnowledgeUnavailableError(); }");
  });
  await modify(runtimePaths[0],s=>rx(s,/const RUNTIME_VERSION = '1\.[89]\.0';/,`const RUNTIME_VERSION = '${VERSION}';`));
  await modify('lib/runtime-manifest.mjs',s=>rx(s,/export const RUNTIME_VERSION = '1\.[89]\.0';/,`export const RUNTIME_VERSION = '${VERSION}';`));
  await modify('lib/runtime-upgrades.mjs',s=>{
    s=one(s,'  "src/index.mjs": [','  "src/index.mjs": [\n    "'+indexHash+'",');
    s=one(s,'  "src/knowledge-store.mjs": [','  "src/knowledge-store.mjs": [\n    "'+knowledgeHash+'",');
    // The old action-contract was official but had no prior-upgrade allowlist entry.
    if(s.includes('  "src/action-contract.mjs": ['))s=one(s,'  "src/action-contract.mjs": [','  "src/action-contract.mjs": [\n    "'+contractHash+'",');
    else s=one(s,'const known = Object.freeze({','const known = Object.freeze({\n  "src/action-contract.mjs": ["'+contractHash+'"],');
    return s;
  });
  await modify('lib/knowledge-kv.mjs',s=>{
    s=one(s,"import { sha256 } from './runtime-manifest.mjs';", "import { sha256 } from './runtime-manifest.mjs';\nimport { CONTENT_LIMITS, assertContentBudget, needsExpandedKvRuntime } from '../templates/worker/src/action-contract.mjs';");
    s=one(s,"export const MAX_FAQ_BYTES = 96000;\nexport const MAX_INSTRUCTIONS_BYTES = 24000;\nexport const limitsForMode = mode => mode === 'kv' ? { faq:MAX_FAQ_BYTES, instructions:MAX_INSTRUCTIONS_BYTES } : { faq:24000, instructions:12000 };", "export const MAX_FAQ_BYTES = CONTENT_LIMITS.kv;\nexport const MAX_INSTRUCTIONS_BYTES = CONTENT_LIMITS.kv;\n// The field ceilings are only preliminary file-read limits; checkKnowledge enforces the shared budget.\nexport const limitsForMode = mode => {const shared = CONTENT_LIMITS[validateMode(mode)];return {faq:shared,instructions:shared,shared};};");
    s=rx(s,/export function checkKnowledge\(mode, \{ faq, instructions \}\) \{[\s\S]*?\n\}/,"export function checkKnowledge(mode, { faq, instructions }) {\n  return assertContentBudget(validateMode(mode), { faq, instructions });\n}");
    return one(s,"  const active = await kv.read(KV_KEY);\n  const baselineFile", "  if (needsExpandedKvRuntime(payload) && options.allowExpandedKnowledge !== true) {\n    if (typeof options.verifyExpandedRuntime !== 'function') throw Error('Expanded KV content requires a verified live Falco 1.10.0 runtime. Upgrade runtime first.');\n    await options.verifyExpandedRuntime();\n  }\n  const active = await kv.read(KV_KEY);\n  const baselineFile");
  });
  await modify('lib/args.mjs',s=>{
    s=rx(s,/export const VERSION = '1\.9\.[23]';/,`export const VERSION = '${VERSION}';`);
    s=one(s,"import { normalizeClientActions } from './client-actions.mjs';", "import { normalizeClientActions } from './client-actions.mjs';\nimport { MAX_ACTION_INPUT_BYTES } from '../templates/worker/src/action-contract.mjs';");
    s=one(s,"readText(opts.actions, cwd, 3900, '--actions')","readText(opts.actions, cwd, MAX_ACTION_INPUT_BYTES, '--actions')");
    return one(s,"return data.toString('utf8');","try { return new TextDecoder('utf-8',{fatal:true}).decode(data); } catch { throw Error(`${flag} must contain valid UTF-8 text.`); }");
  });
  await modify('lib/kv-migration.mjs',s=>{
    s=one(s,"const oldKnowledge = 'b96a1a90f8b61ce951c559325b563bad405644121ce7e8d14c28e75c0694d3be';", `const oldKnowledge = new Set(['b96a1a90f8b61ce951c559325b563bad405644121ce7e8d14c28e75c0694d3be','${knowledgeHash}']);`);
    s=one(s,'[oldV12Hash,oldV13Hash,oldV17Hash].includes(oldHash)',`[oldV12Hash,oldV13Hash,oldV17Hash,'${indexHash}'].includes(oldHash)`);
    s=one(s,'hash(currentStore) !== oldKnowledge','!oldKnowledge.has(hash(currentStore))');
    s=one(s,'hash(old) !== oldKnowledge','!oldKnowledge.has(hash(old))');
    // Migration begins with a live Embedded Worker, so its unused KV namespace can receive expanded data safely.
    return one(s,'await publish(project,{logger,signal});','await publish(project,{logger,signal,allowExpandedKnowledge:true});');
  });
  await add('lib/bundle-preflight.mjs',await payload('bundle-preflight.mjs'));
  await add('lib/expanded-runtime.mjs',`import { smoke } from './smoke.mjs';\nimport { RUNTIME_VERSION } from './runtime-manifest.mjs';\n\nexport async function assertExpandedRuntime(url, project, smokeCheck = smoke) {\n  try { await smokeCheck(new URL(url).origin,{business:project.business,expectedRuntime:RUNTIME_VERSION,chat:false,attempts:2}); }\n  catch { throw Error('Expanded KV content requires the live Falco '+RUNTIME_VERSION+' runtime. Use Upgrade runtime in Manage and verify health before publishing the larger knowledge. No expanded KV value was written.'); }\n}\n`);
  await modify('lib/deploy.mjs',s=>{
    s="import { verifyBundle } from './bundle-preflight.mjs';\nimport { assertExpandedRuntime } from './expanded-runtime.mjs';\n"+s;
    s=one(s,"    if (!exists || c.publishChangedKv) await publishKv(c, { logger, wrangler, signal });", "    // Bundle validation comes before KV publication, after a required namespace is bound.\n    if (wrangler === runWrangler) await verifyBundle(c,{wrangler,signal,logger});\n    if (!exists || c.publishChangedKv) await publishKv(c, { logger, wrangler, signal, allowExpandedKnowledge:!exists,\n      verifyExpandedRuntime:async()=>assertExpandedRuntime(await actualWorkerUrl(c,session,''),c) });");
    return one(s,"  }\n  if (exists) await assertRemote(c, session, { remoteReader });", "  } else if (wrangler === runWrangler) await verifyBundle(c,{wrangler,signal,logger});\n  if (exists) await assertRemote(c, session, { remoteReader });");
  });
  await modify('lib/management.mjs',s=>{
    s="import { contentUsage, needsExpandedKvRuntime } from '../templates/worker/src/action-contract.mjs';\nimport { verifyBundle } from './bundle-preflight.mjs';\n"+s;
    s=rx(s,/export function architecture\(project\) \{[\s\S]*?\n\}/,`export function architecture(project) {
  const usage = contentUsage(project.knowledgeMode,project);
  const embedded = contentUsage('embedded',project);
  return {...usage, approximateContextTokens:usage.approximateTokens,
    kvReadsPerChat:project.knowledgeMode === 'kv' ? 1 : 0,
    recommendation: embedded.used > embedded.limit ? 'Content exceeds the shared Embedded budget. Keep KV or reduce content.'
      : embedded.contentWarning ? 'Content is at least 80% of the shared Embedded budget.' : 'Embedded fits this content. Consider KV for independent knowledge publication.' };
}`);
    s=one(s,"  const result = await withDeploymentSecret(config, apiKey, flags => wrangler(['versions','upload'", "  if (wrangler === runWrangler) await verifyBundle(project,{wrangler,signal});\n  const result = await withDeploymentSecret(config, apiKey, flags => wrangler(['versions','upload'");
    // A native Cloudflare rollback may point to a runtime with the previous KV limits.
    return one(s,"  if (!uuidPattern.test(versionId ?? '')) throw new Error('Invalid Cloudflare version ID.');\n  return withProjectLock", "  if (!uuidPattern.test(versionId ?? '')) throw new Error('Invalid Cloudflare version ID.');\n  if (operation === 'rollback' && project.knowledgeMode === 'kv' && needsExpandedKvRuntime(project)) throw Error('Expanded KV content may be incompatible with older deployment versions. Roll back or reduce KV knowledge before rolling back the Worker runtime.');\n  return withProjectLock");
  });
  await modify('lib/ui-server.mjs',s=>{
    s="import { needsExpandedKvRuntime, needsExpandedActionRuntime } from '../templates/worker/src/action-contract.mjs';\nimport { assertExpandedRuntime } from './expanded-runtime.mjs';\n"+s;
    s=rx(s,/  for \(const \[key, max\] of \[\['faq', c\.knowledgeMode==='kv'\?96000:24000\], \['instructions', c\.knowledgeMode==='kv'\?24000:12000\]\]\) \{[\s\S]*?\n  \}/,"  c.faq = form.faq ?? '';\n  c.instructions = form.instructions ?? '';",'form limits');
    s=s.replaceAll('400000','4_000_000').replaceAll('400 KB maximum','4 MB maximum');
    s=one(s,"        const key = payload.apiKey;", "        // Large KV values must never be published while a legacy runtime is live.\n        const verifyExpandedRuntime = async () => assertExpandedRuntime(await getWorkerFrontendEndpoint(current),current,smokeProject);\n        if (current.knowledgeMode === 'kv' && (preview?.faq.changed || preview?.instructions.changed || operation === 'publish-kv') && needsExpandedKvRuntime(config)) await verifyExpandedRuntime();\n        const key = payload.apiKey;");
    s=one(s,"        runtimePlan ??= actionUpgrade.runtimePlan;", "        runtimePlan ??= actionUpgrade.runtimePlan;\n        if (preview?.actionsChanged && needsExpandedActionRuntime(preview.actions) && !actionUpgrade.upgrade) runtimePlan ??= await planRuntimeUpgrade(current);");
    s=one(s,"            signal, logger: message => emit(job, 'kv', message),\n            ...(operation === 'kv-rollback'", "            signal, logger: message => emit(job, 'kv', message), verifyExpandedRuntime,\n            ...(operation === 'kv-rollback'");
    return s;
  });
  // Increase the one-time legacy history migration input bound so old snapshots are not rejected for size alone.
  await modify('lib/projects.mjs',s=>s.replace('sourceStat.size > 400000','sourceStat.size > 4_000_000'));
  const uiHelper=await payload('budget-ui.txt');
  await modify('ui/app.js',s=>{
    s=one(s,"import { normalizeActions } from './action-contract.js';", "import { normalizeActions, contentUsage, assertContentBudget, CONTENT_LIMITS, MAX_ACTION_INPUT_BYTES, MAX_ACTIONS } from './action-contract.js';");
    s=one(s,'  function updateSummary() {',uiHelper+'\n  function updateSummary() {');
    s=rx(s,/    for \(const \[key, limit\] of \[\['faq',kv\?96000:24000\], \['instructions',kv\?24000:12000\]\]\) \{[\s\S]*?\n    \}/,"    renderContentBudget('create',knowledgeMode());",'create budget counters');
    s=one(s,"    if (!Array.isArray(parsed) || parsed.length > 8) throw Error('Use an array with at most 8 client actions.');\n    if (byteLength(JSON.stringify(parsed)) > 3900) throw Error('Client actions exceed the Cloudflare binding limit (3.9 KB).');", '');
    s=one(s,"    const value = $(id).value.trim() || '[]';\n    let parsed;", "    const value = $(id).value.trim() || '[]';\n    if (byteLength(value) > MAX_ACTION_INPUT_BYTES) throw Error('Actions editor input exceeds 64 KB.');\n    let parsed;");
    s=one(s,"    if (byteLength(d.faq) > (d.knowledgeMode==='kv'?96000:24000) || byteLength(d.instructions) > (d.knowledgeMode==='kv'?24000:12000)) throw new Error('A knowledge document exceeds its size limit.');", "    assertContentBudget(d.knowledgeMode,d);");
    s=rx(s,/    const limits = \[\['manageFaq', managed\?\.knowledgeMode==='kv'\?96000:24000\],\['manageInstructions', managed\?\.knowledgeMode==='kv'\?24000:12000\]\];\n    let invalid = changes.actionsInvalid;\n    for \(const \[id,max\] of limits\) \{[\s\S]*?\n    \}/, "    const budgetInvalid = renderContentBudget('manage',managed?.knowledgeMode ?? 'embedded');\n    let invalid = changes.actionsInvalid || budgetInvalid;",'manage budget counters');
    s=one(s,"const root=$('visualActionRows');if(root.children.length>=8)return;", "const root=$('visualActionRows');if(root.children.length>=MAX_ACTIONS)return;");
    s=one(s,"      const mode = target === 'manage' ? managed?.knowledgeMode : knowledgeMode();\n      const max = key === 'actions' ? 3900 : key === 'faq'\n        ? (mode === 'kv' ? 96000 : 24000)\n        : (mode === 'kv' ? 24000 : 12000);", "      const mode = target === 'manage' ? managed?.knowledgeMode ?? 'embedded' : knowledgeMode();\n      const max = key === 'actions' ? MAX_ACTION_INPUT_BYTES : CONTENT_LIMITS[mode];");
    return one(s,"      $(fieldId).value = importedText;", "      if (key !== 'actions') {\n        const other = key === 'faq' ? 'instructions' : 'faq';\n        const otherId = target === 'manage' ? (other === 'faq' ? 'manageFaq' : 'manageInstructions') : other;\n        assertContentBudget(mode,{[key]:importedText,[other]:$(otherId).value});\n      }\n      $(fieldId).value = importedText;");
  });
  function budgetPanel(id){return `<section class="storage-budget-panel" id="${id}" aria-label="Storage and token budget">
    <div class="storage-budget-heading"><strong>Shared content budget</strong><span data-budget="shared"></span></div>
    <progress max="256000" value="0" aria-label="Shared instructions and knowledge usage"></progress>
    <small class="helper">Instructions and knowledge share the same capacity. KV includes JSON and revision overhead.</small>
    <p data-budget="storageWarning" class="budget-warning" role="status" hidden></p>
    <div class="storage-budget-heading"><strong>Actions binding (separate)</strong><span data-budget="action"></span></div>
    <progress data-budget="actionMeter" max="4800" value="0" aria-label="Actions binding usage"></progress>
    <p data-budget="actionWarning" class="budget-warning" role="status" hidden></p>
    <div class="storage-budget-heading"><strong>Estimated AI context</strong><span data-budget="tokens"></span></div>
    <p data-budget="tokenWarning" class="budget-warning" role="status" hidden></p>
    <small class="helper">Rough estimate: four UTF-8 bytes/token; excludes base prompt, tool framing, history and output. Advisory only.</small>
  </section>`;}
  await modify('ui/index.html',s=>{
    s=s.replaceAll('FAQ 24 KB · Instructions 12 KB','256 KB shared content').replaceAll('FAQ 96 KB · Instructions 24 KB','1,000 KB shared content');
    s=s.replaceAll('>0 / 12 KB<','>0 / 256 KB<').replaceAll('>0 / 24 KB<','>0 / 256 KB<');
    s=one(s,'<div class="action-help-row"><span class="helper" id="actionsHelp">',budgetPanel('createContentBudget')+'\n                  <div class="action-help-row"><span class="helper" id="actionsHelp">');
    s=one(s,'<details class="import-project"><summary>Knowledge sections</summary>',budgetPanel('manageContentBudget')+'\n                <details class="import-project"><summary>Knowledge sections</summary>');
    s=s.replaceAll('v1.9.2','v'+VERSION).replaceAll('v1.9.3','v'+VERSION);
    // Keep the earlier boot hotfix if this local v1.9.3 checkout still lacks its ID.
    if (s.includes('data-dismiss-model-status="labModelStatus"') && !s.includes('id="dismissLabModelStatus"')) s=one(s,'data-dismiss-model-status="labModelStatus"','id="dismissLabModelStatus" data-dismiss-model-status="labModelStatus"');
    return s;
  });
  await modify('ui/styles.css',s=>s+`\n/* Shared storage capacity and advisory context meter */\n.storage-budget-panel{display:grid;gap:8px;margin:12px 0;padding:14px;border:1px solid var(--line);border-radius:10px;background:var(--well);}\n.storage-budget-heading{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:6px 12px;font-size:12px;}\n.storage-budget-heading span{font-variant-numeric:tabular-nums;color:var(--secondary);overflow-wrap:anywhere;}\n.storage-budget-panel progress{width:100%;height:9px;accent-color:var(--mint);border:0;}\n.storage-budget-panel .budget-warning{margin:0;color:var(--amber,#e6b45a);font-size:12px;}\n.storage-budget-panel .budget-warning[data-level=error]{color:var(--red,#ff7575);}\n.storage-budget-panel [hidden]{display:none!important;}\n`);
  await modify('package.json',s=>rx(s,/"version": "1\.9\.[23]"/,`"version": "${VERSION}"`));
  await modify('package-lock.json',s=>{const lock=JSON.parse(s);lock.version=VERSION;lock.packages[''].version=VERSION;return JSON.stringify(lock,null,2)+'\n';});
  await modify('tests/cli.test.mjs',s=>rx(s,/assert\.equal\(VERSION,\s*'1\.9\.[23]'\);/,`assert.equal(VERSION,'${VERSION}');`).replace(/test\('v1\.9\.[23] /,"test('v1.10.0 "));
  await modify('tests/worker.test.mjs',s=>rx(s,/runtimeVersion:\s*'1\.[89]\.0'/,`runtimeVersion:'${VERSION}'`));
  await modify('tests/actions.test.mjs',s=>one(s,'Array(9).fill(0).map((_,i)=>','Array(33).fill(0).map((_,i)=>'));
  await modify('tests/knowledge-kv.test.mjs',s=>{
    s=one(s,"assert.throws(()=>checkKnowledge('embedded',{faq:'f'.repeat(24001),instructions:''}),/faq must/);","assert.doesNotThrow(()=>checkKnowledge('embedded',{faq:'f'.repeat(254000),instructions:'i'.repeat(2000)}));\n  assert.throws(()=>checkKnowledge('embedded',{faq:'f'.repeat(254001),instructions:'i'.repeat(2000)}),/Shared Embedded/);");
    s=one(s,"assert.throws(()=>checkKnowledge('kv',{faq:'f'.repeat(96001),instructions:''}),/faq must/);","assert.doesNotThrow(()=>checkKnowledge('kv',{faq:'f'.repeat(96001),instructions:''}));\n  assert.throws(()=>checkKnowledge('kv',{faq:'f'.repeat(1000000),instructions:''}),/Shared KV/);");
    return one(s,"assert.throws(()=>checkKnowledge('kv',{faq:'',instructions:'i'.repeat(24001)}),/instructions must/);","assert.doesNotThrow(()=>checkKnowledge('kv',{faq:'',instructions:'i'.repeat(24001)}));\n  assert.throws(()=>checkKnowledge('kv',{faq:'',instructions:'i'.repeat(1000000)}),/Shared KV/);");
  });
  await modify('tests/ui.test.mjs',s=>one(s,"assert.throws(() => configFromForm({ ...baseline, faq: 'x'.repeat(24001) }), /faq (?:exceeds|must be)/);","assert.doesNotThrow(() => configFromForm({ ...baseline, faq: 'x'.repeat(254000), instructions:'i'.repeat(2000) }));\n  assert.throws(() => configFromForm({ ...baseline, faq: 'x'.repeat(254001), instructions:'i'.repeat(2000) }), /Shared Embedded/);"));
  await modify('tests/manage.test.mjs',s=>one(s,"assert.throws(()=>previewChanges(p,{faq:'x'.repeat(24001),instructions:'okay'}),/faq must/);","assert.doesNotThrow(()=>previewChanges(p,{faq:'x'.repeat(255996),instructions:'okay'}));\n  assert.throws(()=>previewChanges(p,{faq:'x'.repeat(255997),instructions:'okay'}),/Shared Embedded/);"));
  await add('tests/storage-budget.test.mjs',await payload('storage-budget.test.mjs'));
  const release=await payload('RELEASE_NOTES.md');
  await add('docs/releases/RELEASE_NOTES_v1.10.0.md',release);
  await modify('README.md',s=>rx(s,/^# Falco Factory v1\.9\.[23]/,`# Falco Factory v${VERSION}`)+`\n\n## v1.10.0 — Shared content capacity\n\n256 KB Embedded or 1 MB KV shared by instructions and knowledge. Separate 4.8 KB normalized action binding (up to 32 definitions). Live 80% capacity and estimated token warnings. See [release notes](docs/releases/RELEASE_NOTES_v1.10.0.md).\n`);
  return true;
}

try {
  if (!await prepare()) process.exit(0);
  // Syntax check all JavaScript files before any repository writes.
  const scratch=await fs.mkdtemp(path.join(os.tmpdir(),'falco-storage-patch-check-'));
  try {
    for(const [file,source] of pending){
      if(!/\.(?:mjs|js)$/.test(file))continue;
      const tmp=path.join(scratch,'check.mjs');await fs.writeFile(tmp,source);
      const checked=spawnSync(process.execPath,['--check',tmp],{encoding:'utf8'});
      if(checked.status!==0)throw Error(`Syntax check failed for ${file}:\n${checked.stderr}`);
    }
  } finally {await fs.rm(scratch,{recursive:true,force:true});}
  console.log(`Validated ${pending.size} file changes against ${root}`);
  if(checkOnly){console.log('Check-only: no files modified.');process.exit(0);}
  const backup=await fs.mkdtemp(path.join(os.tmpdir(),'falco-storage-v110-backup-'));
  for(const file of pending.keys()) if(original.has(file)) {const dest=path.join(backup,file);await fs.mkdir(path.dirname(dest),{recursive:true});await fs.copyFile(path.join(root,file),dest);}
  const written=[];
  try {
    for(const [file,source] of pending){const dest=path.join(root,file);await fs.mkdir(path.dirname(dest),{recursive:true});
      const tmp=dest+'.falco-storage-patch.tmp';
      await fs.writeFile(tmp,source,{flag:'wx'});
      try{await fs.rename(tmp,dest);written.push(file);}finally{await fs.rm(tmp,{force:true});}
    }
  } catch(error){for(const file of written.reverse()){const dest=path.join(root,file);if(original.has(file))await fs.copyFile(path.join(backup,file),dest);else await fs.rm(dest,{force:true});}throw error;}
  console.log(`Falco Factory ${VERSION} installed. Original source backups: ${backup}`);
  console.log('Run npm test and npm run test:browser before committing. No Cloudflare calls were made.');
} catch(error){ console.error('Patch refused or rolled back: '+error.message);process.exitCode=1; }
