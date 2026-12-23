import test from 'node:test';
import assert from 'node:assert/strict';
import { callFalcoChat } from '../../../lib/live-client.mjs';

test('live smoke: deployed Falco returns a non-empty user-facing response', async () => {
  const result = await callFalcoChat({ message: 'Reply with a short greeting. Do not propose or execute any action.' });
  assert.equal(typeof result.reply, 'string');
  assert.ok(result.reply.trim().length > 0);
  assert.equal(result.action, undefined, 'The smoke test explicitly requested no action.');
});
