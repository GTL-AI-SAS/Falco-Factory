import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { normalizeConfig, VERSION } from '../../lib/shared/args.mjs';
import { generate } from '../../lib/projects/generate.mjs';
import { readProject, listVersions, readVersion } from '../../lib/projects/projects.mjs';
import { embeddedKnowledge, deployedExamples, readDeployedProject, refreshProject, recoverRemoteProject } from '../../lib/projects/project-refresh.mjs';
import { inspectRemote } from '../../lib/cloudflare/remote-state.mjs';
import { verifiedKnowledge } from '../../lib/runtime/knowledge-kv.mjs';
import { normalizeExamples, exampleHash, exampleSource } from '../../lib/runtime/examples.mjs';
import { runtimeFiles, legacyRuntimeFiles, RUNTIME_VERSION, LEGACY_RUNTIME_VERSION, runtimeManifest, runtimeManifestFingerprint } from '../../lib/runtime/runtime-manifest.mjs';
import { emptyExamples } from '../../lib/runtime/examples.mjs';
import { normalizeSource } from '../../lib/runtime/source-text.mjs';
import { createUiServer } from '../../lib/studio/ui-server.mjs';
import { deploy } from '../../lib/cloudflare/deploy.mjs';
import { normalizeCloudflarePlacement } from '../../lib/projects/wrangler-settings.mjs';

const accountId = 'a'.repeat(32);
const name = 'falco-refresh-test';
const id = '11111111-1111-1111-1111-111111111111';
const remote = { fingerprint: 'live-fingerprint', detail: { deployment: id, versions: [{ id, percentage: 100 }] } };
const actions = [{ id: 'workspace.open_view', description: 'Open a workspace view', parameters: { view: { type: 'string', enum: ['overview', 'projects', 'support'] } } }];
const knowledge = { faq: 'Current workspace policy: café ☕, "quoted" prices.\nOpen Fridays.', instructions: 'Answer in Spanish.\nNever invent prices.' };
const session = { accountId, token: 'private-test-token' };
async function localRuntimeSha() {
  // URL.pathname keeps the leading slash before a Windows drive letter
  // (for example /C:/repo), which path.resolve can turn into C:\C:\repo.
  const base = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const files = new Map();
  for (const file of runtimeFiles) files.set(file, normalizeSource(await fs.readFile(path.join(base, 'templates/worker', file), 'utf8')));
  return runtimeManifestFingerprint(runtimeManifest(files));
}

const RETAINED={
  '1.15.0':{'src/index.mjs':'1.15.0','src/telemetry.mjs':'1.15.0','src/providers/orchestrator.mjs':'1.15.0','src/context-retrieval.mjs':'1.16.0','src/client-actions.mjs':'1.16.1'},
  '1.16.0':{'src/index.mjs':'1.16.0','src/context-retrieval.mjs':'1.16.0','src/client-actions.mjs':'1.16.1','src/providers/orchestrator.mjs':'1.16.1'},
  '1.16.1':{'src/index.mjs':'1.16.1','src/client-actions.mjs':'1.16.1','src/providers/orchestrator.mjs':'1.16.1'}
};
async function deployedSourceSha({ historical = false, order = 'business-first', extraSource = null } = {}) {
  const base = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const files = new Map();
  const retained=typeof historical==='string'?RETAINED[historical]:null;
  const sourceFiles = historical===true ? legacyRuntimeFiles : runtimeFiles;
  for (const file of sourceFiles) {
    const oldProvider = historical===true && ['src/providers/orchestrator.mjs','src/providers/shared.mjs'].includes(file);
    const oldCore = historical===true && ['src/index.mjs','src/client-actions.mjs','src/examples.mjs','src/telemetry.mjs'].includes(file);
    const sourceRoot = retained?.[file] ? path.join(base,`lib/runtime/compatibility/factory-${retained[file]}`) : oldProvider
      ? path.join(base, 'lib/runtime/compatibility/factory-1.12.31')
      : oldCore
        ? path.join(base, 'lib/runtime/compatibility/factory-1.14.0')
        : path.join(base, 'templates/worker');
    files.set(file, normalizeSource(await fs.readFile(path.join(sourceRoot, file), 'utf8')));
  }
  const context = '// Embedded content is used only when KNOWLEDGE_MODE=embedded.\n' +
    `export const businessInstructions = ${JSON.stringify(knowledge.instructions)};\n` +
    `export const faqText = ${JSON.stringify(knowledge.faq)};\n`;
  const examples = exampleSource(emptyExamples());
  const generated = order === 'examples-first'
    ? [['src/examples-data.mjs', examples], ['src/business-context.mjs', context]]
    : [['src/business-context.mjs', context], ['src/examples-data.mjs', examples]];
  for (const [file, source] of generated) files.set(file, normalizeSource(source));
  if (extraSource !== null) files.set('src/custom-runtime.mjs', normalizeSource(extraSource));
  return runtimeManifestFingerprint(runtimeManifest(files,retained?historical:historical ? LEGACY_RUNTIME_VERSION : RUNTIME_VERSION));
}

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'falco-refresh-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const config = normalizeConfig({ name, business: 'Old business', provider: 'gemini', origin: 'https://old.example', 'account-id': accountId }, root);
  Object.assign(config, { faq: 'Starter FAQ', instructions: 'Starter instructions', historyEnabled: true });
  await generate(config);
  return { root, project: await readProject(root, name) };
}

