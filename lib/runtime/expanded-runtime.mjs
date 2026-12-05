import { smoke } from '../shared/smoke.mjs';
import { RUNTIME_VERSION } from './runtime-manifest.mjs';

export async function assertExpandedRuntime(url, project, smokeCheck = smoke) {
  try { await smokeCheck(new URL(url).origin,{business:project.business,expectedRuntime:RUNTIME_VERSION,chat:false,attempts:2}); }
  catch { throw Error('Expanded KV content requires the live Falco '+RUNTIME_VERSION+' runtime. Use Upgrade runtime in Manage and verify health before publishing the larger knowledge. No expanded KV value was written.'); }
}
