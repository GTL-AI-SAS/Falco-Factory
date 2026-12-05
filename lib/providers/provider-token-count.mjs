import { normalizeClientActions } from '../runtime/client-actions.mjs';

const MODEL_ID = /^[\w.:-]{2,100}$/;
const MAX_API_KEY = 1024;
const MAX_CONTENT_BYTES = 1_500_000;
const TIMEOUT_MS = 15_000;

function anthropicTools(actions) {
  if (!actions.length) return undefined;
  const actionProperties = {
    action: {
      type: 'object',
      properties: {
        id: { type: 'string', enum: actions.map(action => action.id) },
        params: { type: 'object' }
      },
      required: ['id', 'params'],
      additionalProperties: false
    }
  };
  return [{
    name: 'falco_action_response',
    description: 'Return the short user-facing reply and, only when clearly requested, an optional permitted client action proposal. Omit action when no action is needed. This tool does not execute anything.',
    input_schema: {
      type: 'object',
      properties: { reply: { type: 'string' }, ...actionProperties },
      required: ['reply'],
      additionalProperties: false
    }
  }];
}

function validate({ provider, model, apiKey, content, actions = [] }) {
  if (!['openai', 'anthropic', 'gemini'].includes(provider)) throw Error('Choose OpenAI, Anthropic or Gemini to measure tokens.');
  if (typeof model !== 'string' || !MODEL_ID.test(model)) throw Error('Choose a valid provider model before measuring tokens.');
  if (typeof apiKey !== 'string' || !apiKey.trim() || apiKey.length > MAX_API_KEY || /[\r\n\0]/.test(apiKey)) {
    throw Error('Enter a valid provider API key to measure tokens. The key is used only for this request.');
  }
  if (typeof content !== 'string' || Buffer.byteLength(content, 'utf8') > MAX_CONTENT_BYTES || content.includes('\0')) {
    throw Error('The token-count input is invalid or exceeds the 1.5 MB measurement limit.');
  }
  const normalizedActions = normalizeClientActions(actions);
  return { provider, model, apiKey: apiKey.trim(), content, actions: normalizedActions };
}

function requestFor(input) {
  const { provider, model, apiKey, content, actions } = input;
  if (provider === 'openai') return {
    url: 'https://api.openai.com/v1/responses/input_tokens',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: { model, instructions: content, input: ' ' }
  };
  if (provider === 'anthropic') return {
    url: 'https://api.anthropic.com/v1/messages/count_tokens',
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2026-10-21', 'Content-Type': 'application/json' },
    body: { model, system: content + (actions.length ? '\nUse the falco_action_response tool exactly once for your complete response. Do not answer in plain text.' : ''), messages: [{ role: 'user', content: ' ' }], ...(actions.length ? { tools: anthropicTools(actions), tool_choice: { type:'auto' } } : {}) }
  };
  return {
    url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:countTokens`,
    headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
    body: { systemInstruction: { parts: [{ text: content }] }, contents: [{ role: 'user', parts: [{ text: ' ' }] }] }
  };
}

export async function countProviderTokens(input, { fetcher = fetch } = {}) {
  const validated = validate(input ?? {});
  const request = requestFor(validated);
  let response;
  try {
    response = await fetcher(request.url, {
      method: 'POST', headers: request.headers, body: JSON.stringify(request.body),
      redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch {
    throw Error('Could not reach the provider token counter. Check the connection and try again.');
  }
  if (!response.ok) {
    const status = response.status;
    try { await response.body?.cancel?.(); } catch { /* Never retain provider error bodies. */ }
    throw Error(status === 401 || status === 403 ? 'The provider rejected this API key or token-count permission.'
      : status === 429 ? 'The provider token counter is rate-limited. Wait a moment and retry.'
      : status >= 500 ? 'The provider token counter is temporarily unavailable.'
      : 'The provider could not count tokens for this model. Check model availability and API access.');
  }
  let data;
  try { data = await response.json(); }
  catch { throw Error('The provider token counter returned an invalid response.'); }
  const inputTokens = validated.provider === 'gemini' ? data?.totalTokens : data?.input_tokens;
  if (!Number.isSafeInteger(inputTokens) || inputTokens < 0) throw Error('The provider returned no valid input-token count.');
  return { provider: validated.provider, model: validated.model, inputTokens, measuredBy: 'provider-tokenizer' };
}