function deployed(options = {}) {
  const vars = { BUSINESS_NAME: 'Live business', PROVIDER: 'gemini', MODEL: 'custom-live-model', KNOWLEDGE_MODE: 'embedded',
    MOCK_REPLY: 'Live mock reply', ALLOWED_ORIGIN: 'https://live.example', ALLOWED_ORIGINS: '["https://live.example"]',
    CLIENT_ACTIONS_JSON: JSON.stringify(actions), FALCO_TELEMETRY: 'false', ...options.vars };
  const settings = { observability: options.observability ?? { enabled: false }, bindings: [
    ...Object.entries(vars).map(([name, text]) => ({ name, type: 'plain_text', text })),
    ...(options.primarySecret === false ? [] : [{ name: 'GEMINI_API_KEY', type: 'secret_text', text: 'never-copy-a-secret' }]),
    { name: 'CHAT_RATE_LIMITER', type: 'ratelimit', namespace_id: '7654321', simple: { limit: 37, period: 60 } },
    ...(options.bindings ?? [])
  ] };
  const source = options.source ?? `// bundled Factory context\nconst RUNTIME_VERSION = '1.16.2';\nvar businessInstructions = ${JSON.stringify(knowledge.instructions)};\nvar faqText = ${JSON.stringify(knowledge.faq)};\n${options.extraSource ?? ''}`;
  const requests = [];
  const dependencies = {
    sessionProvider: async () => session,
    remoteReader: options.remoteReader ?? (async () => remote),
    get: async () => ({ found: true, result: settings }),
    fetcher: async (url, init) => {
      requests.push({ url, init });
      if (options.fetcher) return options.fetcher(url, init);
      const form = new FormData();
      form.set('index.js', new File([source], 'index.js', { type: 'application/javascript+module' }));
      return new Response(form);
    }
  };
  return { dependencies, requests, settings, reader: project => readDeployedProject(project, dependencies) };
}


test('Cloudflare placement API variants normalize to Wrangler v4 configuration', () => {
  assert.deepEqual(normalizeCloudflarePlacement({ mode: 'smart', status: 'SUCCESS', last_analyzed_at: '2026-12-04T00:00:00Z' }),
    { mode: 'smart' });
  assert.deepEqual(normalizeCloudflarePlacement({ region: 'aws:us-east-1', status: 'SUCCESS' }),
    { mode: 'targeted', region: 'aws:us-east-1' });
  assert.deepEqual(normalizeCloudflarePlacement({ hostname: 'api.example.com' }),
    { mode: 'targeted', hostname: 'api.example.com' });
  assert.deepEqual(normalizeCloudflarePlacement({ host: 'db.example.com:5432' }),
    { mode: 'targeted', host: 'db.example.com:5432' });
  assert.deepEqual(normalizeCloudflarePlacement({ mode: 'targeted', target: [{ region: 'gcp:us-east4' }] }),
    { mode: 'targeted', target: [{ region: 'gcp:us-east4' }] });
  assert.equal(normalizeCloudflarePlacement({}), null);
  assert.equal(normalizeCloudflarePlacement({ status: 'SUCCESS', last_analyzed_at: '2026-12-04T00:00:00Z' }), null);
  assert.throws(() => normalizeCloudflarePlacement({ region: 'aws:us-east-1', hostname: 'api.example.com' }), /incomplete or ambiguous/);
  assert.throws(() => normalizeCloudflarePlacement({ mode: 'fast' }), /unsupported placement mode/);
});

test('remote recovery maps Cloudflare placement and omits obsolete usage_model from Wrangler config', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'falco-placement-recovery-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const live = deployed();
  live.settings.placement = { region: 'aws:us-east-1', status: 'SUCCESS' };
  live.settings.usage_model = 'standard';
  await recoverRemoteProject(root, { accountId, name }, { reader: live.reader });
  const project = await readProject(root, name);
  const config = JSON.parse(await fs.readFile(path.join(project.output, 'wrangler.json'), 'utf8'));
  assert.deepEqual(config.placement, { mode: 'targeted', region: 'aws:us-east-1' });
  assert.equal(Object.hasOwn(config, 'usage_model'), false);
});

test('remote refresh repairs legacy placement shape and removes obsolete usage_model', async t => {
  const { root, project } = await fixture(t);
  const configPath = path.join(project.output, 'wrangler.json');
  const before = JSON.parse(await fs.readFile(configPath, 'utf8'));
  before.placement = { region: 'aws:us-east-1' };
  before.usage_model = 'standard';
  await fs.writeFile(configPath, JSON.stringify(before, null, 2) + '\n');
  const live = deployed();
  live.settings.placement = { region: 'aws:us-east-1', status: 'SUCCESS' };
  live.settings.usage_model = 'standard';
  await refreshProject(root, name, { reader: live.reader });
  const refreshed = JSON.parse(await fs.readFile(configPath, 'utf8'));
  assert.deepEqual(refreshed.placement, { mode: 'targeted', region: 'aws:us-east-1' });
  assert.equal(Object.hasOwn(refreshed, 'usage_model'), false);
});

test('recover exact bundled or unbundled literals without executing Worker code', () => {
  assert.deepEqual(embeddedKnowledge([`export const businessInstructions = "Be helpful.";\nexport const faqText = 'Caf\\xE9 \\'hours\\'\\nFriday';\nthrow Error('must never execute');`]),
    { instructions: 'Be helpful.', faq: "Café 'hours'\nFriday" });
  assert.throws(() => embeddedKnowledge(['var faqText = someFunction();']), /Cannot recover exact knowledge/);
  assert.deepEqual(embeddedKnowledge(['var businessInstructions = "Caf\\xE9 \\u{1F600} \\u2615";\nvar faqText = "";']),
    { instructions: 'Café 😀 ☕', faq: '' });
  assert.throws(() => embeddedKnowledge(['/*\nvar businessInstructions = "fake";\nvar faqText = "fake";\n*/']), /Cannot recover exact knowledge/);
  assert.throws(() => embeddedKnowledge(['const example = `\nvar businessInstructions = "fake";\nvar faqText = "fake";\n`;']), /Cannot recover exact knowledge/);
  assert.throws(() => embeddedKnowledge(['var businessInstructions = "a";\nvar faqText = "a";', 'var faqText = "b";']), /Ambiguous/);
});

