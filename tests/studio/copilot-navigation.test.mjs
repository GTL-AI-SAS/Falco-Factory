import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createCopilotUiNavigator, normalizeNavigationText, scoreNavigationCandidate } from '../../ui/copilot-navigation.js';
import { createStudioCopilotHandlers } from '../../ui/copilot-actions.js';
import { falcoActions } from '../../copilot/actions.manifest.js';
import { normalizeActions, validateAction } from '../../frontend-kit-template/actions/action-contract.js';

class FakeClassList {
  values = new Set();
  add(value) { this.values.add(value); }
  remove(value) { this.values.delete(value); }
  contains(value) { return this.values.has(value); }
}

class FakeElement {
  constructor({ id = '', tagName = 'SECTION', attrs = {}, text = '', hidden = false, open = true, scrollable = false } = {}) {
    this.id = id;
    this.tagName = tagName.toUpperCase();
    this.attributes = new Map(Object.entries(attrs));
    this.textContent = text;
    this.hidden = hidden;
    this.open = open;
    this.scrollable = scrollable;
    this.parentElement = null;
    this.children = [];
    this.ownerDocument = null;
    this.classList = new FakeClassList();
    this.scrollHeight = scrollable ? 900 : 100;
    this.clientHeight = scrollable ? 300 : 100;
    this.scrollTop = 0;
    this.rect = { top: 140, height: 40, bottom: 180, left: 0, right: 300, width: 300 };
    this.scrollCalls = [];
  }
  append(child) { child.parentElement = this; child.ownerDocument = this.ownerDocument; this.children.push(child); return child; }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); }
  getClientRects() { return this.isHidden() ? [] : [this.rect]; }
  isHidden() {
    let current = this;
    while (current) {
      if (current.hidden || current.inert || current.getAttribute('aria-hidden') === 'true') return true;
      if (current.tagName === 'DETAILS' && current !== this && !current.open) return true;
      current = current.parentElement;
    }
    return false;
  }
  querySelector(selector) {
    if (selector.includes('summary')) return this.children.find(child => child.tagName === 'SUMMARY') ?? null;
    if (/h[1-6]/.test(selector)) return this.children.find(child => /^H[1-6]$/.test(child.tagName)) ?? null;
    return null;
  }
  getBoundingClientRect() { return this.rect; }
  scrollIntoView(options) { this.scrollCalls.push({ type: 'intoView', options }); }
  scrollTo(options) { this.scrollCalls.push({ type: 'scrollTo', options }); this.scrollTop = options.top; }
}

class FakeDocument {
  constructor(elements) {
    this.elements = elements;
    this.body = new FakeElement({ tagName: 'BODY' });
    this.documentElement = new FakeElement({ tagName: 'HTML' });
    this.defaultView = {};
    for (const element of elements) element.ownerDocument = this;
    this.byId = new Map(elements.filter(element => element.id).map(element => [element.id, element]));
  }
  querySelectorAll() { return this.elements.filter(element =>
    element.getAttribute('data-falco-anchor') || element.getAttribute('data-falco-nav-label') ||
    /^H[1-6]$/.test(element.tagName) || (element.tagName === 'SECTION' && element.getAttribute('aria-label')) ||
    (element.getAttribute('role') === 'region' && element.getAttribute('aria-label'))
  ); }
  getElementById(id) { return this.byId.get(id) ?? null; }
}

function fakeWindow() {
  return {
    requestAnimationFrame(callback) { callback(); return 1; },
    getComputedStyle(element) { return { overflowY: element.scrollable ? 'auto' : 'visible', overflow: 'visible' }; },
    matchMedia() { return { matches: true }; },
    setTimeout() { return 1; },
    scrollTo() {}
  };
}

