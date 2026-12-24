/** Export a fully public, design-neutral frontend ZIP. No Worker code or secrets. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipFiles } from '../shared/zip.mjs';
import { normalizeOrigins } from './origins.mjs';
import { normalizeClientActions } from './client-actions.mjs';
import { createWorkerQaArtifacts } from '../../samy-qa/lib/manifest.mjs';
import {normalizeWelcomeMessage} from './welcome-message.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TEMPLATE_DIR = path.join(ROOT, 'frontend-kit-template');
const QA_DIR = path.join(ROOT, 'samy-qa');
const QA_ENGINE_FILES = [
  'README.md', 'package.json', 'cli.mjs', 'lib/cli.mjs', 'lib/manifest.mjs', 'lib/validate.mjs', 'lib/simulation.mjs', 'lib/live-client.mjs',
  'schemas/falco-spec.schema.json', 'schemas/use-case.schema.json',
  'schemas/discovery-catalog.schema.json', 'schemas/capability-gaps.schema.json', 'schemas/product-spec.schema.json'
];
const QA_WORKER_TEMPLATES = [
  ['templates/worker-README.md', 'README.md'],
  ['templates/tests/contract/manifest.test.mjs', 'tests/contract/manifest.test.mjs'],
  ['templates/tests/simulation/workflows.test.mjs', 'tests/simulation/workflows.test.mjs'],
  ['templates/tests/browser/README.md', 'tests/browser/README.md'],
  ['templates/tests/browser/widget-workflow.test.mjs', 'tests/browser/widget-workflow.test.mjs'],
  ['templates/tests/live/README.md', 'tests/live/README.md'],
  ['templates/product-spec.json', 'product-spec.json'],
  ['templates/discovery/README.md', 'discovery/README.md'],
  ['templates/discovery/discovery-catalog.json', 'discovery/discovery-catalog.json'],
  ['templates/discovery/capability-gaps.json', 'discovery/capability-gaps.json'],
  ['templates/discovery/discovery-notes.md', 'discovery/discovery-notes.md']
];
const FILES = [
  'core/falco-client.js', 'core/falco-workflow.js', 'actions/action-controller.js', 'actions/action-contract.js', 'integration/api-actions.example.js', 'actions/actions.manifest.js', 'ACTION_INTEGRATION_GUIDE.md',
  'widget/falco-widget.html', 'widget/falco-widget.css', 'widget/falco-widget.js',
  'config/falco.config.js', 'demo/index.html', 'demo/server.mjs',
  'ABRIR_FALCO_KIT.cmd',
  'integration/ABRIR_DEMO.cmd', 'integration/tools/falco-static-server.mjs',
  'README.md', 'LEER_PRIMERO_AGENTE.md', 'AGENT_GUIDE.md', 'USE_CASE_DISCOVERY_AGENT.md', 'API_CONTRACT.md', 'PRIVACY_TEMPLATE.md', 'QA_CHECKLIST.md', 'QUALIFICATION_TESTS_GUIDE.md', 'QUALIFICATION_TESTS.schema.json', 'TESTS.example.json',
];
const VALID_NAME = /^(?:falco|fox)-[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function validateKitInfo({ name, endpoint, allowedOrigins, actions = [], actionProtocol = 2, welcomeMessage }) {
  if (typeof name !== 'string' || name.length > 63 || !VALID_NAME.test(name)) throw new Error('Only a valid Falco Worker may be exported.');
  let url;
  try { url = new URL(endpoint); } catch { throw new Error('Unable to determine the Worker HTTPS endpoint.'); }
  if (url.protocol !== 'https:' || !url.hostname || !url.pathname.endsWith('/chat') ||
      url.username || url.password || url.search || url.hash) throw new Error('Frontend endpoint must be a public HTTPS /chat URL.');
  if (![2, 3].includes(actionProtocol)) throw new Error('Frontend action protocol must be 2 or 3.');
  return { name, endpoint: url.href, allowedOrigins: normalizeOrigins(allowedOrigins), actions: normalizeClientActions(actions), actionProtocol, welcomeMessage:normalizeWelcomeMessage(welcomeMessage) };
}

function privacySettings(input) {
  const url = input?.url ?? '';
  const notice = input?.notice ?? '';
  if (typeof notice !== 'string' || notice.length > 400 || /[\u0000-\u0008\u000b-\u001f]/.test(notice)) throw new Error('Privacy notice must be plain text up to 400 characters.');
  if (url) {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error('Privacy policy URL must be public HTTPS.');
  }
  return { url, notice };
}


export async function detectActionProtocol(endpoint, { fetcher = fetch, timeoutMs = 3000 } = {}) {
  let health;
  try { health = new URL('/health', endpoint).href; } catch { return 2; }
  try {
    const response = await fetcher(health, { method: 'GET', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) return 2;
    const data = await response.json();
    return data?.actionProtocolVersion === 3 ? 3 : 2;
  } catch { return 2; }
}

export async function createFrontendKit(info, { templateDir = TEMPLATE_DIR } = {}) {
  const meta = validateKitInfo(info);
  const config = {
    endpoint: meta.endpoint,
    assistantName: 'Assistant',
    launcherLabel: 'Chat',
    welcomeMessage: meta.welcomeMessage,
    placeholder: 'Write a message',
    timeoutMs: 28000,
    maxHistory: 8,
    actionProtocol: meta.actionProtocol,
    maxWorkflowSteps: 5,
    privacy: privacySettings(info.privacy),
  };
  const entries = new Map();
  for (const file of FILES) {
    let content = await fs.readFile(path.join(templateDir, file), 'utf8');
    if (file === 'actions/actions.manifest.js') content = content.replace('__FALCO_ACTIONS__', JSON.stringify(meta.actions, null, 2));
    if (file === 'config/falco.config.js') content = content.replace('__FALCO_CONFIG__', JSON.stringify(config, null, 2));
    if (file === 'AGENT_GUIDE.md') content = content.replaceAll('__WORKER_NAME__', meta.name);
    if (file === 'README.md') {
      content = content.replaceAll('__WORKER_NAME__', meta.name)
        .replaceAll('__CHAT_ENDPOINT__', meta.endpoint)
        .replaceAll('__ALLOWED_ORIGINS__', meta.allowedOrigins.map(x => '- `'+x+'`').join('\n'));
    }
    // Linux checkouts use LF; Windows launchers must always export as CRLF.
    if (file.endsWith('.cmd')) content = content.replace(/\r\n|\r|\n/g, '\r\n');
    entries.set(file, content);
  }
  const exportedAt = new Date().toISOString();
  entries.set('ACTIONS_MANIFEST.json', JSON.stringify({ worker: meta.name, endpoint: meta.endpoint, actions: meta.actions, actionProtocolVersion: meta.actionProtocol, verifiedFrom: 'Cloudflare deployed Worker bindings at export time', exportedAt }, null, 2) + '\n');
  entries.set('ALLOWED_ORIGINS.json', JSON.stringify({
    worker: meta.name, endpoint: meta.endpoint, origins: meta.allowedOrigins,
    verifiedFrom: 'Cloudflare deployed Worker bindings at export time', exportedAt: new Date().toISOString(),
  }, null, 2) + '\n');
  // Per-Worker QA is generated from the exact exported action manifest. The generated use cases are drafts until reviewed by the integration agent.
  for (const file of QA_ENGINE_FILES) {
    entries.set(`samy-qa/${file}`, await fs.readFile(path.join(QA_DIR, file), 'utf8'));
  }
  const qaWorkerFiles = createWorkerQaArtifacts({ worker: meta.name, endpoint: meta.endpoint, actions: meta.actions, actionProtocolVersion: meta.actionProtocol, exportedAt });
  for (const [relative, content] of qaWorkerFiles) entries.set(`samy-qa/${meta.name}/${relative}`, content);
  for (const [source, destination] of QA_WORKER_TEMPLATES) {
    let content = await fs.readFile(path.join(QA_DIR, source), 'utf8');
    content = content.replaceAll('__WORKER__', meta.name);
    entries.set(`samy-qa/${meta.name}/${destination}`, content);
  }
  entries.set('ALLOWED_ORIGINS.md', `# Allowed website origins — ${meta.name}\n\nVerified from Cloudflare's deployed Worker settings when this ZIP was exported.\n\n${meta.allowedOrigins.map(x => '- \`' + x + '\`').join('\n')}\n\nThese are exact **scheme + host + port** origins, not complete page URLs.\n\n- For GitHub Pages, a project path is not part of Origin (e.g. https://gtl-ai-sas.github.io).\n- For Cloudflare Pages, use the actual https://...pages.dev origin.\n- Local file:// sends Origin: null and is deliberately NOT allowed.\n- The allowlist may change after this ZIP is exported. Re-export to obtain the latest verified list.\n- CORS does not authenticate API callers: preserve Cloudflare rate limiting.\n`);
  const filename = `${meta.name}-frontend-kit.zip`;
  return { filename, bytes: zipFiles(entries, { maxFiles: 150 }), files: [...entries.keys()], endpoint: meta.endpoint, actionProtocol: meta.actionProtocol };
}
