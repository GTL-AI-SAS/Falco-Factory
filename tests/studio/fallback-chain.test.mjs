import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeFallbackChain, normalizeFallbackChainKeys, unchangedFallbackBindings, validateFallbackChainCredentials } from '../../lib/shared/fallback-chain.mjs';
import { createUiServer } from '../../lib/studio/ui-server.mjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const chain = [
  { provider:'openai', model:'gpt-4.1-mini', secretBinding:'FALCO_FALLBACK_1_API_KEY' },
  { provider:'anthropic', model:'claude-3-5-haiku', secretBinding:'FALCO_FALLBACK_2_API_KEY', onRateLimit:true },
];

test('ordered fallback normalization accepts ordinary model identifiers and canonical tier bindings', () => {
  assert.deepEqual(normalizeFallbackChain(chain), chain);
  assert.deepEqual(normalizeFallbackChainKeys({FALCO_FALLBACK_1_API_KEY:'key-one'}), {FALCO_FALLBACK_1_API_KEY:'key-one'});
});

test('ordered fallback normalization rejects malformed schemas, bindings and credentials', () => {
  assert.throws(() => normalizeFallbackChain([{...chain[0], secretBinding:'FALCO_FALLBACK_2_API_KEY'}]), /exact FALCO_FALLBACK_1_API_KEY/);
  assert.throws(() => normalizeFallbackChain([{...chain[0], model:'bad model'}]), /supported provider\/model/);
  assert.throws(() => normalizeFallbackChain([{...chain[0], extra:'unexpected'}]), /supported provider\/model/);
  assert.throws(() => normalizeFallbackChainKeys({FALCO_FALLBACK_1_API_KEY:'bad\nkey'}), /credential format/);
  assert.throws(() => normalizeFallbackChainKeys({UNKNOWN_SECRET:'key'}), /credential format/);
});

test('unchanged bindings are preserved only for the same provider/model at the same tier', () => {
  const next = [chain[0], {...chain[1], provider:'gemini', model:'gemini-2.5-flash'}];
  assert.deepEqual(unchangedFallbackBindings(chain,next), ['FALCO_FALLBACK_1_API_KEY']);
  assert.deepEqual(validateFallbackChainCredentials(next, {FALCO_FALLBACK_2_API_KEY:'new-key'}, ['FALCO_FALLBACK_1_API_KEY']), {
    credentials:{FALCO_FALLBACK_2_API_KEY:'new-key'}, missing:[], complete:true
  });
});

test('Studio serves the shared fallback validator to the browser without exposing local secrets', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'falco-fallback-ui-'));
  t.after(() => fs.rm(root,{recursive:true,force:true}));
  const server = createUiServer({root,port:0});
  const origin = await server.listen();
  t.after(() => server.close());
  const response = await fetch(origin+'/lib/shared/fallback-chain.mjs');
  assert.equal(response.status,200);
  assert.match(response.headers.get('content-type') || '',/javascript/);
  const source = await response.text();
  assert.match(source,/normalizeFallbackChain/);
  assert.doesNotMatch(source,/api.?key\s*[:=]\s*['"]/i);
});
