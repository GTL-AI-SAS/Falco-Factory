import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { estimateTokens } from '../../frontend-kit-template/actions/action-contract.js';

test('token estimator is script-aware and not tied to fixed 8k/16k warnings',async()=>{
  assert.equal(estimateTokens('hello world'),2);
  assert.equal(estimateTokens('one two three'),3);
  assert.equal(estimateTokens('你好'),2);
  const contract=await fs.readFile(new URL('../../frontend-kit-template/actions/action-contract.js',import.meta.url),'utf8');
  assert.equal(contract.includes('TOKEN_WARNING'),false);
  assert.equal(contract.includes('TOKEN_HIGH_WARNING'),false);
  assert.equal(contract.includes('faqBytes + instructionsBytes + (actions.length ? actionBytes : 0)'),false);
});

test('Studio serves the frontend-only token helper without routing through Worker runtime source',async()=>{
  const server=await fs.readFile(new URL('../../lib/studio/ui-server.mjs',import.meta.url),'utf8');
  assert.ok(server.includes('../../frontend-kit-template/actions/action-contract.js'));
});

test('Create action manifest header uses a single aligned title group and upload control',async()=>{
  const html=await fs.readFile(new URL('../../ui/index.html',import.meta.url),'utf8');
  assert.match(html,/class="action-manifest-header"/);
  assert.ok(html.includes('class="action-manifest-title"')&&html.includes('Action manifest')&&html.includes('JSON')&&html.includes('for="actionsFile"'));
  const css=await fs.readFile(new URL('../../ui/styles.css',import.meta.url),'utf8');
  assert.ok(css.includes('.action-manifest-header{'));
  assert.ok(css.includes('.action-manifest-title{'));
});


test('Examples status distinguishes library version from schema version and action capacity keeps useful precision',async()=>{
  const app=await fs.readFile(new URL('../../ui/app.js',import.meta.url),'utf8');
  assert.match(app,/library \$\{library\.libraryVersion\} · schema \$\{library\.schemaVersion\}/);
  assert.doesNotMatch(app,/schema \$\{library\.libraryVersion\}/);
  assert.match(app,/const fmtAction = n => \(n\/1000\)\.toFixed\(2\)/);
});
