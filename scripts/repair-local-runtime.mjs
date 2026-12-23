#!/usr/bin/env node
/**
 * Local-only, exact-fingerprint repair for reviewed falco-studio-copilot runtime predecessors.
 * This script deliberately imports no Cloudflare client, Wrangler runner or deploy code.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { readProject } from '../lib/projects/projects.mjs';
import { withProjectLock } from '../lib/projects/project-files.mjs';
import { planRuntimeUpgrade, applyRuntimeUpgrade, reviewedLocalCopilotRepairProfile } from '../lib/runtime/runtime-upgrades.mjs';
import { verifyKnownRuntime } from '../lib/projects/qualification.mjs';
import { RUNTIME_VERSION } from '../lib/runtime/runtime-manifest.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const projectName = process.argv[2] && !process.argv[2].startsWith('--')
  ? process.argv[2]
  : 'falco-studio-copilot';
const apply = process.argv.includes('--apply');

if (projectName !== 'falco-studio-copilot') {
  throw new Error('This reviewed local-only repair is scoped exclusively to falco-studio-copilot.');
}

await withProjectLock(path.join(root, '.generated', projectName), async () => {
  const project = await readProject(root, projectName);
  const plan = await planRuntimeUpgrade(project);
  const changes = plan.changes ?? [];
  if (!plan.needed) {
    await verifyKnownRuntime(root, project);
    console.log(JSON.stringify({
      project: projectName,
      mode: apply ? 'APPLY_LOCAL_ONLY' : 'PLAN_ONLY',
      status: 'ALREADY_CURRENT',
      filesToUpdate: [],
      cloudflareCalls: 0,
      deploymentCalls: 0,
    }, null, 2));
    return;
  }
  const profile = reviewedLocalCopilotRepairProfile(changes);
  if (!profile) {
    throw new Error('Local-only repair stopped: the project does not match an exact reviewed Copilot runtime profile. Unknown, mixed or customized source is never overwritten. No files were modified.');
  }

  const summary = {
    project: projectName,
    mode: apply ? 'APPLY_LOCAL_ONLY' : 'PLAN_ONLY',
    reviewedProfile: profile.id,
    filesToUpdate: changes.map(item => item.file),
    exactFingerprintsVerified: profile.exactFingerprintsVerified,
    addedFiles: profile.addedFiles ?? [],
    optionalExamplesDataAddition: profile.optionalExamplesDataAddition,
    cloudflareCalls: 0,
    deploymentCalls: 0,
  };

  if (!apply) {
    console.log(JSON.stringify({ ...summary, status: 'PLAN_READY', nextCommand: 'npm run falco:runtime:repair-local -- --apply' }, null, 2));
    return;
  }

  const backupId = randomUUID();
  const result = await applyRuntimeUpgrade(project, plan, backupId);
  await verifyKnownRuntime(root, project);
  console.log(JSON.stringify({
    ...summary,
    status: 'UPDATED_AND_VERIFIED_LOCALLY',
    updatedFiles: result.files,
    backupId,
    backupDirectory: result.backupDir,
    runtimeVersion: RUNTIME_VERSION,
    technicalQualification: 'READY_TO_RERUN',
    cloudflareCalls: 0,
    deploymentCalls: 0,
  }, null, 2));
});
