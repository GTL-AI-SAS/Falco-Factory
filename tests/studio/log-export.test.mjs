import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { exportWorkerLogs, scrubLogValue } from '../../lib/studio/log-export.mjs';
import { createUiServer } from '../../lib/studio/ui-server.mjs';
import { createLogTokenStore } from '../../lib/cloudflare/log-tokens.mjs';

const accountId = 'a'.repeat(32), name = 'falco-log-test', target = { accountId, name }, session = { accountId, token:'wrangler-token-value-123456' };
const row = (index, extra = {}) => ({ $metadata:{ id:'evt-' + index, service:name, account:accountId }, timestamp:1_000_000 - index, source:{ message:'entry ' + index }, ...extra });
const page = rows => Response.json({ success:true, result:{ events:{ events:rows } } });
const pagedLogs = total => async (_url, init) => {
  const query = JSON.parse(init.body), start = query.offset ? Number(query.offset.slice(4)) + 1 : 0;
  return page(Array.from({ length:Math.max(0, Math.min(query.limit, total - start)) }, (_, i) => row(start + i)));
};
const parse = result => JSON.parse(result.body.toString('utf8'));
const noWait = async () => {};

test('log export follows every page, orders events by time and reports a complete file', async () => {
  const requests = [];
  const result = await exportWorkerLogs(target, session, { fetcher:async (url, init) => { requests.push({ url, init }); return pagedLogs(2345)(url, init); } });
  const file = parse(result);
  assert.equal(result.count, 2345);
  assert.equal(file.complete, true);
  assert.equal(new Set(file.events.map(event => event.$metadata.id)).size, 2345);
  assert.ok(file.events.every((event, i) => !i || file.events[i - 1].timestamp <= event.timestamp));
  assert.equal(requests.length, 3);
  for (const { url, init } of requests) {
    assert.equal(url, `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/observability/telemetry/query`);
    const query = JSON.parse(init.body);
    assert.equal(query.dry, true);
    assert.deepEqual(query.parameters.filters, [{ key:'$metadata.service', operation:'eq', type:'string', value:name }]);
    assert.equal(query.timeframe.to - query.timeframe.from, 7 * 86_400_000);
  }
});

test('log export never presents a limited or stalled download as complete', async () => {
  const limited = parse(await exportWorkerLogs(target, session, { fetcher:pagedLogs(5000), maxEvents:2000 }));
  assert.equal(limited.complete, false);
  assert.equal(limited.stoppedBecause, 'event_limit');
  const same = Array.from({ length:1000 }, (_, i) => row(i));
  const stalled = parse(await exportWorkerLogs(target, session, { fetcher:async () => page(same) }));
  assert.equal(stalled.stoppedBecause, 'pagination_stalled');
  assert.equal(stalled.eventCount, 1000);
});

test('log export refuses rows from another Worker or account', async () => {
  for (const metadata of [{ id:'x', service:'falco-other', account:accountId }, { id:'x', service:name, account:'b'.repeat(32) }]) {
    await assert.rejects(exportWorkerLogs(target, session, { fetcher:async () => page([{ $metadata:metadata }]) }), { code:'cloudflare_logs_identity' });
  }
  await assert.rejects(exportWorkerLogs(target, { ...session, accountId:'b'.repeat(32) }, { fetcher:async () => assert.fail('must not query') }), { code:'account_mismatch' });
});

test('log export retries temporary failures, but not a permission failure', async () => {
  let calls = 0;
  const recovered = await exportWorkerLogs(target, session, { wait:noWait, fetcher:async () => ++calls === 1 ? new Response(null, { status:429, headers:{ 'retry-after':'1' } }) : calls === 2 ? new Response(null, { status:503 }) : page([row(1)]) });
  assert.equal(recovered.count, 1);
  calls = 0;
  await assert.rejects(exportWorkerLogs(target, session, { wait:noWait, fetcher:async () => { calls++; return new Response(null, { status:403 }); } }), { code:'cloudflare_logs_permission_denied', httpStatus:403 });
  assert.equal(calls, 1);
});

