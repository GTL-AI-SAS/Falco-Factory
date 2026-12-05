/** Translate Cloudflare Workers Settings API placement unions into Wrangler config shape.
 * The API may return targeted placement as { region }, { hostname }, or { host }.
 * Wrangler v4's config schema requires mode: "targeted" for those shapes.
 * API analysis metadata is not deploy configuration and is intentionally omitted.
 */
const PLACEMENT_METADATA = new Set(['last_analyzed_at', 'status']);
const PLACEMENT_TARGETS = ['region', 'hostname', 'host', 'target'];

function validatePlacementTarget(key, value) {
  if (key === 'target') {
    if (!Array.isArray(value) || value.length !== 1 || !value[0] || typeof value[0] !== 'object' || Array.isArray(value[0])) {
      throw new Error('Cloudflare returned an unsupported targeted placement target. Refresh was stopped before changing local files.');
    }
    const target = value[0];
    const fields = ['region', 'hostname', 'host'].filter(field => typeof target[field] === 'string' && target[field].trim());
    if (fields.length !== 1 || Object.keys(target).some(field => !['region', 'hostname', 'host'].includes(field))) {
      throw new Error('Cloudflare returned an invalid targeted placement target. Refresh was stopped before changing local files.');
    }
    return [{ [fields[0]]: target[fields[0]].trim() }];
  }
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`Cloudflare returned an invalid placement ${key}. Refresh was stopped before changing local files.`);
  }
  return value.trim();
}

export function normalizeCloudflarePlacement(raw) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Cloudflare returned an unsupported placement configuration. Refresh was stopped before changing local files.');
  }
  const meaningful = Object.fromEntries(Object.entries(raw).filter(([key]) => !PLACEMENT_METADATA.has(key)));
  if (!Object.keys(meaningful).length) return null;

  const mode = meaningful.mode;
  const targets = PLACEMENT_TARGETS.filter(key => Object.hasOwn(meaningful, key));
  const unknown = Object.keys(meaningful).filter(key => key !== 'mode' && !PLACEMENT_TARGETS.includes(key));
  if (unknown.length) {
    throw new Error(`Cloudflare returned unsupported placement fields (${unknown.slice(0, 5).join(', ')}). Refresh was stopped before changing local files.`);
  }

  if (mode === 'smart' && targets.length === 0) return { mode: 'smart' };
  if (mode !== undefined && mode !== 'targeted') {
    throw new Error('Cloudflare returned an unsupported placement mode. Refresh was stopped before changing local files.');
  }
  if (targets.length !== 1) {
    throw new Error('Cloudflare returned an incomplete or ambiguous targeted placement. Refresh was stopped before changing local files.');
  }
  const key = targets[0];
  return { mode: 'targeted', [key]: validatePlacementTarget(key, meaningful[key]) };
}

/** Apply only settings that remain valid in the pinned Wrangler v4 schema. */
export function applyCloudflareDeploymentSettings(config, settings = {}) {
  const placement = normalizeCloudflarePlacement(settings.placement);
  if (placement) config.placement = placement;
  else delete config.placement;
  // `usage_model` no longer has an effect and is no longer accepted by Wrangler v4.
  delete config.usage_model;
  return config;
}
