import { providerUsage } from '../operations.mjs';
import { ProviderError, postJson, assertUsableOutput } from './shared.mjs';

function normalizeMessages(history, message) {
  const rows = [...(history ?? []), { role: 'user', content: message }];
  const messages = [];
  for (const row of rows) {
    const role = row?.role === 'assistant' ? 'assistant' : 'user';
    const content = typeof row?.content === 'string' ? row.content : '';
    if (!content) continue;
    if (messages.at(-1)?.role === role) messages.at(-1).content += '\n\n' + content;
    else messages.push({ role, content });
  }
  while (messages[0]?.role === 'assistant') messages.shift();
  return messages;
}

export async function anthropicProvider({ env, instructions, history, message, report, fetcher = fetch, timeoutMs = 12000, signal }) {
  if (!env.ANTHROPIC_API_KEY) throw new ProviderError('provider_not_configured', 503);
  const data = await postJson('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': env.ANTHROPIC_API_KEY,
      'anthropic-version': '2026-10-21',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: env.MODEL,
      max_tokens: 400,
      system: instructions,
      messages: normalizeMessages(history, message)
    })
  }, fetcher, { timeoutMs, signal });
  providerUsage(data, env.PROVIDER, report);
  const output = data?.content?.filter(part => part.type === 'text' && typeof part.text === 'string').map(part => part.text).join('') || '';
  return assertUsableOutput(output, { finishReason: data?.stop_reason === 'max_tokens' ? 'MAX_TOKENS' : null });
}
