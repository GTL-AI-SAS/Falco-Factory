import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

let chromium;
try { ({ chromium } = await import('playwright')); } catch { /* Same optional dependency as other browser suites. */ }

test('semantic UI navigation switches workspace, resolves aliases, scrolls nested panels and handles hidden/ambiguous/collapsed targets in Chromium', async t => {
  if (!chromium) return t.skip('Playwright is not installed in this host project. Run npm ci before the browser QA suite.');
  const source = await fs.readFile(new URL('../../../../ui/copilot-navigation.js', import.meta.url), 'utf8');
  const browserSource = source.replace(/\bexport function\b/g, 'function');
  let browser;
  try {
    try {
      browser = await chromium.launch({
        ...(process.env.FALCO_CHROMIUM ? { executablePath: process.env.FALCO_CHROMIUM } : {}),
        headless: true
      });
    } catch (error) {
      return t.skip(`Playwright browser binary unavailable: ${error.message}`);
    }
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
      body{margin:0;font:16px sans-serif} .workspace{padding:24px;min-height:1200px}
      #manageView{padding-top:80px} .scroll-panel{height:180px;overflow:auto;border:1px solid #888;width:420px}
      .scroll-content{height:700px;position:relative}.nested-target{position:absolute;top:560px;left:12px}
      .falco-navigation-target{outline:2px solid #16a085;outline-offset:5px}
    </style></head><body>
      <main id="createView" class="workspace" data-falco-anchor="create-workspace" data-falco-nav-label="Create a Falco">
        <h1>Create</h1><section data-falco-anchor="create-settings" data-falco-nav-label="Settings">Create settings</section>
      </main>
      <main id="manageView" class="workspace" hidden data-falco-anchor="manage-workspace" data-falco-nav-label="Manage Workers">
        <section id="manageEditorPanel">
          <section id="manageProjectPanel" data-falco-anchor="manage-project-selection" data-falco-nav-label="Linked project">Linked project</section>
          <section id="qualificationGroup" data-falco-anchor="production-qualification" data-falco-nav-label="Production Qualification" data-falco-nav-aliases="technical qualification|technical gate" data-falco-nav-fallback="manageProjectPanel">
            <h2>Production Qualification</h2>
            <section id="qualificationLiveMonitor" hidden data-falco-anchor="live-test-operations" data-falco-nav-label="LIVE TEST OPERATIONS" data-falco-nav-aliases="live AI tests|live qualification monitor" data-falco-nav-fallback="qualificationGroup|manageProjectPanel">LIVE TEST OPERATIONS</section>
          </section>
          <section id="providerCostControls" data-falco-anchor="provider-cost-controls" data-falco-nav-label="Provider &amp; cost controls" data-falco-nav-aliases="provider configuration|cost controls">Provider &amp; cost controls</section>
          <section data-falco-anchor="manage-settings" data-falco-nav-label="Settings">Manage settings</section>
          <details id="operationsPanel" data-falco-anchor="operations-history" data-falco-nav-label="Releases, backups &amp; operations"><summary>Releases, backups &amp; operations</summary><section id="backupHistory" data-falco-anchor="backup-history" data-falco-nav-label="Backup history">Backup history</section></details>
          <div id="nestedPanel" class="scroll-panel"><div class="scroll-content"><section id="nestedDiagnostics" class="nested-target" data-falco-anchor="nested-diagnostics" data-falco-nav-label="Nested diagnostics">Nested diagnostics</section></div></div>
        </section>
      </main>
    </body></html>`;
    await page.setContent(html);
    const install = `(function(){ const factory = new Function(${JSON.stringify(browserSource + '\nreturn { createCopilotUiNavigator };')}); const api = factory(); window.switchStudioView = view => { document.querySelector('#createView').hidden = view !== 'create'; document.querySelector('#manageView').hidden = view !== 'manage'; return ['create','manage','connections'].includes(view); }; window.falcoNav = api.createCopilotUiNavigator({documentRef:document,windowRef:window,navigateWorkspace:window.switchStudioView}); window.falcoNavReady = true; })()`;
    await page.evaluate(install);
    await page.waitForFunction('window.falcoNavReady === true');

    const fallback = await page.evaluate(`window.falcoNav.navigateTo({target:'LIVE TEST OPERATIONS'})`);
    assert.equal(fallback.ok,true);
    assert.equal(fallback.data.navigationStatus,'fallback');
    assert.equal(fallback.data.label,'Production Qualification');
    assert.equal(await page.evaluate("document.querySelector('#manageView').hidden"),false,'The Manage workspace must be activated.');

    await page.evaluate("document.querySelector('#qualificationLiveMonitor').hidden = false");
    const located = await page.evaluate(`window.falcoNav.navigateTo({target:'live ai tests'})`);
    assert.equal(located.ok,true);
    assert.equal(located.data.navigationStatus,'located');
    assert.equal(await page.evaluate("document.querySelector('#qualificationLiveMonitor').classList.contains('falco-navigation-target')"),true);

    const nested = await page.evaluate(`window.falcoNav.navigateTo({target:'Nested diagnostics'})`);
    assert.equal(nested.ok,true);
    assert.ok(await page.evaluate("document.querySelector('#nestedPanel').scrollTop > 0"),'The nearest nested scroll panel must move.');

    const collapsed = await page.evaluate(`window.falcoNav.navigateTo({target:'Backup history'})`);
    assert.equal(collapsed.ok,false);
    assert.equal(collapsed.code,'navigation_target_collapsed');
    assert.equal(await page.evaluate("document.querySelector('#operationsPanel').open"),false);
    const expanded = await page.evaluate(`window.falcoNav.navigateTo({target:'Backup history',expand:true})`);
    assert.equal(expanded.ok,true);
    assert.equal(expanded.data.expanded,true);
    assert.equal(await page.evaluate("document.querySelector('#operationsPanel').open"),true);

    const ambiguous = await page.evaluate(`window.falcoNav.navigateTo({target:'Settings'})`);
    assert.equal(ambiguous.ok,false);
    assert.equal(ambiguous.code,'navigation_target_ambiguous');
    const scoped = await page.evaluate(`window.falcoNav.navigateTo({target:'Settings',scope:'Manage'})`);
    assert.equal(scoped.ok,true);
    assert.equal(scoped.data.view,'manage');
  } finally {
    await browser?.close();
  }
});
