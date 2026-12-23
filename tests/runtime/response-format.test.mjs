import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../templates/worker/src/index.mjs';
import { askActionProvider, geminiResponseSchema, parseActionResponse } from '../../templates/worker/src/client-actions.mjs';
import { normalizeActions } from '../../templates/worker/src/action-contract.mjs';
import { falcoActions } from '../../copilot/actions.manifest.js';

const actions = normalizeActions(falcoActions);
const completion = text => Response.json({candidates:[{content:{parts:[{text}]},finishReason:'STOP'}],usageMetadata:{promptTokenCount:100,candidatesTokenCount:30}});
const ask = (fetcher, extra = {}) => askActionProvider({env:{PROVIDER:'gemini',GEMINI_API_KEY:'fixture-only',MODEL:'gemini-test'},
  instructions:'',history:[],message:'¿Qué proyectos tengo guardados en este equipo?',actions,fetcher,...extra});

async function chat(t, replies, env = {}) {
  const calls = [], original = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({url:String(url),body:JSON.parse(options.body)});
    const next = replies.shift();
    return next instanceof Response ? next : completion(next);
  };
  t.after(() => { globalThis.fetch = original; });
  const response = await worker.fetch(new Request('https://falco.example/chat',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({message:'¿Qué proyectos tengo guardados en este equipo?',history:[],actionProtocol:3})}),{
    BUSINESS_NAME:'QA',PROVIDER:'gemini',MODEL:'gemini-test',GEMINI_API_KEY:'fixture-only',KNOWLEDGE_MODE:'embedded',
    CLIENT_ACTIONS_JSON:JSON.stringify(actions),CHAT_RATE_LIMITER:{limit:async()=>({success:true})},...env},{});
  return {response,body:await response.json(),calls};
}

test('Gemini receives the exact response shape for the actions it may propose', async () => {
  let config;
  const result = await ask(async (_url, options) => { config = JSON.parse(options.body).generationConfig;
    return completion('{"reply":"Voy a consultarlos.","action":{"id":"studio.projects.list"}}'); });
  assert.deepEqual(result.action,{id:'studio.projects.list',params:{}},'an action without parameters is restored to its canonical form');
  const schema = config.responseJsonSchema;
  assert.deepEqual(schema.required,['reply']);
  assert.deepEqual(schema.properties.action.anyOf.map(item => item.properties.id.enum[0]),actions.map(item => item.id));
  const inspect = schema.properties.action.anyOf.find(item => item.properties.id.enum[0] === 'studio.worker.inspect');
  assert.ok(inspect.properties.params.required.includes('workerName'));
  const walk = value => { if (!value || typeof value !== 'object') return;
    if (value.type === 'object') assert.ok(Object.keys(value.properties ?? {}).length,'no empty object schemas'); Object.values(value).forEach(walk); };
  walk(schema);
  assert.equal(geminiResponseSchema(actions,false).properties.action,undefined,'no action shape is offered when none is allowed');
});

test('missing params are never invented for an action that needs them', async () => {
  await assert.rejects(ask(async () => completion('{"reply":"Abro.","action":{"id":"studio.project.open"}}')),error => error.reason === 'action_schema');
});

test('a model that refuses the schema keeps working, and is not asked twice again', async () => {
  const sent = [];
  const fetcher = async (_url, options) => { const schema = Boolean(JSON.parse(options.body).generationConfig.responseJsonSchema); sent.push(schema);
    return schema ? Response.json({error:{status:'INVALID_ARGUMENT'}},{status:400}) : completion('{"reply":"Hola."}'); };
  const env = {PROVIDER:'gemini',GEMINI_API_KEY:'fixture-only',MODEL:'gemini-without-schema'};
  assert.equal((await ask(fetcher,{env})).reply,'Hola.');
  assert.equal((await ask(fetcher,{env})).reply,'Hola.');
  assert.deepEqual(sent,[true,false,false]);
  let calls = 0;
  await assert.rejects(ask(async () => { calls++; return Response.json({},{status:503}); }),error => error.code === 'provider_upstream_unavailable');
  assert.equal(calls,1,'outages are not repeated as schema failures');
});

test('unusable replies are described without keeping their text', () => {
  for (const [raw, issue] of [['```json\n{"reply":"x"}\n```','json_code_fence'],['Tienes un proyecto.','json_missing'],
    ['{"reply":"x"}}','json_trailing_text'],['{"reply":"x','json_incomplete'],["{'reply':1}",'json_syntax']]) {
    assert.throws(() => parseActionResponse(raw,actions),error => error.reason === 'malformed_json' && error.validation.issues[0] === issue && !JSON.stringify(error).includes('proyecto'),raw);
  }
});

test('a malformed reply is asked again once and the user gets the answer', async t => {
  const {response,body,calls} = await chat(t,['{"reply":"Tienes falco-example."}}','{"reply":"Tienes un proyecto: falco-example."}']);
  assert.equal(response.status,200);
  assert.equal(body.reply,'Tienes un proyecto: falco-example.');
  assert.equal(calls.length,2);
  assert.match(calls[1].body.systemInstruction.parts[0].text,/BOUNDED FORMAT REPAIR/);
  assert.equal(calls[1].body.systemInstruction.parts[0].text.includes('Tienes falco-example'),false,'rejected text is not echoed');
  assert.deepEqual(body.providerDiagnostics.attempts[0].repairValidation.issues,['json_trailing_text']);
});

test('a reply that stays malformed uses the fallback, then fails without a third primary request', async t => {
  const fallback = {FALCO_FALLBACK_ENABLED:'true',FALCO_FALLBACK_PROVIDER:'gemini',FALCO_FALLBACK_MODEL:'gemini-backup',FALLBACK_API_KEY:'fixture-backup'};
  const saved = await chat(t,['nope','nope','{"reply":"Respuesta de reserva."}'],fallback);
  assert.equal(saved.body.reply,'Respuesta de reserva.');
  assert.equal(saved.body.providerDiagnostics.fallbackUsed,true);
  const failed = await chat(t,['nope','nope']);
  assert.equal(failed.response.status,502);
  assert.equal(failed.body.error,'provider_invalid_response');
  assert.equal(failed.calls.length,2);
});
