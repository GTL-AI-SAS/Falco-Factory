const PROVIDERS = new Set(['openai','gemini','anthropic']);
const MODEL_ID = /^[\w.:-]{2,100}$/;
const BINDINGS = Object.freeze(['FALCO_FALLBACK_1_API_KEY','FALCO_FALLBACK_2_API_KEY','FALCO_FALLBACK_3_API_KEY']);

/** Resolve only non-secret project settings and request-scoped local credentials. */
export function resolveFallbackQualification(project, env = process.env) {
  if (project?.fallbackEnabled !== true) return { enabled:false, entries:[], credentials:{}, missing:[] };
  let entries;
  if (Array.isArray(project.fallbackChain) && project.fallbackChain.length) {
    entries = project.fallbackChain.map((entry,index) => ({
      provider:entry.provider, model:entry.model, secretBinding:entry.secretBinding || BINDINGS[index], onRateLimit:entry.onRateLimit === true,
    }));
  } else {
    entries = [{ provider:project.fallbackProvider, model:project.fallbackModel, secretBinding:'FALLBACK_API_KEY', onRateLimit:project.fallbackOnRateLimit === true }];
  }
  if (!entries.length || entries.length > 3 || entries.some((entry,index) =>
    !PROVIDERS.has(entry.provider) || !MODEL_ID.test(entry.model || '') ||
    (entry.secretBinding !== 'FALLBACK_API_KEY' && entry.secretBinding !== BINDINGS[index]) ||
    typeof entry.onRateLimit !== 'boolean')) {
    return { enabled:true, valid:false, entries:[], credentials:{}, missing:[], reason:'invalid_fallback_configuration' };
  }
  const credentials = {};
  const missing = [];
  for (const entry of entries) {
    const value = env[entry.secretBinding] || (entry.secretBinding === 'FALLBACK_API_KEY' ? env.FALCO_FALLBACK_API_KEY : '');
    if (typeof value === 'string' && value.length > 0 && value.length <= 1024 && !/[\r\n\0]/.test(value)) credentials[entry.secretBinding] = value;
    else missing.push(entry.secretBinding);
  }
  return { enabled:true, valid:true, entries, credentials, missing };
}

export function fallbackProbeRequestCount(plan) {
  if (!plan?.enabled || !plan.valid) return 0;
  const tiers=plan.entries.length;
  // Each ordered tier probe uses synthetic failures for the primary and any
  // preceding tiers, then makes one real request to the target fallback tier.
  // Synthetic failures do not contact a provider and must not consume quota.
  // The optional 429 probe likewise simulates the primary 429 and makes one
  // real request to the opted-in fallback provider.
  return tiers + (plan.entries.some(entry => entry.onRateLimit) ? 1 : 0);
}

export function assertFallbackProbeResult(result, { primaryProvider, primaryModel, target, preceding = [] }) {
  const diagnostics = result?.body?.providerDiagnostics;
  const attempts = diagnostics?.attempts;
  if (result?.httpStatus !== 200 || !diagnostics || !Array.isArray(attempts)) return { pass:false, reason:'fallback_probe_http_or_diagnostics_missing' };
  const expected = [{provider:primaryProvider,model:primaryModel,fallback:false},
    ...preceding.map(entry=>({provider:entry.provider,model:entry.model,fallback:true})),
    {provider:target.provider,model:target.model,fallback:true}];
  if (diagnostics.fallbackEnabled !== true || diagnostics.fallbackAttempted !== true || diagnostics.fallbackUsed !== true ||
      diagnostics.finalProvider !== target.provider || attempts.length !== expected.length) return {pass:false,reason:'fallback_diagnostics_incomplete'};
  for (let i=0;i<expected.length;i++) {
    const actual=attempts[i], wanted=expected[i];
    if (actual.provider!==wanted.provider || actual.model!==wanted.model || actual.fallback!==wanted.fallback) {
      return {pass:false,reason:'fallback_attempt_order_mismatch'};
    }
    if (i<expected.length-1 && actual.status!=='failure') return {pass:false,reason:'preceding_provider_did_not_fail'};
    if (i===expected.length-1 && actual.status!=='success') return {pass:false,reason:'fallback_tier_did_not_succeed'};
  }
  return {pass:true, finalProvider:diagnostics.finalProvider, attemptCount:attempts.length,
    fallbackTier:diagnostics.fallbackTier, totalDurationMs:diagnostics.totalDurationMs};
}

export function assertRateLimitFallbackResult(result, { primaryProvider, primaryModel, target }) {
  const diagnostics=result?.body?.providerDiagnostics;
  const attempts=diagnostics?.attempts;
  if(result?.httpStatus!==200||!diagnostics||!Array.isArray(attempts))return {pass:false,reason:'rate_limit_probe_http_or_diagnostics_missing'};
  if(diagnostics.fallbackUsed!==true||diagnostics.fallbackAttempted!==true||diagnostics.finalProvider!==target.provider)return {pass:false,reason:'rate_limit_fallback_not_used'};
  if(attempts[0]?.provider!==primaryProvider||attempts[0]?.model!==primaryModel||attempts[0]?.errorCode!=='provider_rate_limited')return {pass:false,reason:'primary_rate_limit_not_observed'};
  const success=attempts.at(-1);
  if(success?.provider!==target.provider||success?.model!==target.model||success?.status!=='success'||success?.fallback!==true)return {pass:false,reason:'rate_limit_fallback_target_mismatch'};
  return {pass:true,finalProvider:diagnostics.finalProvider,attemptCount:attempts.length,totalDurationMs:diagnostics.totalDurationMs};
}
