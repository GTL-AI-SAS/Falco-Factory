import fs from 'node:fs/promises';
import path from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import {normalizeEvaluatorConfig} from './semantic-evaluator.mjs';
import {isValidScenarioRetryState} from './live-retry-policy.mjs';

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

const COMPLETED_CASE_ID = /^[A-Z0-9][A-Z0-9_-]{0,99}$/i;
const COMPLETED_STATUSES = new Set(['PASS','FAIL','INCONCLUSIVE']);
const EVALUATION_METHODS = new Set(['deterministic','ai']);
const DIAGNOSTIC_CATEGORIES = new Set(['infrastructure','configuration','reasoning','response_quality','evaluation']);
const ASSERTION_CODES = new Set([
  'step_count_mismatch','action_id_mismatch','action_params_mismatch','action_status_mismatch',
  'reply_includes_mismatch','reply_cancellation_missing','reply_no_side_effects_missing',
  'reply_assertion_unsupported','unexpected_action','continued_after_cancelled_action',
  'reply_meaning_unresolved','reply_contradictory_side_effects','reply_contradictory_cancellation','any_of_assertion_unmatched'
]);

function normalizeCompletedAttempt(item, expectedAttempt) {
  if (!item || typeof item !== 'object' || Array.isArray(item) || item.attempt !== expectedAttempt ||
      !COMPLETED_STATUSES.has(item.status)) return null;
  const normalized = {attempt:expectedAttempt,status:item.status};
  if (item.evaluationMethod !== undefined) {
    if (!EVALUATION_METHODS.has(item.evaluationMethod)) return null;
    normalized.evaluationMethod = item.evaluationMethod;
  }
  // Per-attempt error text and diagnostics are deliberately not checkpointed.
  // The final outcome keeps only bounded diagnostic identifiers at case level.
  return normalized;
}

/** Return a content-free, bounded summary of one completed scenario outcome. */
export function normalizeCompletedScenario(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item) ||
      typeof item.id !== 'string' || !COMPLETED_CASE_ID.test(item.id) ||
      !Number.isSafeInteger(item.repeat) || item.repeat < 1 || item.repeat > 5 ||
      !COMPLETED_STATUSES.has(item.status)) return null;

  const normalized = {id:item.id,repeat:item.repeat,status:item.status};
  if (item.stepCount !== undefined) {
    if (!Number.isSafeInteger(item.stepCount) || item.stepCount < 0 || item.stepCount > 5) return null;
    normalized.stepCount = item.stepCount;
  }
  if (item.evaluationMethod !== undefined) {
    if (!EVALUATION_METHODS.has(item.evaluationMethod)) return null;
    normalized.evaluationMethod = item.evaluationMethod;
  }
  if (item.attemptCount !== undefined) {
    if (!Number.isSafeInteger(item.attemptCount) || ![1,2,3].includes(item.attemptCount)) return null;
    normalized.attemptCount = item.attemptCount;
  }
  if (item.flakyRecovered !== undefined) {
    if (typeof item.flakyRecovered !== 'boolean') return null;
    normalized.flakyRecovered = item.flakyRecovered;
  }
  if (item.attemptHistory !== undefined) {
    if (!Array.isArray(item.attemptHistory) || item.attemptHistory.length < 1 || item.attemptHistory.length > 3) return null;
    const history = item.attemptHistory.map((attempt,index) => normalizeCompletedAttempt(attempt,index+1));
    if (history.some(attempt => !attempt) ||
        (normalized.attemptCount !== undefined && history.length !== normalized.attemptCount) ||
        history.at(-1).status !== item.status) return null;
    if (history.length === 1 && !['PASS','INCONCLUSIVE'].includes(history[0].status)) return null;
    if (history.length === 2 && (history[0].status !== 'FAIL' || !['FAIL','INCONCLUSIVE'].includes(history[1].status))) return null;
    if (history.length === 3 && (history[0].status !== 'FAIL' || history[1].status !== 'PASS')) return null;
    normalized.attemptHistory = history;
  }

  if (item.diagnosticCategory !== undefined) {
    if (!DIAGNOSTIC_CATEGORIES.has(item.diagnosticCategory)) return null;
    normalized.diagnosticCategory = item.diagnosticCategory;
  }
  if (item.diagnosticStage !== undefined) {
    if (typeof item.diagnosticStage !== 'string' || !/^[a-z0-9_-]{1,60}$/i.test(item.diagnosticStage)) return null;
    normalized.diagnosticStage = item.diagnosticStage;
  }
  if (item.assertionFailures !== undefined) {
    if (!Array.isArray(item.assertionFailures) || item.assertionFailures.length > 32 ||
        item.assertionFailures.some(code => !ASSERTION_CODES.has(code))) return null;
    normalized.assertionFailures = [...new Set(item.assertionFailures)].slice(0,10);
  }

  if (item.status === 'PASS') {
    if (normalized.attemptCount !== undefined && normalized.flakyRecovered !== (normalized.attemptCount === 3)) return null;
    if (normalized.attemptCount === 2) return null;
    if (normalized.flakyRecovered === true && normalized.attemptCount !== 3) return null;
  } else {
    // Terminal non-passing outcomes are only resumable when their exact bounded
    // attempt history is retained. They are restored, never silently promoted.
    if (!Number.isSafeInteger(normalized.attemptCount) || !normalized.attemptHistory ||
        (item.status === 'FAIL' && normalized.attemptCount === 1) || normalized.flakyRecovered === true) return null;
  }
  return normalized;
}

