import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createUiServer } from '../../lib/studio/ui-server.mjs';
import { createConnectionManager, getCloudflareSession, getCloudflareAuthDiagnostics } from '../../lib/cloudflare/cloudflare-auth.mjs';
import { createLogTokenStore } from '../../lib/cloudflare/log-tokens.mjs';
import { readProject } from '../../lib/projects/projects.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(),'falco-connections-browser-'));
const authHome = path.join(root,'auth'), A = 'a'.repeat(32), B = 'b'.repeat(32), C = 'c'.repeat(32);
const profiles = new Set(['team-a','team-b']), bindings = new Map(), calls = [], requests = [], responses = [], errors = [];
const accounts = p => p === 'team-a' ? [{ id:A,name:'Production' },{ id:B,name:'Development' }]
  : [{ id:p === 'team-b' ? B : p === 'falco-client-c' ? C : A,name:p }];
const ok = value => ({ code:0,stdout:typeof value === 'string' ? value : JSON.stringify(value),stderr:'' });
const wrangler = async (args, options = {}) => {
  calls.push({ args, options }); const profile = bindings.get(options.cwd) || 'default';
  if (args[1] === 'list') return ok('│ Profile │ Bound Directories │\n' + ['default',...profiles].map(p => `│ ${p} │ - │`).join('\n'));
  if (args[1] === 'activate') { bindings.set(args[3],args[2]); return ok('Bound'); }
  if (args[1] === 'create') { profiles.add(args[2]); return ok('Authorized'); }
  if (args[1] === 'delete') { profiles.delete(args[2]); return ok('Deleted'); }
  if (args[0] === 'whoami') return args.includes('--json') ? ok({ email:profile+'@example.com',accounts:accounts(profile) }) : ok('Encrypted file (profile.enc) with key in Windows Credential Manager');
  if (args[1] === 'token') return ok({ type:'oauth',token:'SECRET_CF_'+profile });
  throw new Error('Unexpected fixture command');
};
const diagnostics = opts => getCloudflareAuthDiagnostics({ ...opts,wrangler,authHome,env:{},cloudflareGet:async () => ({found:true,result:[]}) });
const manager = createConnectionManager({ root,authHome,wrangler,env:{},diagnostics });
const LOG_TOKEN = 'connection-log-token-0123456789', logReads = [];
const app = createUiServer({ root,port:0,runner:{ connections:manager,
  logTokens:createLogTokenStore({ protector:null }),
  logFetch:async (url,options) => { logReads.push(url); return options.headers.Authorization === 'Bearer '+LOG_TOKEN ? Response.json({success:true,result:{events:{events:[]}}}) : new Response(null,{status:403}); },
 authDiagnostics:diagnostics,
  session: p => getCloudflareSession(p,{wrangler,authHome,env:{}}),
  cloudWorkers: async input => { requests.push(input); return {accountId:input.accountId || A,workers:[{name:'falco-'+(input.authProfile || 'default')},
    // Seen as not deployed through team-a only, so opening it there must not offer to delete the local copy.
    ...(input.authProfile === 'team-a' ? [] : [{name:'falco-profile-browser'}])]}; },
  remoteReader: async () => null,
  workerEndpoint: async p => `https://${p.name}.demo.workers.dev/chat`,
  readDeployedProject: async () => { throw new Error('This local project has not been deployed.'); },
  connectionStatus: async () => ({ wranglerReady:true,version:'4.166.0',installedVersion:'4.166.0',cliPresent:true,nodeVersion:process.version,platform:process.platform })
} });
const nativeFetch = globalThis.fetch;
globalThis.fetch = async (target,options) => String(target).startsWith('https://api.anthropic.com/v1/models')
  ? Response.json({data:[{id:'claude-sonnet-4-6',display_name:'Claude Sonnet 4.6',lifecycle:'active'}],has_more:false}) : nativeFetch(target,options);
