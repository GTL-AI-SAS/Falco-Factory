import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import {
  isKnownRuntimeFingerprint,
  planRuntimeUpgrade,
  applyRuntimeUpgrade,
  reviewedLocalCopilotRepairProfile,
} from '../../lib/runtime/runtime-upgrades.mjs';
import { runtimeFiles, RUNTIME_VERSION } from '../../lib/runtime/runtime-manifest.mjs';
import { verifyKnownRuntime } from '../../lib/projects/qualification.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const predecessor = path.join(root, 'tests/fixtures/factory-1.12.31-runtime');
const predecessor140 = path.join(root, 'tests/fixtures/factory-1.12.40-runtime');
const previousHashes = {
  orchestrator: 'dc6a3d856e4d2dd612ca21d8e979ffbc24171ac7539aca488bfc5732e264b644',
  shared: 'f972a3006469090dfbd1ae18019fcb709a8901f739d0d03d3e200d967ace26b8',
};

test('recognizes exact reviewed historical runtime fingerprints only for their own modules', () => {
  assert.equal(isKnownRuntimeFingerprint(
    'src/index.mjs',
    'f496ee45e25e55125c483b2cf5136c39caf927ab342218342b847f426c6c12eb'
  ), true);
  assert.equal(isKnownRuntimeFingerprint(
    'src/providers/orchestrator.mjs',
    '27c0d997a59008483ea42576e186154e02497e008da937ebce01c5a9500bcac6'
  ), true);
  assert.equal(isKnownRuntimeFingerprint(
    'src/providers/shared.mjs',
    'c1fb1498eecb0b64bd31c03edae46a2168f2be7308fbcf01ce55fdd1fdf548ee'
  ), true);
  assert.equal(isKnownRuntimeFingerprint('src/providers/orchestrator.mjs', previousHashes.orchestrator), true);
  assert.equal(isKnownRuntimeFingerprint('src/providers/shared.mjs', previousHashes.shared), true);
  assert.equal(isKnownRuntimeFingerprint('src/index.mjs','34b48a5465bfc12a6ea373b46448c9cfbc0c31bb11decb90744242dab7db855f'),true);
  assert.equal(isKnownRuntimeFingerprint('src/client-actions.mjs','12ecffca67a62dbeadada5e6c07ef62ee4eecfa55649a78a36a88f8ffa8229c1'),true);
  assert.equal(isKnownRuntimeFingerprint('src/providers/orchestrator.mjs','a04d5b3b22cd06edaec23b709bc39f55813f311f22f10432f21886a5c1a38cae'),true);
  assert.equal(isKnownRuntimeFingerprint('src/telemetry.mjs','637b02ee342c92bacea77006e4fe7dad79b11f5a37017e870811fa9eaece30d0'),true);
});

test('does not recognize a different fingerprint or a hash under the wrong module', () => {
  const indexHash = 'f496ee45e25e55125c483b2cf5136c39caf927ab342218342b847f426c6c12eb';
  assert.equal(isKnownRuntimeFingerprint('src/providers/shared.mjs', indexHash), false);
  assert.equal(isKnownRuntimeFingerprint('src/providers/orchestrator.mjs', previousHashes.shared), false);
  assert.equal(isKnownRuntimeFingerprint('src/providers/shared.mjs', previousHashes.orchestrator), false);
  assert.equal(isKnownRuntimeFingerprint('src/index.mjs', 'a'.repeat(64)), false);
  assert.equal(isKnownRuntimeFingerprint('../src/index.mjs', indexHash), false);
});

