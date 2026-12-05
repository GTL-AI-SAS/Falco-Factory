export const FALLBACK_SECRET_BINDINGS = Object.freeze([
  'FALCO_FALLBACK_1_API_KEY',
  'FALCO_FALLBACK_2_API_KEY',
  'FALCO_FALLBACK_3_API_KEY',
]);

const PROVIDERS = new Set(['openai', 'gemini', 'anthropic']);
const MODEL_ID = /^[\w.:-]{2,100}$/;
const SECRET_VALUE = value => typeof value === 'string' && value.length > 0 && value.length <= 1024 && !/[\r\n\0]/.test(value);

/** Normalize the non-secret ordered fallback configuration shared by Studio and the Worker. */
export function normalizeFallbackChain(raw, { allowEmpty = true } = {}) {
  if (raw === undefined || raw === null) raw = [];
  if (!Array.isArray(raw) || raw.length > FALLBACK_SECRET_BINDINGS.length || (!allowEmpty && raw.length < 1)) {
    throw new Error(`Fallback chain must contain ${allowEmpty ? 'up to' : 'one to'} three entries.`);
  }
  return raw.map((entry, index) => {
    const expectedBinding = FALLBACK_SECRET_BINDINGS[index];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) ||
        Object.keys(entry).some(key => !['provider', 'model', 'secretBinding', 'onRateLimit'].includes(key)) ||
        !PROVIDERS.has(entry.provider) || typeof entry.model !== 'string' || !MODEL_ID.test(entry.model) ||
        entry.secretBinding !== expectedBinding ||
        (entry.onRateLimit !== undefined && typeof entry.onRateLimit !== 'boolean')) {
      throw new Error(`Fallback chain entry ${index + 1} must use a supported provider/model and the exact ${expectedBinding} secret binding.`);
    }
    return {
      provider: entry.provider,
      model: entry.model,
      secretBinding: expectedBinding,
      ...(entry.onRateLimit === true ? { onRateLimit: true } : {}),
    };
  });
}

/** Validate request-scoped credentials without retaining unknown keys or secret-shaped fields. */
export function normalizeFallbackChainKeys(raw) {
  if (raw === undefined || raw === null) return {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
      (Object.getPrototypeOf(raw) !== Object.prototype && Object.getPrototypeOf(raw) !== null)) {
    throw new Error('Ordered fallback credentials must be a plain object.');
  }
  const result = {};
  for (const [binding, value] of Object.entries(raw)) {
    if (!FALLBACK_SECRET_BINDINGS.includes(binding) || !SECRET_VALUE(value)) {
      throw new Error('Invalid ordered fallback credential format.');
    }
    result[binding] = value;
  }
  return result;
}

/** Return only bindings whose provider and model still match the previous configuration. */
export function unchangedFallbackBindings(previous, next) {
  const oldChain = normalizeFallbackChain(previous);
  const newChain = normalizeFallbackChain(next);
  return newChain
    .filter(entry => oldChain.some(old => old.secretBinding === entry.secretBinding &&
      old.provider === entry.provider && old.model === entry.model))
    .map(entry => entry.secretBinding);
}

export function validateFallbackChainCredentials(chain, keys, preservedBindings = []) {
  const normalized = normalizeFallbackChain(chain);
  const credentials = normalizeFallbackChainKeys(keys);
  const allowed = new Set(normalized.map(entry => entry.secretBinding));
  if (Object.keys(credentials).some(binding => !allowed.has(binding))) {
    throw new Error('A fallback credential was supplied for a tier that is not in the configured chain.');
  }
  const preserved = new Set(preservedBindings);
  const missing = normalized.filter(entry => !credentials[entry.secretBinding] && !preserved.has(entry.secretBinding));
  return { credentials, missing, complete: missing.length === 0 };
}