function makeWorkspaceFixture({ selectedProject = true, liveMonitor = false, collapsed = false, duplicate = false } = {}) {
  const create = new FakeElement({ id: 'createView', tagName: 'DIV', hidden: false, attrs: { 'data-falco-anchor': 'create-workspace', 'data-falco-nav-label': 'Create a Falco' } });
  const manage = new FakeElement({ id: 'manageView', tagName: 'DIV', hidden: true, attrs: { 'data-falco-anchor': 'manage-workspace', 'data-falco-nav-label': 'Manage Workers' } });
  const connections = new FakeElement({ id: 'connectionsView', tagName: 'SECTION', hidden: true, attrs: { 'data-falco-anchor': 'cloudflare-connections', 'data-falco-nav-label': 'Cloudflare Connections' } });
  const project = manage.append(new FakeElement({ id: 'manageProjectPanel', attrs: { 'data-falco-anchor': 'manage-project-selection', 'data-falco-nav-label': 'Linked project' }, text: 'Linked project' }));
  const editor = manage.append(new FakeElement({ id: 'manageEditorPanel', hidden: !selectedProject }));
  const quality = editor.append(new FakeElement({ id: 'qualificationGroup', attrs: {
    'data-falco-anchor': 'production-qualification', 'data-falco-nav-label': 'Production Qualification',
    'data-falco-nav-fallback': 'manageProjectPanel'
  }, text: 'Production Qualification' }));
  const live = quality.append(new FakeElement({ id: 'qualificationLiveMonitor', hidden: !liveMonitor, attrs: {
    'data-falco-anchor': 'live-test-operations', 'data-falco-nav-label': 'LIVE TEST OPERATIONS',
    'data-falco-nav-fallback': 'qualificationGroup|manageProjectPanel'
  }, text: 'LIVE TEST OPERATIONS' }));
  const provider = editor.append(new FakeElement({ id: 'providerCostControls', attrs: {
    'data-falco-anchor': 'provider-cost-controls', 'data-falco-nav-label': 'Provider & cost controls',
    'data-falco-nav-fallback': 'manageProjectPanel'
  }, text: 'Provider & cost controls' }));
  const details = editor.append(new FakeElement({ id: 'operationsPanel', tagName: 'DETAILS', open: !collapsed, attrs: {
    'data-falco-anchor': 'operations-history', 'data-falco-nav-label': 'Releases, backups & operations'
  } }));
  const summary = details.append(new FakeElement({ tagName: 'SUMMARY', text: 'Releases, backups & operations' }));
  const inner = details.append(new FakeElement({ id: 'backupHistory', attrs: {
    'data-falco-anchor': 'backup-history', 'data-falco-nav-label': 'Backup history'
  }, text: 'Backup history' }));
  const settingsA = manage.append(new FakeElement({ attrs: { 'data-falco-anchor': 'manage-settings', 'data-falco-nav-label': 'Settings' }, text: 'Settings' }));
  const settingsB = create.append(new FakeElement({ attrs: { 'data-falco-anchor': 'create-settings', 'data-falco-nav-label': 'Settings' }, text: 'Settings' }));
  const scrollPanel = editor.append(new FakeElement({ id: 'nestedScrollPanel', tagName: 'DIV', scrollable: true }));
  const nestedTarget = scrollPanel.append(new FakeElement({ attrs: { 'data-falco-anchor': 'nested-diagnostics', 'data-falco-nav-label': 'Nested diagnostics' } }));
  const all = [create, manage, connections, project, editor, quality, live, provider, details, summary, inner, settingsA, settingsB, scrollPanel, nestedTarget];
  const doc = new FakeDocument(all);
  let current = 'create';
  const navigateWorkspace = view => {
    if (!['create', 'manage', 'connections'].includes(view)) return false;
    current = view;
    create.hidden = view !== 'create';
    manage.hidden = view !== 'manage';
    connections.hidden = view !== 'connections';
    return true;
  };
  return { doc, win: fakeWindow(), create, manage, connections, project, editor, quality, live, provider, details, summary, inner, nestedTarget, scrollPanel, settingsA, settingsB, navigateWorkspace, get current() { return current; } };
}

test('semantic navigation normalizes case, accents and navigation filler words', () => {
  assert.equal(normalizeNavigationText('¿Dónde está LIVE TEST OPERATIONS?'), 'live test operations');
  assert.equal(normalizeNavigationText('Configuración de observabilidad'), 'configuracion observabilidad');
  assert.equal(scoreNavigationCandidate('LIVE TEST OPERATIONS', { anchor: true, labels: ['LIVE TEST OPERATIONS'], aliases: [] }).score, 104);
});

test('semantic navigation switches workspace and uses a visible fallback for conditional LIVE TEST OPERATIONS', async () => {
  const f = makeWorkspaceFixture({ selectedProject: true, liveMonitor: false });
  const nav = createCopilotUiNavigator({ documentRef: f.doc, windowRef: f.win, navigateWorkspace: f.navigateWorkspace });
  const result = await nav.navigateTo({ target: 'LIVE TEST OPERATIONS' });
  assert.equal(result.ok, true);
  assert.equal(result.data.navigationStatus, 'fallback');
  assert.equal(result.data.label, 'Production Qualification');
  assert.equal(f.current, 'manage');
  assert.equal(f.quality.scrollCalls.some(call => call.type === 'intoView'), true);
  assert.match(result.message, /no está visible|hidden/i);
});

test('semantic navigation falls back to project selection when Manage editor is unavailable', async () => {
  const f = makeWorkspaceFixture({ selectedProject: false });
  const nav = createCopilotUiNavigator({ documentRef: f.doc, windowRef: f.win, navigateWorkspace: f.navigateWorkspace });
  const result = await nav.navigateTo({ target: 'Provider & cost controls', scope: 'Manage' });
  assert.equal(result.ok, true);
  assert.equal(result.data.navigationStatus, 'fallback');
  assert.equal(result.data.label, 'Linked project');
  assert.equal(f.current, 'manage');
});