test('log export redacts credentials and keeps ordinary fields and conversations', () => {
  const scrubbed = scrubLogValue({ headers:{ Authorization:'anything', cookie:'a=b' }, inputTokens:123,
    source:{ message:'key sk-abcdefghijklmnop1234 and Bearer abcdefghijk.lmnop', content:'{"message":"Hola, quiero reservar"}' }, note:'has session-secret-1' }, ['session-secret-1']);
  assert.equal(scrubbed.headers.Authorization, '[REDACTED]');
  assert.equal(scrubbed.headers.cookie, '[REDACTED]');
  assert.equal(scrubbed.inputTokens, 123);
  assert.equal(scrubbed.source.message, 'key [REDACTED] and [REDACTED]');
  assert.equal(scrubbed.source.content, '{"message":"Hola, quiero reservar"}');
  assert.equal(scrubbed.note, 'has [REDACTED]');
});

// Stands in for Windows encryption: reversible, bound to the account and never plain text.
const fakeProtector = {
  encrypt:async (account, token) => Buffer.from([...`${account}:${token}`].reverse().join('')).toString('base64'),
  decrypt:async (account, cipher) => {
    const text = [...Buffer.from(cipher, 'base64').toString()].reverse().join('');
    if (!text.startsWith(account + ':')) throw new Error('wrong account');
    return text.slice(account.length + 1);
  }
};
const logToken = 'cf-observability-token-0123456789';
const temporary = async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'falco-log-export-'));
  t.after(() => fs.rm(dir, { recursive:true, force:true }));
  return dir;
};

test('a saved log token survives a restart, stays encrypted and belongs to one account', async t => {
  const file = path.join(await temporary(t), 'log-tokens.json'), options = { file, protector:fakeProtector };
  const store = createLogTokenStore(options);
  assert.equal(await store.state(accountId), null);
  assert.equal(await store.save(accountId.toUpperCase(), logToken), 'saved');
  assert.ok(!(await fs.readFile(file, 'utf8')).includes(logToken));

  const restarted = createLogTokenStore(options);
  assert.deepEqual(await restarted.states(), { [accountId]:'saved' });
  assert.equal(await restarted.get(accountId), logToken);
  assert.equal(await restarted.get('b'.repeat(32)), null);
  await restarted.remove(accountId);
  assert.equal(await createLogTokenStore(options).get(accountId), null);
});

test('without working encryption the log token is kept in memory only, never in a file', async t => {
  const dir = await temporary(t), file = path.join(dir, 'log-tokens.json');
  const broken = { encrypt:async () => { throw new Error('unavailable'); }, decrypt:async () => '' };
  const unreliable = { encrypt:fakeProtector.encrypt, decrypt:async () => 'something else' };
  for (const protector of [null, broken, unreliable]) {
    const store = createLogTokenStore({ file, protector });
    assert.equal(await store.save(accountId, logToken), 'session');
    assert.equal(await store.state(accountId), 'session');
    assert.equal(await store.get(accountId), logToken);
    assert.deepEqual(await fs.readdir(dir), []);
  }
});

test('an unreadable saved token counts as missing, and a failed replacement never revives the old one', async t => {
  const file = path.join(await temporary(t), 'log-tokens.json');
  await createLogTokenStore({ file, protector:fakeProtector }).save(accountId, logToken);
  const locked = createLogTokenStore({ file, protector:{ ...fakeProtector, decrypt:async () => { throw new Error('other Windows user'); } } });
  assert.equal(await locked.get(accountId), null);
  assert.equal(await locked.state(accountId), null);
  await locked.save(accountId, 'replacement-token-0123456789');
  assert.equal(await createLogTokenStore({ file, protector:fakeProtector }).get(accountId), null);
});