test('recover esbuild static multiline templates with exact escapes and no interpolation', () => {
  const instructions = '  var businessInstructions = "Be helpful.";\n';
  const faq = 'const faqText = `First line\r\nSecond line\rThird line\nEscaped \\`code\\`, \\${price}, \\u{1F600} and \\xE9.\nJoined\\\r\nline`; // bundled context\n';
  assert.deepEqual(embeddedKnowledge([instructions + faq]), {
    instructions:'Be helpful.',faq:'First line\nSecond line\nThird line\nEscaped `code`, ${price}, 😀 and é.\nJoinedline'
  });
  assert.deepEqual(embeddedKnowledge(['export const businessInstructions = ``;\nexport const faqText = `FAQ`;']), {instructions:'',faq:'FAQ'});
  for (const source of [
    'var faqText = `FAQ ${someFunction()}`;',
    'var faqText = `FAQ` + someFunction();',
    'var faqText = String.raw`FAQ`;',
    'const example = `\nvar faqText = "fake";\n`;',
    'const example = "var faqText = \\"fake\\";";',
    '/*\nvar faqText = `fake`;\n*/'
  ]) assert.throws(() => embeddedKnowledge([instructions + source]), /Cannot recover exact knowledge/);
  assert.throws(() => embeddedKnowledge([instructions + 'var faqText = `First`;\nvar faqText = "Second";']), /Ambiguous/);
});

test('remote refresh accepts multipart esbuild template output and preserves its exact FAQ', async t => {
  const {root} = await fixture(t);
  const live = deployed({fetcher:async () => {
    const form = new FormData();
    const faq = knowledge.faq.replaceAll('\\', '\\\\').replaceAll('`', '\\`').replaceAll('${', '\\${');
    form.set('index.js',new File([`var businessInstructions = ${JSON.stringify(knowledge.instructions)};\nvar faqText = \`${faq}\`;\n`],'index.js'));
    form.set('index.js.map',new File([JSON.stringify({sourcesContent:['export const faqText = "stale";']})],'index.js.map'));
    return new Response(form);
  }});
  const loaded = await refreshProject(root,name,{reader:live.reader});
  assert.equal(loaded.faq,knowledge.faq);
  assert.equal(loaded.instructions,knowledge.instructions);
});

test('load replaces stale settings, actions and embedded knowledge together and keeps a recoverable backup', async t => {
  const { root, project } = await fixture(t);
  const live = deployed();
  const source = await fs.readFile(path.join(project.output, 'src/index.mjs'));
  const loaded = await refreshProject(root, name, { reader: live.reader });
  assert.equal(loaded.business, 'Live business');
  assert.equal(loaded.model, 'custom-live-model');
  assert.equal(loaded.rateLimit, 37);
  assert.deepEqual(loaded.actions, actions);
  assert.deepEqual(loaded.origins, ['https://live.example']);
  const refreshedConfig = JSON.parse(await fs.readFile(path.join(project.output, 'wrangler.json'), 'utf8'));
  assert.equal(refreshedConfig.vars.FALCO_RUNTIME_VERSION, '1.16.2');
  assert.equal(refreshedConfig.vars.FALCO_RUNTIME_MANIFEST_SHA, await localRuntimeSha());
  assert.equal(loaded.faq, knowledge.faq);
  assert.equal(loaded.instructions, knowledge.instructions);
  assert.deepEqual(await fs.readFile(path.join(project.output, 'src/index.mjs')), source);
  assert.equal((await inspectRemote(loaded, session, { remoteReader: async () => remote })).status, 'clean');
  const versions = await listVersions(loaded);
  const backup = await readVersion(loaded, versions[0].id);
  assert.equal(backup.content.faq, project.faq);
  assert.deepEqual(backup.content.actions, []);
  assert.ok(!(await fs.readFile(path.join(project.output, 'wrangler.json'), 'utf8')).includes('never-copy-a-secret'));
  await refreshProject(root, name, { reader: live.reader });
  assert.equal((await listVersions(loaded)).length, versions.length, 'reloading identical live state does not reset or create extra snapshots');
  assert.ok(live.requests.every(({ init }) => !init.method || init.method === 'GET'));
});

test('remote refresh recovers fallback policy and secret-presence metadata but never secret values',async t=>{
  const {root,project}=await fixture(t);
  const live=deployed({vars:{FALCO_FALLBACK_ENABLED:'true',FALCO_FALLBACK_PROVIDER:'openai',FALCO_FALLBACK_MODEL:'gpt-fallback',
    FALCO_FALLBACK_ON_RATE_LIMIT:'true',FALCO_FALLBACK_SECRET_CONFIGURED:'false'},
    bindings:[{name:'FALLBACK_API_KEY',type:'secret_text',text:'never-copy-fallback-secret'}]});
  const loaded=await refreshProject(root,name,{reader:live.reader});
  assert.equal(loaded.fallbackEnabled,true);assert.equal(loaded.fallbackProvider,'openai');assert.equal(loaded.fallbackModel,'gpt-fallback');
  assert.equal(loaded.fallbackOnRateLimit,true);assert.equal(loaded.fallbackSecretConfigured,true);
  const wrangler=await fs.readFile(path.join(project.output,'wrangler.json'),'utf8');
  assert.ok(!wrangler.includes('never-copy-fallback-secret'));
  assert.ok(!JSON.stringify(loaded).includes('never-copy-fallback-secret'));
});

