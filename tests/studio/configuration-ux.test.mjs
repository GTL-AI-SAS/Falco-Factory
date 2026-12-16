import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const html = fs.readFileSync(path.join(root, 'ui/index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'ui/styles.css'), 'utf8');

function blockFrom(start, tag = 'section') {
  const offset = html.indexOf(start);
  assert.notEqual(offset, -1, `Missing block start: ${start}`);
  const tokens = new RegExp(`<${tag}\\b[^>]*>|</${tag}>`, 'gi');
  tokens.lastIndex = offset;
  let depth = 0;
  for (let match; (match = tokens.exec(html));) {
    if (match[0].startsWith('</')) {
      depth -= 1;
      if (depth === 0) return html.slice(offset, tokens.lastIndex);
    } else if (!match[0].endsWith('/>')) depth += 1;
  }
  assert.fail(`Unclosed ${tag} block: ${start}`);
}

function section(id) {
  return blockFrom(`<section class="${id === 'sectionIdentity' || id === 'sectionActions' || id === 'sectionIntelligence' || id === 'sectionKnowledge' || id === 'sectionLaunch' ? 'panel config-section' : 'config-section'}" id="${id}"`, 'section');
}

test('Create is a five-part guided configuration with a persistent context strip', () => {
  for (const [step, href] of [['identity','#sectionIdentity'],['intelligence','#sectionIntelligence'],['knowledge','#sectionKnowledge'],['actions','#sectionActions'],['review','#sectionLaunch']]) {
    assert.match(html, new RegExp(`data-config-step="${step}"[^>]*href="${href}"|href="${href}"[^>]*data-config-step="${step}"`));
  }
  for (const id of ['createContextWorker','createContextModel','createContextTarget','createProgressStatus']) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(html, /data-config-section="identity"/);
  assert.match(html, /data-config-section="intelligence"/);
  assert.match(html, /data-config-section="knowledge"/);
  assert.match(html, /data-config-section="actions"/);
  assert.match(html, /data-config-section="review"/);
});

test('Create places the exact deployment account with identity and the frontend greeting with client experience', () => {
  const identity = section('sectionIdentity');
  const actions = section('sectionActions');
  assert.match(identity, /id="createDeploymentTarget"/);
  assert.match(identity, /id="refreshCreateAccounts"/);
  const intelligence = section('sectionIntelligence');
  const knowledge = section('sectionKnowledge');
  assert.match(intelligence, /id="createTelemetryPanel"/);
  assert.match(knowledge, /id="createContentBudget"/);
  assert.match(actions, /id="welcomeMessage"/);
  assert.match(actions, /id="createWelcomePreviewText"/);
  assert.match(actions, /id="createExamplesPanel"/);
  assert.match(actions, /id="createActionCheckArea"/);
});

test('Create clearly separates read-only preview, local generation and remote deployment', () => {
  const review = section('sectionLaunch');
  assert.match(review, /id="previewBtn"/);
  assert.match(review, /id="generateBtn"[\s\S]*?LOCAL ONLY/);
  assert.match(review, /id="deployBtn"[\s\S]*?REMOTE WRITE · CONFIRM/);
  assert.match(review, /Generate & deploy to Cloudflare/);
  assert.match(review, /id="reviewConfiguration"/);
});

test('Manage uses the same configuration groups and keeps all saved controls reachable', () => {
  const target = section('manageTargetSection');
  const ai = section('manageAiSection');
  const behavior = section('manageBehaviorSection');
  const client = section('manageClientSection');
  const review = section('manageReviewSection');
  assert.match(target, /id="manageOrigins"/);
  assert.match(ai, /id="managedProviderEdit"/);
  assert.match(ai, /id="manageFallbackChainJson"/);
  assert.match(ai, /id="manageAiDraftStatus"/);
  assert.match(ai, /id="manageTelemetryProfile"/);
  assert.match(ai, /id="manageBudget"/);
  assert.match(behavior, /id="manageStorageCard"/);
  assert.match(behavior, /id="manageInstructions"/);
  assert.match(behavior, /id="manageFaq"/);
  assert.match(behavior, /id="sectionRows"/);
  assert.match(behavior, /id="manageContentBudget"/);
  assert.match(client, /id="manageWelcomeMessage"/);
  assert.match(client, /id="manageWelcomePreviewText"/);
  assert.match(client, /id="manageActionsPanel"/);
  assert.match(client, /id="manageExamplesPanel"/);
  assert.match(review, /id="manageDiff"/);
  assert.match(review, /id="discardChanges"/);
  assert.match(review, /id="saveDeploy"/);
  assert.match(html, /id="operationsPanel"/);
  assert.match(html, /id="qualityObservabilityPanel"/);
  assert.match(html, /id="qualificationLivePause"/);
  assert.match(html, /id="qualificationReady"/);
});

test('configuration navigation reveals the existing Manage sections without changing operation semantics', () => {
  for (const id of ['manageTargetLink','manageAiLink','manageEditLink','manageClientLink','manageReviewLink','manageOpsLink','manageQualityLink']) {
    assert.match(html, new RegExp(`id="${id}"`));
    assert.match(app, new RegExp(`'${id}'`));
  }
  assert.match(app, /parent instanceof HTMLDetailsElement\) parent\.open = true/);
  assert.match(app, /target\.scrollIntoView/);
  assert.match(app, /function updateManageSettingsStatus/);
  assert.match(app, /Unsaved settings/);
  assert.match(app, /Unsaved content changes/);
  assert.match(html, /id="saveWelcomeMessage"/);
  assert.match(app, /saveWelcomeMessage'\)\.addEventListener/);
  assert.match(app, /startManageJob\('settings'/);
  assert.match(app, /startManageJob\('update'/);
});

test('model catalogs auto-fetch after key entry and stale responses are discarded', () => {
  assert.match(app, /function scheduleCatalog/);
  assert.match(app, /dataset\.autoFetch='true'/);
  assert.match(app, /modelFetchSerials\.get\(selectId\) !== serial/);
  assert.match(app, /if \(!automatic\) sounds\.play\('error'\)/);
  assert.match(html, /Models load automatically after you enter a valid provider key/);
  assert.match(html, /fallback catalog loads automatically/i);
  assert.match(html, /loadManagedModels/);
  assert.match(html, /loadManagedFallbackModels/);
});

test('new UX styles are responsive and preserve focus/scroll affordances', () => {
  assert.match(css, /\.config-step-nav/);
  assert.match(css, /\.config-context-strip/);
  assert.match(css, /\.config-section-heading/);
  assert.match(css, /scroll-margin-top/);
  assert.match(css, /@media \(max-width: 730px\)/);
  assert.match(css, /@media \(max-width: 430px\)/);
});

test('all IDs remain unique after regrouping controls', () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
  assert.deepEqual([...new Set(duplicates)], []);
});