const url = await app.listen();
const browser = await chromium.launch({ ...(process.env.FALCO_CHROMIUM ? {executablePath:process.env.FALCO_CHROMIUM} : {}),headless:true });
try {
  const page = await browser.newPage({reducedMotion:'reduce'});
  page.setDefaultTimeout(15000);
  page.on('pageerror',e => errors.push(e.message));
  page.on('dialog',dialog => void dialog.accept());
  page.on('response',r => { if (new URL(r.url()).pathname.startsWith('/api/')) void r.text().then(text => responses.push(text)).catch(() => {}); });
  await page.goto(url); await page.waitForSelector('#studioApp:not([inert])');
  await page.locator('#authDiagnosticsPanel').evaluate(el => {el.open=true;});
  await page.locator('#openConnections').click();
  await page.waitForFunction(() => document.querySelectorAll('.connection-card').length === 3);
  assert.equal(await page.locator('#connectionsView').isVisible(),true);
  assert.equal(await page.locator('#sidebarConnections').getAttribute('aria-current'),'page');
  const teamA = page.locator('.connection-card').filter({has:page.getByRole('heading',{name:'team-a',exact:true})});
  await teamA.locator('.connection-account-list').getByText('Production',{exact:false}).waitFor();
  assert.match(await teamA.innerText(),/Windows Credential Manager/);
  assert.match(await teamA.innerText(),new RegExp(A));
  assert.equal(await page.locator('.connection-card').getByRole('button',{name:'Delete connection'}).count(),0);
  await page.waitForFunction(() => document.querySelector('#connectionNotice').textContent.includes('Select the account you want to use'));
  const teamASelect=teamA.locator('.connection-account-select'); await teamASelect.selectOption(A);
  await teamA.getByRole('button',{name:'Verify',exact:true}).click();
  await teamA.getByText('Workers read verified',{exact:true}).waitFor();
  await page.locator('#addConnection').click(); await page.locator('#connectionName').fill('Client C');
  assert.equal(await page.locator('#connectionProfile').inputValue(),'client-c');
  await page.locator('#authenticateConnection').click();
  await page.waitForFunction(() => document.querySelector('#connectionNotice').textContent.includes('verified with secure'));
  assert.ok(calls.some(c => c.args.join(' ') === 'auth create falco-client-c'));
  // A new connection offers log access straight away, before any download can fail.
  await page.locator('#logTokenDialog[open]').waitFor();
  await page.locator('#logTokenInput').fill(LOG_TOKEN); await page.locator('#logTokenSubmit').click();
  await page.locator('#logTokenDialog').waitFor({state:'hidden'});
  const clientC = page.locator('.connection-card').filter({has:page.getByRole('heading',{name:'Client C',exact:true})});
  await clientC.getByText('Log access ready until Studio closes',{exact:true}).waitFor();
  assert.ok(logReads.every(url => url.includes(C)),'the token is checked against its own account only');
  await teamA.getByText('Log access not set up',{exact:true}).first().waitFor();
  await page.locator('#closeConnections').click();
  await page.waitForFunction(() => document.querySelector('#createDeploymentTarget').options.length >= 5);
  assert.equal(await page.locator('#createDeploymentTarget').inputValue(),'','Create must not silently select a default account');
  const targetA = JSON.stringify(['team-a', A]);
  await page.locator('#createDeploymentTarget').selectOption(targetA);
  await page.locator('#business').fill('Profile Browser'); await page.locator('#name').fill('falco-profile-browser');
  await page.locator('#apiKey').fill('anthropic-test-key'); await page.locator('#loadModels').click();
  await page.waitForFunction(() => document.querySelector('#modelHelp').dataset.state === 'success');
  await page.locator('#model').selectOption('claude-sonnet-4-6');
  await page.locator('#generateBtn').click();
  await page.waitForFunction(() => document.querySelector('#consoleBody').textContent.includes('Files generated successfully'));
  const p = await readProject(root,'falco-profile-browser'); assert.equal(p.authProfile,'team-a'); assert.equal(p.accountId,A);
  await page.locator('#sidebarManage').click(); await page.locator('#remoteAuthProfile').selectOption('team-b');
  await page.waitForFunction(() => document.querySelector('#remoteWorkerList').textContent.includes('falco-team-b'));
  assert.ok(requests.some(r => r.authProfile === 'team-b' && r.accountId === B));
  await page.locator('#manageProject').selectOption(p.folder);
  await page.waitForFunction(() => document.querySelector('#managedConnection').textContent === 'team-a');
  // The Worker list follows the loaded Falco: same connection, account and Workers.
  await page.waitForFunction(() => document.querySelector('#remoteWorkerList').textContent.includes('falco-team-a'));
  assert.equal(await page.locator('#remoteAuthProfile').inputValue(),'team-a');
  assert.equal(await page.locator('#remoteAccountSelect').inputValue(),A);
  assert.ok(requests.some(r => r.authProfile === 'team-a' && r.accountId === A));
  assert.equal(await page.locator('#staleLocalProjectsDialog').evaluate(d => d.open),false);
  // Same result from the project list in the sidebar, even after browsing another account.
  await page.locator('#remoteAuthProfile').selectOption('falco-client-c');
  await page.waitForFunction(() => document.querySelector('#remoteWorkerList').textContent.includes('falco-falco-client-c'));
  await page.locator('#sidebarCreate').click();
  const before = requests.length;
  await page.locator('#projectList .project-click').first().click();
  await page.waitForFunction(() => document.querySelector('#remoteWorkerList').textContent.includes('falco-team-a'));
  assert.equal(await page.locator('#remoteAuthProfile').inputValue(),'team-a');
  assert.equal(await page.locator('#remoteAccountSelect').inputValue(),A);
  assert.ok(requests.slice(before).every(r => r.authProfile === 'team-a' && r.accountId === A),'the previous account is not queried again');
  await page.waitForFunction(() => document.querySelector('#managedConnection').textContent === 'team-a');
  await page.locator('#projectConnectionEditor').evaluate(el => {el.open=true;});
  await page.locator('#managedAuthProfile').selectOption('falco-client-c');
  await page.waitForFunction(() => document.querySelector('#managedConnectionAccount').value === 'c'.repeat(32));
  // Account changes remain guarded; switching profiles on the same account can save directly.
  await page.locator('#managedAuthProfile').selectOption('');
  await page.waitForFunction(() => document.querySelector('#managedConnectionAccount').value === 'a'.repeat(32));
  await page.locator('#saveProjectConnection').click();
  await page.waitForFunction(() => document.querySelector('#projectConnectionStatus').textContent.includes('Local assignment saved'));
  assert.equal((await readProject(root,p.folder)).authProfile,'');
  await page.locator('#openConnections').click();
  const client = page.locator('.connection-card').filter({has:page.getByRole('heading',{name:'Client C',exact:true})});
  const priorOperation = await page.evaluate(async () => (await (await fetch('/api/connections/operation')).json()).operation.id);
  await client.getByRole('button',{name:'Reauthenticate',exact:true}).click();
  await page.waitForFunction(async priorId => {
    const { operation } = await (await fetch('/api/connections/operation')).json();
    return operation.id !== priorId && operation.status === 'connected';
  }, priorOperation);
  await page.waitForFunction(() => document.querySelector('#connectionProgress').hidden);
  assert.equal(calls.filter(c => c.args.join(' ') === 'auth create falco-client-c').length,2);
  assert.ok(calls.filter(c => c.args[1] === 'create').every(c => c.options.env.CLOUDFLARE_AUTH_USE_KEYRING === 'true'));
  await page.locator('#sidebarConnections').click();
  await page.waitForFunction(() => document.querySelectorAll('.connection-card').length === 4);
  assert.ok(!responses.some(r => r.includes('SECRET_CF_') || r.includes(LOG_TOKEN))); assert.deepEqual(errors,[]);
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  console.log('Connection browser E2E passed: dedicated Connections tab, profile status, account verification, default-account UI, new falco- profile, reauthentication confirmation, project routing, token exclusion and mobile layout.');
} finally { await browser.close(); await app.close(); await fs.rm(root,{recursive:true,force:true}); }
