import { LIVE_PROVIDERS, providerLabel } from './provider-keys.mjs';

const MODEL_ID = /^[\w.:-]{2,100}$/;
const MAX_PAGES = 12;
const TIMEOUT_MS = 12000;

function validateInput(provider, apiKey) {
  if (!LIVE_PROVIDERS.includes(provider)) throw new Error('Choose OpenAI, Gemini or Anthropic.');
  if (typeof apiKey !== 'string' || !apiKey.trim() || apiKey.length > 1024 || /[\r\n\0]/.test(apiKey)) {
    throw new Error('Enter a valid provider API key to load its available models.');
  }
  return apiKey.trim();
}

async function readJson(url, headers, fetcher) {
  let response;
  try {
    response = await fetcher(url, { method: 'GET', headers, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new Error('Could not reach the provider model catalog. Check your connection and try again.');
  }
  if (!response.ok) {
    const status = response.status;
    try { await response.body?.cancel?.(); } catch { /* No upstream response body is retained. */ }
    const message = status === 401 ? 'The provider rejected this API key. Check the key and try again.'
      : status === 403 ? 'This API key does not have permission to list models.'
      : status === 429 ? 'The provider rate-limited the model lookup. Wait a moment and try again.'
      : status >= 500 ? 'The provider model catalog is temporarily unavailable.'
      : 'The provider could not list models for this API key.';
    const error = new Error(message);
    error.httpStatus = status === 401 || status === 403 ? 401 : status === 429 ? 429 : 502;
    throw error;
  }
  try { return await response.json(); }
  catch { throw new Error('The provider returned an invalid model catalog response.'); }
}

function openAiInputLimit(id) {
  if (/^gpt-5\.4(?:-\d{4}-\d{2}-\d{2})?$/i.test(id)) return 922_000;
  if (/^gpt-5\.4-(?:mini|nano)(?:-\d{4}-\d{2}-\d{2})?$/i.test(id)) return 272_000;
  if (/^gpt-5\.5(?:-\d{4}-\d{2}-\d{2})?$/i.test(id)) return 922_000;
  if (/^gpt-6\.2-(?:astra|sol)(?:-\d{4}-\d{2}-\d{2})?$/i.test(id)) return 922_000;
  return null;
}
function validModel(id, label = id, inputLimit = null) {
  if (typeof id !== 'string' || !MODEL_ID.test(id)) return null;
  const limit = Number.isSafeInteger(inputLimit) && inputLimit > 0 && inputLimit <= 10_000_000 ? inputLimit : null;
  return { id, label: typeof label === 'string' && label.trim() ? label.trim().slice(0, 120) : id, ...(limit ? { inputLimit:limit } : {}) };
}

function openAiModels(data) {
  const excluded = /(?:embedding|whisper|\btts\b|transcri|audio|realtime|dall-e|image|moderation|sora|video|speech)/i;
  const rows = Array.isArray(data?.data) ? data.data : [];
  return rows.flatMap(item => {
    const id = item?.id;
    // The OpenAI catalog includes non-conversational models. Falco currently uses
    // the Responses API, so expose GPT and o-series text/reasoning model families.
    if (typeof id !== 'string' || excluded.test(id) || !(/^(?:gpt-|o[1-9](?:-|$))/i).test(id)) return [];
    // The Responses API does not support every legacy GPT model (notably GPT-3.5 and old GPT-4 snapshots).
    if (/^gpt-(?:3\.5(?:-|$)|4(?:-|$))/i.test(id)) return [];
    if (item.shutdown_date && Date.parse(item.shutdown_date) <= Date.now()) return [];
    const model = validModel(id, id, item.max_input_tokens ?? openAiInputLimit(id));
    return model ? [model] : [];
  });
}

async function geminiModels(apiKey, fetcher) {
  const models = [];
  let pageToken = '';
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = new URL('https://generativelanguage.googleapis.com/v1beta/models');
    url.searchParams.set('pageSize', '1000');
    if (pageToken) url.searchParams.set('pageToken', pageToken);
    const data = await readJson(url, { 'x-goog-api-key': apiKey }, fetcher);
    for (const item of Array.isArray(data?.models) ? data.models : []) {
      if (!Array.isArray(item.supportedGenerationMethods) || !item.supportedGenerationMethods.includes('generateContent')) continue;
      const id = item.baseModelId || (typeof item.name === 'string' ? item.name.replace(/^models\//, '') : '');
      const model = validModel(id, item.displayName || id, item.inputTokenLimit);
      if (model) models.push(model);
    }
    pageToken = typeof data?.nextPageToken === 'string' ? data.nextPageToken : '';
    if (!pageToken) break;
  }
  return models;
}

async function anthropicModels(apiKey, fetcher) {
  const models = [];
  let afterId = '';
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = new URL('https://api.anthropic.com/v1/models');
    url.searchParams.set('limit', '1000');
    url.searchParams.set('lifecycle', 'active');
    if (afterId) url.searchParams.set('after_id', afterId);
    const data = await readJson(url, { 'x-api-key': apiKey, 'anthropic-version': '2026-10-21' }, fetcher);
    for (const item of Array.isArray(data?.data) ? data.data : []) {
      if (item?.lifecycle && item.lifecycle !== 'active') continue;
      if (typeof item?.id !== 'string' || !item.id.startsWith('claude-')) continue;
      const model = validModel(item.id, item.display_name || item.id, item.max_input_tokens);
      if (model) models.push(model);
    }
    if (data?.has_more !== true || typeof data?.last_id !== 'string' || !data.last_id || data.last_id === afterId) break;
    afterId = data.last_id;
  }
  return models;
}

export async function listProviderModels({ provider, apiKey, fetcher = fetch } = {}) {
  const key = validateInput(provider, apiKey);
  let models;
  if (provider === 'openai') {
    const data = await readJson('https://api.openai.com/v1/models', { Authorization: `Bearer ${key}` }, fetcher);
    models = openAiModels(data);
  } else if (provider === 'gemini') {
    models = await geminiModels(key, fetcher);
  } else {
    models = await anthropicModels(key, fetcher);
  }
  const seen = new Set();
  models = models.filter(model => !seen.has(model.id) && seen.add(model.id));
  if (!models.length) throw new Error(`No compatible text-generation models were returned for ${providerLabel(provider)}. Check the API key, account access and model availability.`);
  return { provider, models };
}
