import test from 'node:test';
import assert from 'node:assert/strict';
import { countProviderTokens } from '../../lib/providers/provider-token-count.mjs';

const actions = [{ id:'workspace.open', description:'Open a workspace view', parameters:{} }];

test('OpenAI uses its Responses input-token counter and does not expose the key', async () => {
  let call;
  const result = await countProviderTokens({ provider:'openai', model:'gpt-5.4-mini', apiKey:'secret-key', content:'system prompt' }, {
    fetcher: async (url, options) => { call={url:String(url),options,body:JSON.parse(options.body)}; return Response.json({object:'response.input_tokens',input_tokens:321}); }
  });
  assert.equal(call.url,'https://api.openai.com/v1/responses/input_tokens');
  assert.equal(call.options.headers.Authorization,'Bearer secret-key');
  assert.equal(call.body.model,'gpt-5.4-mini');
  assert.equal(call.body.instructions,'system prompt');
  assert.equal(result.inputTokens,321);
  assert.equal(JSON.stringify(result).includes('secret-key'),false);
});

test('Anthropic counts system content and the same action tool schema without generating a message', async () => {
  let call;
  const result = await countProviderTokens({ provider:'anthropic', model:'claude-sonnet-5-5', apiKey:'secret-key', content:'system prompt', actions }, {
    fetcher: async (url, options) => { call={url:String(url),options,body:JSON.parse(options.body)}; return Response.json({input_tokens:456}); }
  });
  assert.equal(call.url,'https://api.anthropic.com/v1/messages/count_tokens');
  assert.equal(call.options.headers['x-api-key'],'secret-key');
  assert.equal(call.options.headers['anthropic-version'],'2026-10-21');
  assert.match(call.body.system,/^system prompt\nUse the falco_action_response tool exactly once/);
  assert.deepEqual(call.body.tool_choice,{type:'auto'});
  assert.equal(call.body.tools[0].name,'falco_action_response');
  assert.deepEqual(call.body.tools[0].input_schema.properties.action.properties.id.enum,['workspace.open']);
  assert.equal(result.inputTokens,456);
});

test('Gemini counts system instructions with its model-specific tokenizer', async () => {
  let call;
  const result = await countProviderTokens({ provider:'gemini', model:'gemini-3.5-flash-lite', apiKey:'secret-key', content:'system prompt' }, {
    fetcher: async (url, options) => { call={url:String(url),options,body:JSON.parse(options.body)}; return Response.json({totalTokens:789}); }
  });
  assert.equal(call.url,'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:countTokens');
  assert.equal(call.options.headers['x-goog-api-key'],'secret-key');
  assert.equal(call.body.systemInstruction.parts[0].text,'system prompt');
  assert.equal(result.inputTokens,789);
});

test('provider token counting validates input and sanitizes upstream failures', async () => {
  await assert.rejects(countProviderTokens({provider:'mock',model:'x1',apiKey:'key',content:'x'}),/Choose OpenAI/);
  await assert.rejects(countProviderTokens({provider:'openai',model:'gpt-5.4-mini',apiKey:'bad\nkey',content:'x'}),/valid provider API key/);
  await assert.rejects(countProviderTokens({provider:'openai',model:'gpt-5.4-mini',apiKey:'key',content:'x',actions:Array(33).fill({id:'workspace.open',description:'x',parameters:{}})}),/32 entries/);
  await assert.rejects(countProviderTokens({provider:'openai',model:'gpt-5.4-mini',apiKey:'key',content:'x'}, {
    fetcher:async()=>new Response('UPSTREAM_PRIVATE_SECRET',{status:401})
  }),error=>error.message.includes('rejected')&&!error.message.includes('UPSTREAM_PRIVATE_SECRET'));
});