test('KV load reads active knowledge from the deployed namespace and records its revision', async t => {
  const { root } = await fixture(t);
  const namespaceId = 'b'.repeat(32);
  const payload = verifiedKnowledge({ version: 1, ...knowledge });
  const live = deployed({ vars: { KNOWLEDGE_MODE: 'kv' }, bindings: [{ name: 'FALCO_KNOWLEDGE', type: 'kv_namespace', namespace_id: namespaceId }],
    fetcher: async url => {
      if (url.includes('/storage/kv/namespaces/')) { assert.ok(url.includes('/' + namespaceId + '/values/knowledge%3Aactive')); return Response.json(payload); }
      const form = new FormData(); form.set('index.js', new File([`const RUNTIME_VERSION = '1.12.0';\nvar businessInstructions = \"\";\nvar faqText = \"\";`], 'index.js'));
      return new Response(form);
    } });
  const loaded = await refreshProject(root, name, { reader: live.reader });
  assert.equal(loaded.knowledgeMode, 'kv');
  assert.equal(loaded.kvNamespaceId, namespaceId);
  assert.equal(loaded.faq, knowledge.faq);
  const baseline = JSON.parse(await fs.readFile(path.join(loaded.output, '.falco-kv-state.json')));
  assert.equal(baseline.revision, payload.revision);
});

test('generated projects publish a non-secret runtime fingerprint for future remote recovery',async t=>{
  const {project}=await fixture(t);
  const config=JSON.parse(await fs.readFile(path.join(project.output,'wrangler.json'),'utf8'));
  const manifest=JSON.parse(await fs.readFile(path.join(project.output,'.falco-runtime.json'),'utf8'));
  assert.equal(config.vars.FALCO_RUNTIME_VERSION,manifest.version);
  assert.equal(config.vars.FALCO_RUNTIME_MANIFEST_SHA,runtimeManifestFingerprint(manifest));
  assert.equal(config.vars.FALCO_FACTORY_VERSION,VERSION);
});

test('remote recovery recognizes the complete generated source manifest and refuses custom source',async t=>{
  for (const order of ['business-first','examples-first']) {
    const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-runtime-fingerprint-'));
    t.after(()=>fs.rm(root,{recursive:true,force:true}));
    const fingerprint=await deployedSourceSha({order});
    const live=deployed({vars:{FALCO_FACTORY_VERSION:VERSION,FALCO_RUNTIME_VERSION:'1.16.2',FALCO_RUNTIME_MANIFEST_SHA:fingerprint}});
    const recovered=await recoverRemoteProject(root,{accountId,name},{reader:live.reader});
    assert.equal(recovered.sourceIntegrity,'manifest-matched');
    assert.equal(recovered.runtimeUpgradeRequired,false);
    const config=JSON.parse(await fs.readFile(path.join(root,'.generated',name,'wrangler.json'),'utf8'));
    assert.equal(config.vars.FALCO_RUNTIME_MANIFEST_SHA,await deployedSourceSha());
  }

  const customRoot=await fs.mkdtemp(path.join(os.tmpdir(),'falco-runtime-custom-source-'));
  t.after(()=>fs.rm(customRoot,{recursive:true,force:true}));
  const customFingerprint=await deployedSourceSha({extraSource:'export const customRuntimeFlag = true;\n'});
  const custom=deployed({vars:{FALCO_RUNTIME_VERSION:'1.16.2',FALCO_RUNTIME_MANIFEST_SHA:customFingerprint}});
  await assert.rejects(recoverRemoteProject(customRoot,{accountId,name},{reader:custom.reader}),/differs from the official Factory template/);
  assert.deepEqual(await fs.readdir(customRoot),[]);
});

test('remote recovery accepts the exact manifest emitted by a normal Factory deployment',async t=>{
  const {root,project}=await fixture(t);
  const recoveryRoot=await fs.mkdtemp(path.join(os.tmpdir(),'falco-deployed-source-recovery-'));
  t.after(()=>fs.rm(recoveryRoot,{recursive:true,force:true}));
  const deployedVersionId='22222222-2222-2222-2222-222222222222';
  let active=null;
  const deployment=await deploy(project,{apiKey:'test-provider-secret',sessionReader:async()=>session,
    remoteReader:async()=>active,
    wrangler:async args=>{
      assert.equal(args[0],'deploy');
      active={fingerprint:'deployed-source-manifest',detail:{deployment:deployedVersionId,versions:[{id:deployedVersionId,percentage:100}]}};
      return {code:0,stdout:`https://${name}.workers.dev\nCurrent Version ID: ${deployedVersionId}`,stderr:''};
    },logger:()=>{}});
  assert.equal(deployment.status,'deployed');
  const config=JSON.parse(await fs.readFile(path.join(project.output,'wrangler.json'),'utf8'));
  const source=`const RUNTIME_VERSION = '1.16.2';\nvar businessInstructions = ${JSON.stringify(project.instructions)};\nvar faqText = ${JSON.stringify(project.faq)};`;
  const live=deployed({vars:config.vars,source});
  const recovered=await recoverRemoteProject(recoveryRoot,{accountId,name},{reader:live.reader});
  assert.equal(recovered.sourceIntegrity,'manifest-matched');
  assert.equal(recovered.runtimeUpgradeRequired,false);
});