/** Restore completed scenario keys and gate flags from a validated checkpoint. */
export function restoreLiveScenarioState(cases = []) {
  const completed = Array.isArray(cases) ? cases : [];
  return {
    completedKeys:new Set(completed.map(item => `${item.repeat}:${item.id}`)),
    hasFailure:completed.some(item => item.status === 'FAIL'),
    hasInconclusive:completed.some(item => item.status === 'INCONCLUSIVE')
  };
}

export function liveConfigurationFingerprint(project, schedule = null) {
  return digest({
    worker: project?.name ?? null,
    provider: project?.provider ?? null,
    model: project?.model ?? null,
    fallbackEnabled: project?.fallbackEnabled === true,
    fallbackProvider: project?.fallbackProvider ?? null,
    fallbackModel: project?.fallbackModel ?? null,
    fallbackOnRateLimit: project?.fallbackOnRateLimit === true,
    fallbackChain: Array.isArray(project?.fallbackChain) ? project.fallbackChain.map(({provider,model,secretBinding,onRateLimit}) => ({provider,model,secretBinding,onRateLimit: onRateLimit === true})) : [],
    schedule: schedule && typeof schedule === 'object' ? {
      scenarioDelayMs:schedule.scenarioDelayMs,
      turnDelayMs:schedule.turnDelayMs,
      fallbackDelayMs:schedule.fallbackDelayMs,
      adaptiveQuotaHandling:schedule.adaptiveQuotaHandling,
      maxRetries:schedule.maxRetries,
      evaluator:schedule.evaluator??{enabled:false}
    } : null
  });
}

export function liveProviderConfigurationFingerprint(project) {
  return digest({
    worker:project?.name??null,
    provider:project?.provider??null,
    model:project?.model??null,
    fallbackEnabled:project?.fallbackEnabled===true,
    fallbackProvider:project?.fallbackProvider??null,
    fallbackModel:project?.fallbackModel??null,
    fallbackOnRateLimit:project?.fallbackOnRateLimit===true,
    fallbackChain:Array.isArray(project?.fallbackChain)?project.fallbackChain.map(({provider,model,secretBinding,onRateLimit})=>({provider,model,secretBinding,onRateLimit:onRateLimit===true})):[]
  });
}

export function liveScheduleFingerprint(schedule) {
  return digest(schedule&&typeof schedule==='object'?{
    scenarioDelayMs:schedule.scenarioDelayMs,
    turnDelayMs:schedule.turnDelayMs,
    fallbackDelayMs:schedule.fallbackDelayMs,
    adaptiveQuotaHandling:schedule.adaptiveQuotaHandling,
    maxRetries:schedule.maxRetries,
    evaluator:schedule.evaluator??{enabled:false}
  }:null);
}