test('matches only the exact paired 1.12.31 Copilot provider-runtime repair profile', async () => {
  const orchestrator = await fs.readFile(path.join(predecessor, 'src/providers/orchestrator.mjs'), 'utf8');
  const shared = await fs.readFile(path.join(predecessor, 'src/providers/shared.mjs'), 'utf8');
  const changes = [
    { file: 'src/providers/orchestrator.mjs', oldSource: orchestrator },
    { file: 'src/providers/shared.mjs', oldSource: shared },
  ];
  assert.deepEqual(reviewedLocalCopilotRepairProfile(changes), {
    id: 'factory-1.12.31-provider-runtime',
    files: ['src/providers/orchestrator.mjs', 'src/providers/shared.mjs'],
    exactFingerprintsVerified: 2,
    optionalExamplesDataAddition: false,
  });
  assert.equal(reviewedLocalCopilotRepairProfile([
    ...changes,
    { file: 'src/index.mjs', oldSource: 'a customized file' },
  ]), null);
  assert.equal(reviewedLocalCopilotRepairProfile([
    { file: 'src/providers/orchestrator.mjs', oldSource: orchestrator },
    { file: 'src/providers/shared.mjs', oldSource: shared + '\n// local edit' },
  ]), null);
  assert.equal(reviewedLocalCopilotRepairProfile([
    ...changes,
    { file: 'src/examples-data.mjs', oldSource: null },
  ]).optionalExamplesDataAddition, true);
});

test('matches only the exact Factory 1.12.40 context-optimization predecessor and its two new modules', async () => {
  const predecessorFiles = [
    'src/index.mjs','src/client-actions.mjs','src/examples.mjs',
    'src/providers/orchestrator.mjs','src/telemetry.mjs'
  ];
  const changes = [];
  for (const file of predecessorFiles) {
    changes.push({file,oldSource:await fs.readFile(path.join(predecessor140,file),'utf8')});
  }
  changes.push({file:'src/context-builder.mjs',oldSource:null});
  changes.push({file:'src/context-retrieval.mjs',oldSource:null});
  assert.deepEqual(reviewedLocalCopilotRepairProfile(changes),{
    id:'factory-1.12.40-context-optimization',
    files:predecessorFiles,
    addedFiles:['src/context-builder.mjs','src/context-retrieval.mjs'],
    exactFingerprintsVerified:5,
    optionalExamplesDataAddition:false
  });
  assert.equal(reviewedLocalCopilotRepairProfile([...changes,{file:'src/operations.mjs',oldSource:'custom'}]),null);
  assert.equal(reviewedLocalCopilotRepairProfile(changes.map(change=>change.file==='src/index.mjs'
    ? {...change,oldSource:change.oldSource+'\\n// local customization'} : change)),null);
});

test('upgrades exact Factory 1.12.40 source plus missing context modules with backup and verification', async t => {
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'falco-runtime-1-12-40-'));
  t.after(()=>fs.rm(temp,{recursive:true,force:true}));
  const output=path.join(temp,'falco-studio-copilot');
  const predecessorFiles=new Set([
    'src/index.mjs','src/client-actions.mjs','src/examples.mjs','src/providers/orchestrator.mjs','src/telemetry.mjs'
  ]);
  for(const file of runtimeFiles){
    if(file==='src/context-builder.mjs'||file==='src/context-retrieval.mjs')continue;
    const target=path.join(output,file);
    const source=predecessorFiles.has(file)?path.join(predecessor140,file):path.join(root,'templates/worker',file);
    await fs.mkdir(path.dirname(target),{recursive:true});
    await fs.copyFile(source,target);
  }
  await fs.copyFile(path.join(root,'templates/worker/src/examples-data.mjs'),path.join(output,'src/examples-data.mjs'));
  await fs.writeFile(path.join(output,'wrangler.json'),JSON.stringify({main:'src/index.mjs'}));
  const project={output};
  const plan=await planRuntimeUpgrade(project);
  assert.equal(plan.needed,true);
  assert.deepEqual(plan.changes.map(change=>change.file).sort(),[
    'src/client-actions.mjs','src/context-builder.mjs','src/context-retrieval.mjs','src/examples.mjs',
    'src/index.mjs','src/providers/orchestrator.mjs','src/telemetry.mjs'
  ]);
  assert.equal(reviewedLocalCopilotRepairProfile(plan.changes).id,'factory-1.12.40-context-optimization');
  const result=await applyRuntimeUpgrade(project,plan,randomUUID());
  assert.equal(result.upgraded,true);
  assert.equal((await fs.readFile(path.join(output,'src/context-builder.mjs'),'utf8')).includes('buildPromptContext'),true);
  await verifyKnownRuntime(root,project);
  assert.equal((await planRuntimeUpgrade(project)).needed,false);
  const manifest=JSON.parse(await fs.readFile(path.join(output,'.falco-runtime.json'),'utf8'));
  assert.equal(manifest.version,'1.16.2');
});