test('remote recovery recognizes the exact official Factory 1.12.31 runtime and marks the local source upgrade',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-runtime-legacy-official-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const fingerprint=await deployedSourceSha({historical:true,order:'examples-first'});
  const live=deployed({source:`const RUNTIME_VERSION = '1.14.0';\nvar businessInstructions = ${JSON.stringify(knowledge.instructions)};\nvar faqText = ${JSON.stringify(knowledge.faq)};`,vars:{FALCO_FACTORY_VERSION:'1.12.31',FALCO_RUNTIME_VERSION:'1.14.0',FALCO_RUNTIME_MANIFEST_SHA:fingerprint}});
  const recovered=await recoverRemoteProject(root,{accountId,name},{reader:live.reader});
  assert.equal(recovered.sourceIntegrity,'known-legacy');
  assert.equal(recovered.runtimeUpgradeRequired,true);
  const config=JSON.parse(await fs.readFile(path.join(root,'.generated',name,'wrangler.json'),'utf8'));
  assert.equal(config.vars.FALCO_RUNTIME_MANIFEST_SHA,await deployedSourceSha());
  const marker=JSON.parse(await fs.readFile(path.join(root,'.generated',name,'.falco-generated.json'),'utf8'));
  assert.equal(marker.recovery.sourceIntegrity,'known-legacy');
  assert.equal(marker.recovery.runtimeUpgradeRequired,true);
});

test('recover a missing local project from Cloudflare and establish a clean remote baseline without writes', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'falco-remote-recovery-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const live = deployed();
  const recovered = await recoverRemoteProject(root, { accountId, name, authProfile: 'fox-main' }, { reader: live.reader });
  assert.equal(recovered.status, 'loaded');
  assert.equal(recovered.source, 'remote-reconstructed');
  assert.equal(recovered.runtimeVersion, '1.16.2');
  assert.equal(recovered.runtimeUpgradeRequired, false);
  assert.equal(recovered.sourceIntegrity, 'legacy-unverified');
  assert.equal(recovered.providerSecretConfigured, true);
  const recoveredConfig = JSON.parse(await fs.readFile(path.join(root,'.generated',name,'wrangler.json'),'utf8'));
  assert.equal(recoveredConfig.vars.FALCO_RUNTIME_VERSION,'1.16.2');
  assert.equal(recoveredConfig.vars.FALCO_RUNTIME_MANIFEST_SHA,await deployedSourceSha());
  const project = await readProject(root, name);
  assert.equal(project.business, 'Live business');
  assert.equal(project.provider, 'gemini');
  assert.equal(project.model, 'custom-live-model');
  assert.equal(project.accountId, accountId);
  assert.equal(project.authProfile, 'fox-main');
  assert.equal(project.rateLimit, 37);
  assert.deepEqual(project.origins, ['https://live.example']);
  assert.deepEqual(project.actions, actions);
  assert.equal(project.faq, knowledge.faq);
  assert.equal(project.instructions, knowledge.instructions);
  assert.equal(project.providerSecretConfigured, true);
  assert.equal(project.recovery.source, 'cloudflare');
  assert.equal((await inspectRemote(project, session, { remoteReader: async () => remote })).status, 'clean');
  assert.ok(live.requests.every(({ init }) => !init.method || init.method === 'GET'));
  const wrangler = await fs.readFile(path.join(project.output, 'wrangler.json'), 'utf8');
  assert.ok(!wrangler.includes('never-copy-a-secret'));
  assert.ok(!JSON.stringify(project).includes('never-copy-a-secret'));
});

test('remote Examples recovery accepts single-line bundled declarations and source-map source content', () => {
  const library = normalizeExamples({ schemaVersion:'1.0', libraryVersion:'1.0.0', enabled:true, maxRetrieved:3, contextBudgetTokens:2000,
    examples:[{id:'minified-example',stage:'initial-request',user:'Say hello',steps:[],finalReply:'Hello.',lesson:'Answer briefly.',outcome:'reply'}] }, actions);
  const expected = exampleHash(library);
  const serialized = JSON.stringify(library);
  // Wrangler/Cloudflare may return a compact bundle where the Examples
  // declaration is between other statements on the same line.
  const bundled = `var __defProp=Object.defineProperty;var falcoExamplesJson=${JSON.stringify(serialized)};var __name=(target,value)=>target;`;
  assert.deepEqual(deployedExamples([bundled], expected, actions), library);
  // If a minifier renames the imported binding, the configured SHA must
  // identify the exact static JSON literal without trusting its local name.
  const renamed = `var a=Object.defineProperty;var b=${JSON.stringify(serialized)};var c=1;`;
  assert.deepEqual(deployedExamples([renamed], expected, actions), library);
  // If the literal is absent from the bundle, exact sourceContent from an
  // uploaded source map remains a safe, non-executing recovery source.
  const sourceMap = JSON.stringify({version:3,sources:['src/examples-data.mjs'],sourcesContent:[exampleSource(library)]});
  assert.deepEqual(deployedExamples([sourceMap], expected, actions), library);
});

test('remote refresh reconstructs Examples from a one-line deployed bundle without changing the local Worker source', async t => {
  const {root,project} = await fixture(t);
  const library = normalizeExamples({ schemaVersion:'1.0', libraryVersion:'1.0.0', enabled:true, maxRetrieved:3, contextBudgetTokens:2000,
    examples:[{id:'remote-one-line',stage:'initial-request',user:'What time do you open?',steps:[],finalReply:'We open at nine.',lesson:'Use the verified schedule.',outcome:'reply'}] }, actions);
  const source = `var __defProp=Object.defineProperty;var businessInstructions=${JSON.stringify(knowledge.instructions)};var faqText=${JSON.stringify(knowledge.faq)};var falcoExamplesJson=${JSON.stringify(JSON.stringify(library))};var __name=(target,value)=>target;`;
  const live = deployed({vars:{FALCO_EXAMPLES_SHA:exampleHash(library)},source});
  const beforeIndex = await fs.readFile(path.join(project.output,'src/index.mjs'));
  const loaded = await refreshProject(root,name,{reader:live.reader});
  assert.deepEqual(loaded.examples,library);
  assert.deepEqual(await fs.readFile(path.join(project.output,'src/index.mjs')),beforeIndex);
  assert.ok(live.requests.every(({init})=>!init.method||init.method==='GET'));
});

