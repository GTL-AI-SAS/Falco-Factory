import {normalizeTelemetry} from '../../templates/worker/src/telemetry.mjs';
import {createHash} from 'node:crypto';
export {normalizeTelemetry};
export function legacyTelemetry(wrangler) {
  if (wrangler.vars?.FALCO_TELEMETRY_CONFIG) return normalizeTelemetry(JSON.parse(wrangler.vars.FALCO_TELEMETRY_CONFIG),{allowExpired:true});
  const o=wrangler.observability;
  return normalizeTelemetry({profile:o?.enabled?'detailed':'off',samplingRate:o?.head_sampling_rate??0.1,capture:{traces:o?.traces?.enabled===true,invocationLogs:o?.logs?.invocation_logs===true}});
}
export function applyTelemetry(wrangler, raw) {
  const cfg=normalizeTelemetry(raw,{allowExpired:true});
  const enabled=cfg.profile!=='off';
  wrangler.observability=enabled?{enabled:true,head_sampling_rate:cfg.samplingRate,logs:{enabled:true,invocation_logs:cfg.capture.invocationLogs},traces:{enabled:cfg.capture.traces,head_sampling_rate:cfg.samplingRate}}:{enabled:false};
  wrangler.vars??={};
  Object.assign(wrangler.vars,{FALCO_TELEMETRY:String(enabled),FALCO_TELEMETRY_CONFIG:JSON.stringify(cfg),FALCO_WORKER_NAME:wrangler.name});
  return wrangler;
}
// A fingerprint of non-secret deployed settings, not proof of artifact/remote identity.
export function updateTelemetryFingerprint(wrangler) {
  const vars={...wrangler.vars};delete vars.FALCO_CONFIG_SHA;
  // Avoid hashing arbitrary secret-like variables. Only Factory-managed non-secret fields.
  const allowed=Object.fromEntries(Object.entries(vars).filter(([k])=>['BUSINESS_NAME','PROVIDER','MODEL','KNOWLEDGE_MODE','ALLOWED_ORIGINS','CLIENT_ACTIONS_JSON','FALCO_TELEMETRY_CONFIG','FALCO_RUNTIME_MANIFEST_SHA','FALCO_EXAMPLES_SHA','FALCO_FALLBACK_CHAIN_JSON','FALCO_FALLBACK_ENABLED','FALCO_FALLBACK_PROVIDER','FALCO_FALLBACK_MODEL'].includes(k)));
  wrangler.vars.FALCO_CONFIG_SHA=createHash('sha256').update(JSON.stringify({name:wrangler.name,account:wrangler.account_id,vars:allowed,observability:wrangler.observability})).digest('hex');
}

// Explicit local-only candidate edit; no remote reads, writes or deployment.
export async function saveTelemetryCandidate(project, raw) {
  const {default:fs}=await import('node:fs/promises');
  const {default:path}=await import('node:path');
  const {atomicJson,withProjectLock,optionalStat,assertNoPendingTransaction}=await import('./project-files.mjs');
  return withProjectLock(project.output,async()=>{
    await assertNoPendingTransaction(project.output);
    const {readProjectAt}=await import('./projects.mjs');
    const current=await readProjectAt(project.output,project.folder);
    if(current.revision!==project.revision)throw Error('Candidate changed. Reload before saving telemetry.');
    const cfg=normalizeTelemetry(raw);
    if(!(await optionalStat(path.join(project.output,'src/telemetry.mjs')))?.isFile())throw Error('Regenerate or upgrade the local candidate runtime before saving the new profile.');
    if(cfg.profile==='full'&&!(await fs.readFile(path.join(project.output,'src/telemetry.mjs'),'utf8')).includes('createInteractionEvidence'))throw Error('Upgrade the local Worker runtime before enabling Full Fidelity.');
    const f=path.join(project.output,'wrangler.json');
    const wrangler=JSON.parse(await fs.readFile(f,'utf8'));
    if(wrangler.name!==project.name||wrangler.account_id!==project.accountId)throw Error('Candidate identity changed.');
    applyTelemetry(wrangler,cfg);updateTelemetryFingerprint(wrangler);
    await atomicJson(f,wrangler);
    return readProjectAt(project.output,project.folder);
  });
}