test('migrates an exact 1.12.31 runtime with backup and passes strict Factory template verification', async t => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'falco-runtime-1-12-31-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const output = path.join(temp, 'falco-studio-copilot');

  for (const file of runtimeFiles) {
    const target = path.join(output, file);
    const source = file === 'src/providers/orchestrator.mjs' || file === 'src/providers/shared.mjs'
      ? path.join(predecessor, file)
      : path.join(root, 'templates/worker', file);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.copyFile(source, target);
  }
  await fs.copyFile(
    path.join(root, 'templates/worker/src/examples-data.mjs'),
    path.join(output, 'src/examples-data.mjs')
  );
  await fs.writeFile(path.join(output, 'wrangler.json'), JSON.stringify({ main: 'src/index.mjs' }));

  const project = { output };
  const plan = await planRuntimeUpgrade(project);
  assert.equal(plan.needed, true);
  assert.deepEqual(plan.changes.map(change => change.file).sort(), [
    'src/providers/orchestrator.mjs',
    'src/providers/shared.mjs',
  ]);
  assert.equal(reviewedLocalCopilotRepairProfile(plan.changes).id, 'factory-1.12.31-provider-runtime');

  const backupId = randomUUID();
  const result = await applyRuntimeUpgrade(project, plan, backupId);
  assert.equal(result.upgraded, true);
  assert.deepEqual(result.files.sort(), ['src/providers/orchestrator.mjs', 'src/providers/shared.mjs']);
  assert.equal(await fs.readFile(path.join(result.backupDir, 'src/providers/orchestrator.mjs'), 'utf8'),
    await fs.readFile(path.join(predecessor, 'src/providers/orchestrator.mjs'), 'utf8'));
  assert.equal(await fs.readFile(path.join(result.backupDir, 'src/providers/shared.mjs'), 'utf8'),
    await fs.readFile(path.join(predecessor, 'src/providers/shared.mjs'), 'utf8'));

  await verifyKnownRuntime(root, project);
  assert.equal((await planRuntimeUpgrade(project)).needed, false);
  const manifest = JSON.parse(await fs.readFile(path.join(output, '.falco-runtime.json'), 'utf8'));
  assert.equal(manifest.version, RUNTIME_VERSION);
});

test('exact Factory 1.12.42 source set upgrades to full observability with backups',async t=>{
  const output=await fs.mkdtemp(path.join(os.tmpdir(),'falco-full-observability-upgrade-'));t.after(()=>fs.rm(output,{recursive:true,force:true}));
  const prior=new Set(['src/index.mjs','src/telemetry.mjs','src/providers/orchestrator.mjs','src/context-retrieval.mjs','src/client-actions.mjs']);
  for(const file of [...runtimeFiles,'src/examples-data.mjs']){const target=path.join(output,file);await fs.mkdir(path.dirname(target),{recursive:true});await fs.copyFile(path.join(root,file==='src/client-actions.mjs'?'lib/runtime/compatibility/factory-1.16.1':file==='src/context-retrieval.mjs'?'lib/runtime/compatibility/factory-1.16.0':prior.has(file)?'lib/runtime/compatibility/factory-1.15.0':'templates/worker',file),target);}
  await fs.writeFile(path.join(output,'wrangler.json'),JSON.stringify({main:'src/index.mjs'}));
  const project={output};const plan=await planRuntimeUpgrade(project);assert.deepEqual(new Set(plan.changes.map(c=>c.file)),prior);assert.equal(reviewedLocalCopilotRepairProfile(plan.changes).id,'factory-1.12.42-full-observability');
  const result=await applyRuntimeUpgrade(project,plan,randomUUID());assert.equal(result.upgraded,true);await verifyKnownRuntime(root,project);assert.equal((await planRuntimeUpgrade(project)).needed,false);
});