test('remote recovery restores Examples independently and verifies their deployed checksum', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'falco-remote-examples-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const library = normalizeExamples({ schemaVersion:'1.0', libraryVersion:'1.0.0', enabled:true, maxRetrieved:3, contextBudgetTokens:2000,
    examples:[{id:'hours-basic',useCaseId:'faq-hours',tags:['hours','schedule'],stage:'initial-request',context:{},
      user:'What are your opening hours?',steps:[],finalReply:'We are open Friday.',lesson:'Use only verified opening hours.',outcome:'reply'}] }, actions);
  const live = deployed({ vars:{FALCO_EXAMPLES_SHA:exampleHash(library)}, extraSource:exampleSource(library) });
  const result = await recoverRemoteProject(root, {accountId,name}, {reader:live.reader});
  const project = await readProject(root,name);
  assert.equal(result.source,'remote-reconstructed');
  assert.deepEqual(project.examples,library);
  const source = await fs.readFile(path.join(project.output,'src/examples-data.mjs'),'utf8');
  assert.ok(source.includes('hours-basic'));
});

test('remote recovery records a missing provider secret without inventing a key or allowing an update',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-missing-provider-secret-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const live=deployed({primarySecret:false});
  const result=await recoverRemoteProject(root,{accountId,name},{reader:live.reader});
  assert.equal(result.providerSecretConfigured,false);
  const project=await readProject(root,name);
  assert.equal(project.providerSecretConfigured,false);
  const config=JSON.parse(await fs.readFile(path.join(project.output,'wrangler.json'),'utf8'));
  assert.ok(!JSON.stringify(config).includes('GEMINI_API_KEY'));
  await assert.rejects(deploy(project,{preserveSecret:true,sessionReader:async()=>session,remoteReader:async()=>remote,wrangler:async()=>({code:0,stdout:'',stderr:''})}),/no configured primary provider secret/);
});

test('remote recovery restores fallback, secret-presence metadata, budget Durable Object and observability',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-remote-options-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const budget={day:120,month:2400,breakerSeconds:180,maintenance:false,turnstile:false,turnstileHostname:''};
  const vars={FALCO_FALLBACK_ENABLED:'true',FALCO_FALLBACK_PROVIDER:'openai',FALCO_FALLBACK_MODEL:'gpt-4o-mini',
    FALCO_FALLBACK_ON_RATE_LIMIT:'true',FALCO_BUDGET:JSON.stringify(budget),FALCO_TELEMETRY:'true'};
  const bindings=[{name:'FALLBACK_API_KEY',type:'secret_text'},
    {name:'FALCO_BUDGET_DO',type:'durable_object_namespace',class_name:'FalcoBudgetObject'}];
  const live=deployed({vars,bindings,observability:{enabled:true,head_sampling_rate:0.1,logs:{enabled:true,invocation_logs:false}}});
  await recoverRemoteProject(root,{accountId,name},{reader:live.reader});
  const project=await readProject(root,name);
  assert.equal(project.fallbackEnabled,true);
  assert.equal(project.fallbackProvider,'openai');
  assert.equal(project.fallbackModel,'gpt-4o-mini');
  assert.equal(project.fallbackOnRateLimit,true);
  assert.equal(project.fallbackSecretConfigured,true);
  assert.deepEqual(project.budget,budget);
  assert.equal(project.observability,true);
  const config=JSON.parse(await fs.readFile(path.join(project.output,'wrangler.json'),'utf8'));
  assert.deepEqual(config.durable_objects.bindings,[{name:'FALCO_BUDGET_DO',class_name:'FalcoBudgetObject'}]);
  assert.ok(config.migrations.some(migration=>migration.new_sqlite_classes?.includes('FalcoBudgetObject')));
  assert.equal(config.observability.enabled,true);
  assert.equal(config.vars.FALCO_FALLBACK_SECRET_CONFIGURED,'true');
  assert.ok(!JSON.stringify(config).includes('never-copy-a-secret'));
});



test('remote recovery preserves an ordered fallback chain and verifies every independent secret binding',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-remote-chain-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const chain=[
    {provider:'openai',model:'gpt-4.1-mini',secretBinding:'FALCO_FALLBACK_1_API_KEY'},
    {provider:'anthropic',model:'claude-3-5-haiku',secretBinding:'FALCO_FALLBACK_2_API_KEY',onRateLimit:true}
  ];
  const live=deployed({vars:{FALCO_FALLBACK_ENABLED:'true',FALCO_FALLBACK_CHAIN_JSON:JSON.stringify(chain)},
    bindings:[{name:'FALCO_FALLBACK_1_API_KEY',type:'secret_text'},{name:'FALCO_FALLBACK_2_API_KEY',type:'secret_text'}]});
  await recoverRemoteProject(root,{accountId,name},{reader:live.reader});
  const project=await readProject(root,name);
  assert.equal(project.fallbackEnabled,true);
  assert.deepEqual(project.fallbackChain,chain);
  assert.equal(project.fallbackSecretConfigured,true);
  const config=JSON.parse(await fs.readFile(path.join(project.output,'wrangler.json'),'utf8'));
  assert.deepEqual(JSON.parse(config.vars.FALCO_FALLBACK_CHAIN_JSON),chain);
  assert.equal(config.vars.FALCO_FALLBACK_SECRET_CONFIGURED,'true');
  assert.doesNotMatch(JSON.stringify(config),/never-copy-a-secret|apiKey/);
});

