import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {legacyCheckpointArtifactHashes} from '../../lib/projects/qualification-checkpoint-compat.mjs';
import {liveCheckpointPath,liveConfigurationFingerprint,writeLiveCheckpoint,inspectLiveCheckpoint} from '../../falco-qa/lib/live-checkpoint.mjs';

test('UI Intelligence action and qualification contract changes invalidate pre-change Live AI checkpoints',async t=>{
  const output=await fs.mkdtemp(path.join(os.tmpdir(),'falco-ui-intelligence-checkpoint-'));
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'falco-ui-intelligence-checkpoint-root-'));
  t.after(async()=>{await fs.rm(output,{recursive:true,force:true});await fs.rm(root,{recursive:true,force:true});});
  await fs.mkdir(path.join(output,'src'),{recursive:true});
  await fs.writeFile(path.join(output,'src','index.mjs'),'export default {fetch(){return new Response("ok")}};');
  const project={name:'falco-studio-copilot',folder:'falco-studio-copilot',accountId:'a'.repeat(32),authProfile:'',provider:'gemini',model:'gemini-3.5-flash-lite',
    fallbackEnabled:false,fallbackProvider:null,fallbackModel:null,fallbackOnRateLimit:false,fallbackChain:[],output};

  // UI Intelligence adds an action and changes the qualification suite. The
  // historical manifests intentionally no longer match the active semantics.
  const aliases=await legacyCheckpointArtifactHashes(project);
  assert.deepEqual(aliases,[]);

  const schedule={scenarioDelayMs:60000,turnDelayMs:3000,fallbackDelayMs:1000,adaptiveQuotaHandling:true,maxRetries:3,evaluator:{enabled:false}};
  const previousSuiteHash='b'.repeat(64);
  const previousArtifactHash='c'.repeat(64);
  await writeLiveCheckpoint(liveCheckpointPath(root,project.folder),{
    schemaVersion:1,worker:project.name,artifactHash:previousArtifactHash,suiteHash:previousSuiteHash,
    configHash:liveConfigurationFingerprint(project,schedule),scenarioDelayMs:schedule.scenarioDelayMs,
    turnDelayMs:schedule.turnDelayMs,fallbackDelayMs:schedule.fallbackDelayMs,adaptiveQuotaHandling:schedule.adaptiveQuotaHandling,
    maxRetries:schedule.maxRetries,evaluator:schedule.evaluator,calls:7,
    cases:[{id:'UC-ONE',repeat:1,status:'PASS',stepCount:1}],currentCase:'UC-TWO',phase:'interrupted',resumeEligible:true
  });

  const inspected=await inspectLiveCheckpoint({root,project,artifactHash:'d'.repeat(64),artifactHashAliases:aliases,suiteHash:'e'.repeat(64)});
  assert.equal(inspected.available,false);
  assert.equal(inspected.valid,false);
  assert.ok(inspected.mismatches.includes('candidate or Factory qualification revision'));
  assert.ok(inspected.mismatches.includes('TESTS.json suite'));
  assert.match(inspected.reason,/Completed scenario outcomes cannot be mixed/);
});