export function liveCheckpointPath(root, folder) {
  if (typeof folder !== 'string' || !/^[a-z][a-z0-9-]{1,61}[a-z0-9]$/.test(folder)) throw new Error('Invalid Live AI checkpoint folder.');
  return path.join(root, '.falco-operations', 'qualification-runs', folder, 'live-checkpoint.json');
}

export async function writeLiveCheckpoint(file, data) {
  const directory = path.dirname(file);
  await fs.mkdir(directory, { recursive:true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temp, JSON.stringify(data), { flag:'wx', mode:0o600 });
    await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, { force:true }).catch(() => {});
  }
}

export async function readLiveCheckpoint(file) {
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 512_000) return null;
    const value = JSON.parse(await fs.readFile(file, 'utf8'));
    if (!value || ![1,2].includes(value.schemaVersion) || !Array.isArray(value.cases) ||
        !Number.isSafeInteger(value.calls) || value.calls < 0 ||
        typeof value.worker !== 'string' || typeof value.artifactHash !== 'string' ||
        typeof value.suiteHash !== 'string' || typeof value.configHash !== 'string' ||
        (value.schemaVersion===2 && (typeof value.providerConfigHash!=='string'||typeof value.scheduleHash!=='string')) ||
        (value.retryState!==undefined&&!isValidScenarioRetryState(value.retryState))) return null;
    return value;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    return null;
  }
}

function validProviderTimestampMap(value) {
  if (value === undefined) return true; // Backward-compatible with v1 checkpoints.
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.entries(value).every(([provider,timestamp]) =>
    ['gemini','openai','anthropic'].includes(provider) && Number.isSafeInteger(timestamp) && timestamp >= 0);
}

export function validateLiveCheckpoint(checkpoint, { worker, artifactHash, artifactHashAliases = [], suiteHash, configHash, providerConfigHash, scheduleHash } = {}) {
  if (!checkpoint) return { valid:false, checkpointFound:false, reason:'No saved Live AI checkpoint exists.' };
  const completedCases=Array.isArray(checkpoint.cases)?checkpoint.cases:[];
  const metadata={checkpointFound:true,completedCases:completedCases.length,completedPassed:completedCases.filter(item=>item?.status==='PASS').length,
    completedFailed:completedCases.filter(item=>item?.status==='FAIL').length,completedInconclusive:completedCases.filter(item=>item?.status==='INCONCLUSIVE').length,
    calls:Number.isSafeInteger(checkpoint.calls)?checkpoint.calls:0,currentCase:checkpoint.currentCase??null,
    updatedAt:checkpoint.updatedAt??null,phase:checkpoint.phase??null,resumeEligible:checkpoint.resumeEligible===true};
  const mismatches=[];
  if(checkpoint.worker!==worker)mismatches.push('Worker identity');
  const compatibleAlias=Array.isArray(artifactHashAliases)?artifactHashAliases.find(item=>item&&item.artifactHash===checkpoint.artifactHash):null;
  if(checkpoint.artifactHash!==artifactHash&&!compatibleAlias)mismatches.push('candidate or Factory qualification revision');
  if(checkpoint.suiteHash!==suiteHash)mismatches.push('TESTS.json suite');
  if(checkpoint.schemaVersion===2){
    if(providerConfigHash&&checkpoint.providerConfigHash!==providerConfigHash)mismatches.push('primary/fallback provider configuration');
    if(scheduleHash&&checkpoint.scheduleHash!==scheduleHash)mismatches.push('pacing or evaluator settings');
  }else if(checkpoint.configHash!==configHash){
    mismatches.push('provider configuration or pacing/evaluator settings (legacy checkpoint)');
  }
  if (mismatches.length) return { valid:false, ...metadata, mismatches, reason:`Cannot resume this checkpoint because ${mismatches.join(', ')} changed. Completed scenario outcomes cannot be mixed with a different qualification configuration.` };
  if (checkpoint.resumeEligible !== true) {
    const reason=checkpoint.phase==='failed'
      ? 'The previous qualification run is complete. Its final PASS/FAIL/INCONCLUSIVE outcomes are retained, but there are no remaining scenarios to resume.'
      : 'This checkpoint was marked non-resumable by the runner revision that created it. Start a fresh qualification run.';
    return { valid:false, ...metadata, reason };
  }
  if(checkpoint.retryState!==undefined&&(!isValidScenarioRetryState(checkpoint.retryState)||checkpoint.currentCase!==checkpoint.retryState.caseId)){
    return {valid:false,...metadata,reason:'The saved scenario retry state is invalid or does not match the interrupted scenario.'};
  }
  if (!Number.isSafeInteger(checkpoint.calls) || checkpoint.calls < 0 || checkpoint.calls > 500 ||
      (checkpoint.lastRequestStartedAt !== undefined && (!Number.isSafeInteger(checkpoint.lastRequestStartedAt) || checkpoint.lastRequestStartedAt < 0)) ||
      !validProviderTimestampMap(checkpoint.lastRequestStartedByProvider) || !validProviderTimestampMap(checkpoint.providerCooldowns)) {
    return { valid:false, ...metadata, reason:'The saved checkpoint contains invalid request pacing or budget state.' };
  }
  if (checkpoint.cases.some(item => {const normalized=normalizeCompletedScenario(item);return !normalized||!isDeepStrictEqual(normalized,item);})) {
    return { valid:false, ...metadata, reason:'The saved checkpoint contains an invalid completed scenario record or attempt history.' };
  }
  const keys = checkpoint.cases.map(item => `${item.repeat}:${item.id}`);
  if (new Set(keys).size !== keys.length) return { valid:false, ...metadata, reason:'The saved checkpoint contains duplicate scenario records.' };
  return { valid:true, ...metadata, resumeEligible:true, ...(compatibleAlias?.factoryVersion?{legacyFactoryRevision:compatibleAlias.factoryVersion}:{}) };
}