test('remote recovery restores KV namespace and active knowledge revision', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'falco-remote-kv-recovery-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const namespaceId = 'b'.repeat(32);
  const payload = verifiedKnowledge({version:1,...knowledge});
  const live = deployed({ vars:{KNOWLEDGE_MODE:'kv'}, bindings:[{name:'FALCO_KNOWLEDGE',type:'kv_namespace',namespace_id:namespaceId}],
    fetcher:async url=>{
      if(url.includes('/storage/kv/namespaces/'))return Response.json(payload);
      const form=new FormData();form.set('index.js',new File([`const RUNTIME_VERSION = '1.12.0';\nvar businessInstructions = \\\"\\\";\nvar faqText = \\\"\\\";`],'index.js'));return new Response(form);
    }});
  await recoverRemoteProject(root,{accountId,name},{reader:live.reader});
  const project=await readProject(root,name);
  assert.equal(project.knowledgeMode,'kv');
  assert.equal(project.kvNamespaceId,namespaceId);
  assert.equal(project.faq,knowledge.faq);
  assert.equal(project.instructions,knowledge.instructions);
  const baseline=JSON.parse(await fs.readFile(path.join(project.output,'.falco-kv-state.json'),'utf8'));
  assert.equal(baseline.namespaceId,namespaceId);
  assert.equal(baseline.revision,payload.revision);
  const config=JSON.parse(await fs.readFile(path.join(project.output,'wrangler.json'),'utf8'));
  assert.deepEqual(config.kv_namespaces,[{binding:'FALCO_KNOWLEDGE',id:namespaceId}]);
});

test('older recognized runtime is reconstructed with an explicit upgrade warning; newer runtime fails closed',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-runtime-compat-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const oldSource=`const RUNTIME_VERSION = '1.10.1';\nvar businessInstructions = ${JSON.stringify(knowledge.instructions)};\nvar faqText = ${JSON.stringify(knowledge.faq)};`; 
  const old=deployed({source:oldSource,vars:{FALCO_FACTORY_VERSION:'1.10.1',FALCO_RUNTIME_VERSION:'1.10.1',FALCO_RUNTIME_MANIFEST_SHA:'a'.repeat(64)}});
  const recovered=await recoverRemoteProject(root,{accountId,name},{reader:old.reader});
  assert.equal(recovered.runtimeVersion,'1.10.1');
  assert.equal(recovered.localRuntimeVersion,'1.16.2');
  assert.equal(recovered.runtimeUpgradeRequired,true);
  assert.equal(recovered.sourceIntegrity,'versioned-legacy');
  const project=await readProject(root,name);
  assert.equal(project.recovery.remoteRuntimeVersion,'1.10.1');
  const config=JSON.parse(await fs.readFile(path.join(project.output,'wrangler.json'),'utf8'));
  assert.equal(config.vars.FALCO_RUNTIME_VERSION,'1.16.2');

  const otherRoot=await fs.mkdtemp(path.join(os.tmpdir(),'falco-runtime-newer-'));
  t.after(()=>fs.rm(otherRoot,{recursive:true,force:true}));
  const newer=deployed({source:oldSource.replace('1.10.1','1.17.0'),vars:{FALCO_RUNTIME_VERSION:'1.17.0'}});
  await assert.rejects(recoverRemoteProject(otherRoot,{accountId,name},{reader:newer.reader}),/newer than this Factory/);
  assert.deepEqual(await fs.readdir(otherRoot),[]);
});

test('remote recovery refuses unsupported bindings, unknown runtime and existing local folders without deleting or overwriting', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'falco-remote-refusal-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const base = deployed();
  const withUnknown = async project => {
    const live = await base.reader(project);
    live.settings.bindings.push({name:'CUSTOM_R2',type:'r2_bucket',bucket_name:'private-assets'});
    return live;
  };
  await assert.rejects(recoverRemoteProject(root,{accountId,name},{reader:withUnknown}),/additional bindings/);
  await assert.rejects(recoverRemoteProject(root,{accountId,name},{reader:async project=>({...await base.reader(project),settings:{...(await base.reader(project)).settings,routes:[{pattern:'example.com/*',zone_id:'z'}]}})}),/additional deployment settings/);
  await assert.rejects(recoverRemoteProject(root,{accountId,name},{reader:async project=>({...await base.reader(project),runtimeVersion:null})}),/recognizable Falco Factory runtime/);
  assert.deepEqual(await fs.readdir(root),[]);
  const config=normalizeConfig({name,business:'Local existing',provider:'gemini',origin:'https://local.example'},root);
  await generate(config);
  const before=await readProject(root,name);
  await assert.rejects(recoverRemoteProject(root,{accountId,name},{reader:base.reader}),/already exists/);
  assert.equal((await readProject(root,name)).revision,before.revision);
});