test('exact Worker runtime 1.16.0 source upgrades to the split-goal fix and customized source is refused',async t=>{
  const output=await fs.mkdtemp(path.join(os.tmpdir(),'falco-runtime-1-16-0-'));t.after(()=>fs.rm(output,{recursive:true,force:true}));
  const retained={'src/index.mjs':'1.16.0','src/context-retrieval.mjs':'1.16.0','src/client-actions.mjs':'1.16.1','src/providers/orchestrator.mjs':'1.16.1'},prior=Object.keys(retained);
  for(const file of [...runtimeFiles,'src/examples-data.mjs']){
    const target=path.join(output,file);await fs.mkdir(path.dirname(target),{recursive:true});
    await fs.copyFile(path.join(root,retained[file]?`lib/runtime/compatibility/factory-${retained[file]}`:'templates/worker',file),target);
  }
  await fs.writeFile(path.join(output,'wrangler.json'),JSON.stringify({main:'src/index.mjs'}));
  const project={output},retrieval=path.join(output,'src/context-retrieval.mjs'),original=await fs.readFile(retrieval,'utf8');
  await fs.writeFile(retrieval,original+'\n// local edit\n');
  await assert.rejects(planRuntimeUpgrade(project),/Customized or unknown Worker file/);
  await fs.writeFile(retrieval,original);
  const plan=await planRuntimeUpgrade(project);
  assert.deepEqual(plan.changes.map(change=>change.file).sort(),[...prior].sort());
  assert.equal(reviewedLocalCopilotRepairProfile(plan.changes).id,'runtime-1.16.0-split-goal');
  assert.equal((await applyRuntimeUpgrade(project,plan,randomUUID())).upgraded,true);
  await verifyKnownRuntime(root,project);
  assert.equal((await planRuntimeUpgrade(project)).needed,false);
});

test('exact Worker runtime 1.16.1 source upgrades to structured responses and customized source is refused',async t=>{
  const output=await fs.mkdtemp(path.join(os.tmpdir(),'falco-runtime-1-16-1-'));t.after(()=>fs.rm(output,{recursive:true,force:true}));
  const retained={'src/index.mjs':'1.16.1','src/client-actions.mjs':'1.16.1','src/providers/orchestrator.mjs':'1.16.1'},prior=Object.keys(retained);
  for(const file of [...runtimeFiles,'src/examples-data.mjs']){
    const target=path.join(output,file);await fs.mkdir(path.dirname(target),{recursive:true});
    await fs.copyFile(path.join(root,retained[file]?`lib/runtime/compatibility/factory-${retained[file]}`:'templates/worker',file),target);
  }
  await fs.writeFile(path.join(output,'wrangler.json'),JSON.stringify({main:'src/index.mjs'}));
  const project={output},retrieval=path.join(output,'src/client-actions.mjs'),original=await fs.readFile(retrieval,'utf8');
  await fs.writeFile(retrieval,original+'\n// local edit\n');
  await assert.rejects(planRuntimeUpgrade(project),/Customized or unknown Worker file/);
  await fs.writeFile(retrieval,original);
  const plan=await planRuntimeUpgrade(project);
  assert.deepEqual(plan.changes.map(change=>change.file).sort(),[...prior].sort());
  assert.equal(reviewedLocalCopilotRepairProfile(plan.changes).id,'runtime-1.16.1-response-format');
  assert.equal((await applyRuntimeUpgrade(project,plan,randomUUID())).upgraded,true);
  await verifyKnownRuntime(root,project);
  assert.equal((await planRuntimeUpgrade(project)).needed,false);
});
