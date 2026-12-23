import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipFiles } from '../lib/shared/zip.mjs';
import { VERSION, WRANGLER_VERSION } from '../lib/shared/args.mjs';
import { inspectCopilotManifestSync } from './sync-copilot-manifest.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const actionSync = await inspectCopilotManifestSync(root);
if (!actionSync.valid) throw new Error('Refusing to package with Copilot action-contract drift:\n' + actionSync.errors.join('\n'));
const excludes = new Set(['.git','node_modules','.generated','.wrangler','.falco-test-lab','.falco-operations','.falco-connections.json','dist','coverage','test-results','.DS_Store','Thumbs.db','.idea','.vscode']);
const includes = new Set(['.github','assets','bin','copilot','docs','examples','falco-qa','frontend-kit-template','falco_configuration','lib','scripts','templates','tests','ui']);
const rootFiles = new Set(['.gitignore','AGENTS.md','README.md','INSTALL.md','Falco Studio.exe','main.cmd','package.json']);
const selected = new Map();
let packageLockCurrent = false;
try {
  const lock = JSON.parse(await fs.readFile(path.join(root, 'package-lock.json'), 'utf8'));
  packageLockCurrent = lock.packages?.['']?.devDependencies?.wrangler === WRANGLER_VERSION
    && lock.packages?.['node_modules/wrangler']?.version === WRANGLER_VERSION
    && lock.packages?.['node_modules/miniflare']?.version === '5.20261119.0-beta'
    && lock.packages?.['node_modules/workerd']?.version === '1.20261119.1'
    && lock.packages?.['node_modules/undici']?.version === '7.30.2';
} catch { packageLockCurrent = false; }

async function addTree(directory = '') {
  const files = await fs.readdir(path.join(root, directory), { withFileTypes: true });
  for (const file of files.sort((a, b) => a.name < b.name ? -1 : 1)) {
    const relative = directory ? directory + '/' + file.name : file.name;
    if (excludes.has(file.name) || /^\.env|^\.dev\.vars|^\.falco-connections\.json\.|\.(?:log|bak|tmp|swp)$/i.test(file.name)) continue;
    // Run reports are private local output. Preserve only the active report marker;
    // explicitly archived historical evidence is maintained as part of the source tree.
    if (/^falco-qa\/(?!archive\/)[^/]+\/reports\//.test(relative) && !/^falco-qa\/[^/]+\/reports\/\.gitkeep$/.test(relative)) continue;
    if (file.isDirectory() && (directory || includes.has(file.name))) await addTree(relative);
    else if (file.isFile() && (directory || rootFiles.has(file.name) || (file.name === 'package-lock.json' && packageLockCurrent))) {
      const content = await fs.readFile(path.join(root, relative));
      selected.set(relative, file.name.endsWith('.cmd') ? content.toString('utf8').replace(/\r\n|\r|\n/g, '\r\n') : content);
    }
  }
}

await addTree();
for (const required of ['Falco Studio.exe','main.cmd','package.json','package-lock.json','AGENTS.md','README.md','INSTALL.md','docs/README.md','docs/REPOSITORY_STRUCTURE.md','lib/cloudflare/cloudflare-auth.mjs',
  'lib/cloudflare/cloudflare-api.mjs','lib/cloudflare/wrangler-process.mjs','lib/cloudflare/project-connection.mjs','ui/connections.js','ui/log-access.js','lib/cloudflare/log-tokens.mjs','docs/guides/CLOUDFLARE_CONNECTIONS.md']) {
  if (!selected.has(required)) throw new Error('Release is missing ' + required + '. Build the Studio launcher and verify the pinned lockfile before packaging.');
}
// Windows hides case-only differences, so a checkout with Falco_Configuration/ would otherwise be skipped silently.
if (!selected.has('falco_configuration/ACTIONS.json')) {
  throw new Error('Release is missing falco_configuration/. The folder name must be lowercase on disk and in git.');
}
const folder = path.resolve(process.argv[2] ?? path.join(root, 'dist'));
await fs.mkdir(folder, { recursive: true });
const output = path.join(folder, 'GTL_AI_Falco_Factory_v' + VERSION + '.zip');
await fs.writeFile(output, zipFiles(selected, { maxFiles: 2000 }));
console.log(output);