test('unreadable content, invalid settings and concurrent remote changes preserve the original local project', async t => {
  const { root, project } = await fixture(t);
  let calls = 0;
  for (const live of [
    deployed({ fetcher: async () => new Response('not a Factory context') }),
    deployed({ vars: { PROVIDER: 'invalid-provider' } }),
    deployed({ remoteReader: async () => ++calls === 1 ? remote : { ...remote, fingerprint: 'changed' } }),
    deployed({ vars: { KNOWLEDGE_MODE: 'kv' }, bindings: [{ name: 'FALCO_KNOWLEDGE', type: 'kv_namespace', namespace_id: 'b'.repeat(32) }], fetcher: async () => Response.json({ version: 1, ...knowledge, revision: 'bad' }) })
  ]) {
    await assert.rejects(refreshProject(root, name, { reader: live.reader }));
    assert.equal((await readProject(root, name)).revision, project.revision);
    assert.equal((await listVersions(project)).length, 0);
  }
});

test('Studio refresh then action-only update and reload preserve deployed knowledge and settings', async t => {
  const { root } = await fixture(t);
  const live = deployed();
  let currentReader = live.reader;
  let published;
  const server = createUiServer({ root, port: 0, runner: {
    readDeployedProject: project => currentReader(project), managedPreflight: async () => {},
    deploy: async config => { published = config; return { status: 'deployed', url: 'https://falco-refresh-test.example.workers.dev', secret: 'preserved' }; },
    smoke: async () => ({ verification: { health: true, cors: true } })
  } });
  const base = await server.listen();
  t.after(() => server.close());
  const token = (await (await fetch(base + '/api/bootstrap')).json()).token;
  const post = (route, data) => fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base, 'X-Falco-Local-Token': token }, body: JSON.stringify(data) });
  assert.equal((await fetch(base + '/api/projects/' + name + '/refresh', { method: 'POST' })).status, 403);
  let response = await post('/api/projects/' + name + '/refresh', {});
  assert.equal(response.status, 200);
  const { project } = await response.json();
  const changedActions = [{ ...actions[0], description: 'Open the selected live page' }];
  response = await post('/api/jobs', { mode: 'update', folder: name, revision: project.revision,
    faq: project.faq, instructions: project.instructions, origins: project.origins, actions: changedActions });
  assert.equal(response.status, 202);
  const { job } = await response.json();
  let completed;
  for (let i = 0; i < 100; i++) {
    completed = (await (await fetch(base + '/api/jobs/' + job.id)).json()).job;
    if (['failed', 'partial', 'updated'].includes(completed.status)) break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.equal(completed.status, 'updated', completed.error);
  assert.equal(published.faq, knowledge.faq);
  assert.equal(published.instructions, knowledge.instructions);
  assert.equal(published.model, 'custom-live-model');
  assert.deepEqual(published.actions, changedActions);
  currentReader = deployed({ vars: { CLIENT_ACTIONS_JSON: JSON.stringify(changedActions) } }).reader;
  response = await post('/api/projects/' + name + '/refresh', {});
  assert.equal(response.status, 200);
  const reloaded = (await response.json()).project;
  assert.deepEqual(reloaded.actions, changedActions);
  assert.equal(reloaded.faq, knowledge.faq);
  assert.equal(reloaded.model, published.model);
});

 test('remote recovery recognizes exact Factory 1.12.42 manifest and marks observability runtime upgrade',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-recover-115-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const fingerprint=await deployedSourceSha({historical:'1.15.0'});
 const live=deployed({source:`const RUNTIME_VERSION = '1.15.0';\nvar businessInstructions = ${JSON.stringify(knowledge.instructions)};\nvar faqText = ${JSON.stringify(knowledge.faq)};`,vars:{FALCO_FACTORY_VERSION:'1.12.42',FALCO_RUNTIME_VERSION:'1.15.0',FALCO_RUNTIME_MANIFEST_SHA:fingerprint}});
 const recovered=await recoverRemoteProject(root,{accountId,name},{reader:live.reader});assert.equal(recovered.sourceIntegrity,'known-legacy');assert.equal(recovered.runtimeUpgradeRequired,true);assert.equal(recovered.localRuntimeVersion,'1.16.2');
 });

test('remote recovery recognizes the exact Worker runtime 1.16.0 manifest and requires the split-goal upgrade',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-recover-1160-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const fingerprint=await deployedSourceSha({historical:'1.16.0'});
  const live=deployed({source:`const RUNTIME_VERSION = '1.16.0';\nvar businessInstructions = ${JSON.stringify(knowledge.instructions)};\nvar faqText = ${JSON.stringify(knowledge.faq)};`,
    vars:{FALCO_FACTORY_VERSION:'1.12.47',FALCO_RUNTIME_VERSION:'1.16.0',FALCO_RUNTIME_MANIFEST_SHA:fingerprint}});
  const recovered=await recoverRemoteProject(root,{accountId,name},{reader:live.reader});
  assert.equal(recovered.sourceIntegrity,'known-legacy');
  assert.equal(recovered.runtimeUpgradeRequired,true);
  assert.equal(recovered.localRuntimeVersion,'1.16.2');
});

test('remote recovery recognizes the exact Worker runtime 1.16.1 manifest and requires the response-format upgrade',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-recover-1161-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const fingerprint=await deployedSourceSha({historical:'1.16.1'});
  const live=deployed({source:`const RUNTIME_VERSION = '1.16.1';\nvar businessInstructions = ${JSON.stringify(knowledge.instructions)};\nvar faqText = ${JSON.stringify(knowledge.faq)};`,
    vars:{FALCO_FACTORY_VERSION:'1.12.48',FALCO_RUNTIME_VERSION:'1.16.1',FALCO_RUNTIME_MANIFEST_SHA:fingerprint}});
  const recovered=await recoverRemoteProject(root,{accountId,name},{reader:live.reader});
  assert.equal(recovered.sourceIntegrity,'known-legacy');
  assert.equal(recovered.runtimeUpgradeRequired,true);
  assert.equal(recovered.localRuntimeVersion,'1.16.2');
});