export async function inspectLiveCheckpoint({ root, project, artifactHash, artifactHashAliases = [], suiteHash }) {
  const file = liveCheckpointPath(root, project?.folder);
  const checkpoint = await readLiveCheckpoint(file);
  if(!checkpoint)return {available:false,checkpointFound:false,valid:false,reason:'No saved Live AI checkpoint exists.'};
  let schedule=null;
  try{
    if(Number.isInteger(checkpoint.scenarioDelayMs))schedule={scenarioDelayMs:checkpoint.scenarioDelayMs,turnDelayMs:checkpoint.turnDelayMs,fallbackDelayMs:checkpoint.fallbackDelayMs,
      adaptiveQuotaHandling:checkpoint.adaptiveQuotaHandling,maxRetries:checkpoint.maxRetries,
      evaluator:normalizeEvaluatorConfig(checkpoint.evaluator,project)};
    else if(checkpoint.schemaVersion===2)throw Error('Missing saved schedule.');
  }catch{
    return {available:false,checkpointFound:true,valid:false,completedCases:checkpoint.cases?.length??0,
      completedPassed:checkpoint.cases?.filter(item=>item?.status==='PASS').length??0,
      completedFailed:checkpoint.cases?.filter(item=>item?.status==='FAIL').length??0,
      completedInconclusive:checkpoint.cases?.filter(item=>item?.status==='INCONCLUSIVE').length??0,
      calls:checkpoint.calls??0,resumeEligible:checkpoint.resumeEligible===true,currentCase:checkpoint.currentCase??null,updatedAt:checkpoint.updatedAt??null,
      reason:'The saved evaluator configuration is incompatible with the current provider configuration. Start a fresh qualification run.'};
  }
  const validation = validateLiveCheckpoint(checkpoint, {
    worker:project?.name, artifactHash, artifactHashAliases, suiteHash, configHash:liveConfigurationFingerprint(project,schedule),
    providerConfigHash:liveProviderConfigurationFingerprint(project),scheduleHash:liveScheduleFingerprint(schedule)
  });
  return { available:validation.valid, ...validation,
    ...(checkpoint.retryState?{pendingScenarioAttempt:checkpoint.retryState.nextAttempt,
      pendingScenarioAttemptsCompleted:checkpoint.retryState.attempts.map(item=>({attempt:item.attempt,status:item.status}))}:{}),
    ...(schedule?{schedule}:{}) };
}
