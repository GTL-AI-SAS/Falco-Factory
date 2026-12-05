import test from 'node:test';
import assert from 'node:assert/strict';
import { listProviderModels } from '../../lib/providers/provider-models.mjs';

test('OpenAI catalog lists Responses-compatible text and reasoning models only', async () => {
  const calls = [];
  const result = await listProviderModels({ provider:'openai', apiKey:'test-key', fetcher:async (url, options) => {
    calls.push({url:String(url),headers:options.headers});
    return Response.json({data:[
      {id:'gpt-5.4-mini'}, {id:'gpt-5.4'}, {id:'gpt-6.2-astra'}, {id:'o3'}, {id:'gpt-3.5-turbo'}, {id:'gpt-4-turbo'}, {id:'text-embedding-3-large'}, {id:'gpt-audio'},
      {id:'gpt-4.1-old',shutdown_date:'2020-01-01'}
    ]});
  }});
  assert.equal(calls[0].url,'https://api.openai.com/v1/models');
  assert.equal(calls[0].headers.Authorization,'Bearer test-key');
  assert.deepEqual(result.models.map(model=>model.id),['gpt-5.4-mini','gpt-5.4','gpt-6.2-astra','o3']);
  assert.equal(result.models[0].inputLimit,272000);
  assert.equal(result.models[1].inputLimit,922000);
  assert.equal(result.models[2].inputLimit,922000);
});

test('Gemini catalog follows pagination and filters by generateContent capability', async () => {
  const urls=[];
  const result = await listProviderModels({ provider:'gemini', apiKey:'test-key', fetcher:async url => {
    const parsed=new URL(url);urls.push(parsed);
    if (!parsed.searchParams.has('pageToken')) return Response.json({models:[
      {name:'models/gemini-flash',displayName:'Gemini Flash',inputTokenLimit:1048576,supportedGenerationMethods:['generateContent']},
      {name:'models/text-embedding',supportedGenerationMethods:['embedContent']}
    ],nextPageToken:'next'});
    return Response.json({models:[
      {baseModelId:'gemini-pro',displayName:'Gemini Pro',supportedGenerationMethods:['generateContent','countTokens']},
      {baseModelId:'gemma-3-27b-it',displayName:'Gemma 3 27B',supportedGenerationMethods:['generateContent']}
    ]});
  }});
  assert.equal(urls.length,2);
  assert.equal(urls[1].searchParams.get('pageToken'),'next');
  assert.deepEqual(result.models.map(model=>model.id),['gemini-flash','gemini-pro','gemma-3-27b-it']);
  assert.equal(result.models[0].label,'Gemini Flash');
  assert.equal(result.models[0].inputLimit,1048576);
});

test('Anthropic catalog paginates and excludes deprecated Claude models', async () => {
  const urls=[];
  const result = await listProviderModels({ provider:'anthropic', apiKey:'test-key', fetcher:async (url, options) => {
    const parsed=new URL(url);urls.push({parsed,headers:options.headers});
    if (!parsed.searchParams.has('after_id')) return Response.json({data:[
      {id:'claude-sonnet-5-5',display_name:'Claude Sonnet 5.5',max_input_tokens:200000,lifecycle:'active'},
      {id:'claude-legacy',display_name:'Old Claude',lifecycle:'deprecated'}
    ],has_more:true,last_id:'claude-legacy'});
    return Response.json({data:[{id:'claude-opus-5-5',display_name:'Claude Opus 5.5',lifecycle:'active'}],has_more:false,last_id:'claude-opus-5-5'});
  }});
  assert.equal(urls.length,2);
  assert.equal(urls[0].headers['x-api-key'],'test-key');
  assert.equal(urls[0].headers['anthropic-version'],'2026-10-21');
  assert.equal(urls[1].parsed.searchParams.get('after_id'),'claude-legacy');
  assert.deepEqual(result.models.map(model=>model.id),['claude-sonnet-5-5','claude-opus-5-5']);
  assert.equal(result.models[0].inputLimit,200000);
});

test('model lookup validates keys and never exposes upstream error bodies', async () => {
  await assert.rejects(listProviderModels({provider:'mock',apiKey:'test'}),/Choose OpenAI, Gemini or Anthropic/);
  await assert.rejects(listProviderModels({provider:'anthropic',apiKey:'bad\nkey'}),/valid provider API key/);
  await assert.rejects(listProviderModels({provider:'openai',apiKey:'secret',fetcher:async()=>new Response('UPSTREAM_PRIVATE_ERROR',{status:401})}),
    error=>error.message.includes('rejected this API key') && !error.message.includes('UPSTREAM_PRIVATE_ERROR'));
});