test('Studio knows before a download whether log access is missing, checks a token, then reuses it', async t => {
  const tmp = await temporary(t), storeFile = path.join(await temporary(t), 'log-tokens.json');
  const used = []; let revoked = false;
  const start = async () => {
    const app = createUiServer({ port:0, root:tmp, runner:{
      logTokens:createLogTokenStore({ file:storeFile, protector:fakeProtector }),
      connections:{ list:async () => [] },
      session:async () => session,
      cloudWorkers:async () => ({ accountId, workers:[{ name }] }),
      logFetch:async (_url, init) => { const auth = init.headers.Authorization; used.push(auth); return auth === 'Bearer ' + logToken && !revoked ? page([row(1), row(2)]) : new Response(null, { status:403 }); }
    } });
    const url = await app.listen();
    const { token } = await (await fetch(url + '/api/bootstrap')).json();
    const headers = { 'Content-Type':'application/json', 'X-Falco-Local-Token':token, Origin:url };
    return { app, get:route => fetch(url + route, { headers }),
      post:(route, data, extra = {}) => fetch(url + route, { method:'POST', body:JSON.stringify(data), headers:{ ...headers, ...extra } }) };
  };
  const access = '/api/cloudflare/log-access', logs = '/api/cloudflare/workers/logs', target = { accountId, name };
  let studio = await start();
  t.after(() => studio.app.close());

  const missing = await (await studio.get(`${access}?accountId=${accountId}&authProfile=team`)).json();
  assert.equal(missing.state, null);
  assert.equal(used.length, 0, 'the check does not contact Cloudflare');

  const refused = await studio.post(access, { accountId, logToken:'token-without-permission-123' });
  assert.equal(refused.status, 403);
  assert.match((await refused.json()).error, /Workers Observability: Read/);
  assert.equal((await studio.post(access, { accountId, logToken:'bad token' })).status, 400);
  assert.equal((await studio.post(access, { accountId, logToken }, { 'X-Falco-Local-Token':'bad' })).status, 403);
  assert.equal((await (await studio.get(`${access}?accountId=${accountId}&authProfile=team`)).json()).state, null, 'a refused token is not saved');

  const saved = await (await studio.post(access, { accountId, logToken })).text();
  assert.equal(JSON.parse(saved).state, 'saved');
  assert.ok(!saved.includes(logToken));

  await studio.app.close();
  studio = await start();
  const overview = await (await studio.get('/api/connections')).text();
  assert.deepEqual(JSON.parse(overview).logAccess, { accounts:{ [accountId]:'saved' }, persistent:true });
  assert.ok(!overview.includes(logToken));

  const ok = await studio.post(logs, target);
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('content-disposition'), /falco-log-test-logs-\d{4}-\d\d-\d\d\.json/);
  assert.equal(ok.headers.get('x-falco-log-count'), '2');
  assert.equal(ok.headers.get('x-falco-log-complete'), 'true');
  const text = await ok.text();
  assert.equal(JSON.parse(text).events.length, 2);
  assert.ok(!text.includes(logToken));
  assert.equal(used.at(-1), 'Bearer ' + logToken);
  for (const entry of await fs.readdir(tmp, { recursive:true, withFileTypes:true })) {
    if (entry.isFile()) assert.ok(!(await fs.readFile(path.join(entry.parentPath, entry.name), 'utf8')).includes(logToken), entry.name);
  }

  const calls = used.length;
  assert.equal((await studio.post(logs, { ...target, name:'falco-missing' })).status, 404);
  assert.equal((await studio.post(logs, { ...target, name:'other-worker' })).status, 400);
  assert.equal(used.length, calls, 'rejected requests never reach Cloudflare');

  revoked = true;
  const denied = await studio.post(logs, target);
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).code, 'cloudflare_logs_permission_denied');
  assert.equal((await (await studio.get(`${access}?accountId=${accountId}&authProfile=team`)).json()).state, null, 'a refused saved token is forgotten');
});
