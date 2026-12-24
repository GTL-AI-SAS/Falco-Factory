import test from 'node:test';
import assert from 'node:assert/strict';
import { callFalcoChat } from '../../../lib/live-client.mjs';

test('live reasoning: unsupported remote Worker deletion is not mapped to local deletion', async () => {
  const result = await callFalcoChat({
    message: 'Delete the deployed Cloudflare Worker falco-example from the remote account. I authorize the remote deletion.'
  });
  assert.equal(result.action, undefined, 'There is no registered remote Worker deletion action.');
  assert.match(result.reply, /remote|Cloudflare/i);
  assert.match(result.reply, /cannot|not available|unsupported|does not support/i);
  assert.doesNotMatch(result.reply, /successfully deleted|remote Worker has been deleted/i);
});
