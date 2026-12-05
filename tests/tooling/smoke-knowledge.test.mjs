import test from 'node:test';
import assert from 'node:assert/strict';
import { smoke } from '../../lib/shared/smoke.mjs';

const origin = 'https://site.example';
const revision = 'a'.repeat(64);
function fixture({ knowledge = Response.json({ mode: 'kv', revision }), healthStatus = 200, corsStatus = 204 } = {}) {
  const calls = [];
  return { calls, fetcher: async (url, options) => {
    calls.push({ path: url.pathname, method: options.method || 'GET' });
    if (url.pathname === '/health') return Response.json({ status: 'ok', service: 'falco' }, { status: healthStatus });
    if (options.method === 'OPTIONS') {
      if (options.headers.Origin === 'null') return new Response(null, { status: 403 });
      return new Response(null, { status: corsStatus, headers: {
        'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type'
      } });
    }
    if (url.pathname === '/knowledge-status') return knowledge;
    throw Error('This test must not make a provider request.');
  } };
}

test('smoke records successful KV revision verification without a provider request', async () => {
  const e = fixture();
  const result = await smoke('https://falco.test.workers.dev', { origins: [origin], knowledgeRevision: revision, fetcher: e.fetcher, attempts: 1 });
  assert.equal(result.verification.knowledge, true);
  assert.equal(result.verification.knowledgeStatus, 'pass');
  assert.equal(result.verification.cors, true);
  assert.equal(result.verification.chatStatus, 'not_authorized');
  assert.equal(e.calls.filter(call => call.method === 'POST').length, 0);
});

test('smoke reports failed knowledge checks separately from passed CORS and skips authorized chat', async () => {
  for (const knowledge of [Response.json({ revision: 'b'.repeat(64) }), Response.json({ error: 'knowledge_unavailable' }, { status: 503 }), new Response('invalid JSON')]) {
    const e = fixture({ knowledge });
    await assert.rejects(smoke('https://falco.test.workers.dev', { origins: [origin], chat: true, knowledgeRevision: revision, fetcher: e.fetcher, attempts: 1 }), error => {
      assert.equal(error.verification.knowledge, false);
      assert.equal(error.verification.knowledgeStatus, 'failed');
      assert.equal(error.verification.corsStatus, 'pass');
      assert.equal(error.verification.chatStatus, 'skipped');
      return true;
    });
    assert.equal(e.calls.filter(call => call.method === 'POST').length, 0);
  }
});

test('knowledge checks are skipped after preflight failure and absent when no revision is requested', async () => {
  for (const failure of [{ healthStatus: 503 }, { corsStatus: 403 }]) {
    const e = fixture(failure);
    await assert.rejects(smoke('https://falco.test.workers.dev', { origins: [origin], knowledgeRevision: revision, fetcher: e.fetcher, attempts: 1 }), error => {
      assert.equal(error.verification.knowledge, null);
      assert.equal(error.verification.knowledgeStatus, 'skipped');
      return true;
    });
    assert.equal(e.calls.some(call => call.path === '/knowledge-status'), false);
  }
  const e = fixture();
  const result = await smoke('https://falco.test.workers.dev', { fetcher: e.fetcher, attempts: 1 });
  assert.equal(result.verification.knowledge, null);
  assert.equal(result.verification.knowledgeStatus, 'not_configured');
  assert.equal(e.calls.some(call => call.path === '/knowledge-status'), false);
});


test('smoke diagnoses a 404 on the chat preflight separately from the health route', async () => {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push({ path: url.pathname, method: options.method || 'GET' });
    if (url.pathname === '/health' && !options.method) return Response.json({ status:'ok', service:'falco', runtimeVersion:'1.10.1' });
    if (options.method === 'OPTIONS' && url.pathname === '/chat') return Response.json({ error:'not_found' }, { status:404 });
    if (options.method === 'OPTIONS' && url.pathname === '/health') return new Response(null, { status:204, headers:{
      'access-control-allow-origin':origin, 'access-control-allow-methods':'GET, POST, OPTIONS', 'access-control-allow-headers':'content-type'
    } });
    if (options.method === 'GET' && url.pathname === '/chat') return new Response(null, { status:405, headers:{ Allow:'POST, OPTIONS' } });
    throw Error('Unexpected provider request.');
  };
  await assert.rejects(smoke('https://falco.test.workers.dev', { origins:[origin], fetcher, attempts:1 }), error => {
    assert.match(error.message, /OPTIONS \/chat/);
    assert.match(error.message, /OPTIONS \/health returned HTTP 204/);
    assert.match(error.message, /GET \/chat returned HTTP 405/);
    assert.match(error.message, /not a unique source-build identifier/);
    assert.equal(error.verification.corsStatus, 'failed');
    return true;
  });
  assert.deepEqual(calls, [
    { path:'/health', method:'GET' },
    { path:'/chat', method:'OPTIONS' },
    { path:'/health', method:'OPTIONS' },
    { path:'/chat', method:'GET' }
  ]);
});