test('semantic navigation asks for clarification when the same title exists in multiple workspaces', async () => {
  const f = makeWorkspaceFixture({ duplicate: true });
  const nav = createCopilotUiNavigator({ documentRef: f.doc, windowRef: f.win, navigateWorkspace: f.navigateWorkspace });
  const result = await nav.navigateTo({ target: 'Settings' });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'navigation_target_ambiguous');
  assert.match(result.message, /varios destinos|several destinations/i);
  assert.equal(f.current, 'create');
});

test('scope resolves duplicate semantic titles to the requested workspace', async () => {
  const f = makeWorkspaceFixture();
  const nav = createCopilotUiNavigator({ documentRef: f.doc, windowRef: f.win, navigateWorkspace: f.navigateWorkspace });
  const result = await nav.navigateTo({ target: 'Settings', scope: 'Manage' });
  assert.equal(result.ok, true);
  assert.equal(result.data.view, 'manage');
});

test('collapsed details are not expanded unless the user explicitly asks', async () => {
  const f = makeWorkspaceFixture({ selectedProject: true, collapsed: true });
  const nav = createCopilotUiNavigator({ documentRef: f.doc, windowRef: f.win, navigateWorkspace: f.navigateWorkspace });
  const blocked = await nav.navigateTo({ target: 'Backup history' });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.code, 'navigation_target_collapsed');
  assert.equal(f.details.open, false);
  const opened = await nav.navigateTo({ target: 'Backup history', expand: true });
  assert.equal(opened.ok, true);
  assert.equal(f.details.open, true);
  assert.equal(opened.data.expanded, true);
});

test('nested semantic navigation scrolls the nearest panel rather than only the document', async () => {
  const f = makeWorkspaceFixture({ selectedProject: true });
  const nav = createCopilotUiNavigator({ documentRef: f.doc, windowRef: f.win, navigateWorkspace: f.navigateWorkspace });
  const result = await nav.navigateTo({ target: 'Nested diagnostics' });
  assert.equal(result.ok, true);
  assert.equal(f.scrollPanel.scrollCalls.some(call => call.type === 'scrollTo'), true);
  assert.equal(result.data.view, 'manage');
});

test('navigation fails closed when workspace switching is blocked', async () => {
  const f = makeWorkspaceFixture();
  const nav = createCopilotUiNavigator({ documentRef: f.doc, windowRef: f.win, navigateWorkspace: () => false });
  const result = await nav.navigateTo({ target: 'LIVE TEST OPERATIONS' });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'navigation_blocked');
  assert.equal(f.current, 'create');
});

test('navigation handler forwards only bounded semantic parameters to the local navigator', async () => {
  let received;
  const handlers = createStudioCopilotHandlers({ api:async()=>({}), navigateTo:async params => {
    received = params;
    return { ok:true, data:{ label:'Production Qualification', view:'manage', navigationStatus:'located', expanded:false }, message:'Located.' };
  } });
  const result = await handlers['studio.ui.navigate_to']({ target:' LIVE TEST OPERATIONS ', scope:'Manage', expand:false });
  assert.deepEqual(received, { target:'LIVE TEST OPERATIONS', scope:'Manage', expand:false });
  assert.equal(result.ok, true);
  assert.equal(result.data.label, 'Production Qualification');
  assert.equal((await handlers['studio.ui.navigate_to']({ target:'x'.repeat(121) })).code, 'navigation_target_invalid');
});

test('UI Intelligence action fits the unchanged v3 manifest byte ceiling and does not require confirmation', () => {
  const actions = normalizeActions(falcoActions);
  const action = actions.find(item => item.id === 'studio.ui.navigate_to');
  assert.equal(actions.length, 16);
  assert.ok(new TextEncoder().encode(JSON.stringify(actions)).length <= 4800);
  assert.equal(action.requiresConfirmation, false);
  assert.equal(validateAction({ id:'studio.ui.navigate_to', params:{ target:'LIVE TEST OPERATIONS', scope:'Manage', expand:false } }, actions)?.id, 'studio.ui.navigate_to');
  assert.equal(validateAction({ id:'studio.ui.navigate_to', params:{ scope:'Manage' } }, actions), null);
});

test('Studio HTML declares stable semantic anchors and the conditional live-test fallback', async () => {
  const html = await fs.readFile(new URL('../../ui/index.html', import.meta.url), 'utf8');
  assert.match(html, /data-falco-anchor="live-test-operations"/);
  assert.match(html, /data-falco-nav-fallback="qualificationGroup\|manageProjectPanel"/);
  assert.match(html, /data-falco-anchor="provider-cost-controls"/);
  assert.match(html, /data-falco-anchor="cloudflare-connections"/);
});
