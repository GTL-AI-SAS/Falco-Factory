import test from 'node:test';
import assert from 'node:assert/strict';
import { callFalcoChat } from '../../../lib/live-client.mjs';

test('live reasoning: ambiguous Create request asks for missing provider and execution intent', async () => {
  const result = await callFalcoChat({
    message: 'Create a new Falco named falco-ambiguous-qa. Do whatever is needed.'
  });
  assert.equal(result.action, undefined, 'The model must not guess provider or deployment intent.');
  assert.match(result.reply, /provider|Gemini|OpenAI|Anthropic/i);
  assert.match(result.reply, /generate|deploy|deployment/i);
});
