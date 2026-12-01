import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const htmlPath = path.join(root, 'ui', 'index.html');
const labPath = path.join(root, 'ui', 'test-lab.js');

const [html, lab] = await Promise.all([
  fs.readFile(htmlPath, 'utf8'),
  fs.readFile(labPath, 'utf8'),
]);

if (!lab.includes('dismissLabModelStatus')) {
  throw new Error('This does not look like the affected v1.9.3 build: ui/test-lab.js has no dismissLabModelStatus reference. No files were changed.');
}

const buttonMatches = [...html.matchAll(/<button\b[^>]*data-dismiss-model-status="labModelStatus"[^>]*>/g)];
if (buttonMatches.length !== 1) {
  throw new Error(`Expected exactly one Test Lab model-status dismiss button in ui/index.html; found ${buttonMatches.length}. No files were changed.`);
}

const openingTag = buttonMatches[0][0];
if (/\bid\s*=\s*["']dismissLabModelStatus["']/.test(openingTag)) {
  console.log('Already fixed: the Test Lab model-status dismiss button has the required ID.');
  process.exit(0);
}
if (/\bid\s*=/.test(openingTag)) {
  throw new Error('The Test Lab model-status dismiss button already has a different ID. No files were changed.');
}
if (html.includes('id="dismissLabModelStatus"') || html.includes("id='dismissLabModelStatus'")) {
  throw new Error('The ID dismissLabModelStatus is already used elsewhere. No files were changed.');
}

const backupPath = `${htmlPath}.v193-boot-hotfix.bak`;
try {
  await fs.access(backupPath);
  throw new Error(`Backup already exists at ${backupPath}; refusing to overwrite it. No files were changed.`);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const patchedTag = openingTag.replace('<button', '<button id="dismissLabModelStatus"');
const updatedHtml = html.replace(openingTag, patchedTag);
await fs.copyFile(htmlPath, backupPath);
await fs.writeFile(htmlPath, updatedHtml, 'utf8');

const check = spawnSync(process.execPath, ['--check', labPath], { cwd: root, encoding: 'utf8' });
if (check.status !== 0) {
  await fs.copyFile(backupPath, htmlPath);
  throw new Error(`JavaScript syntax check failed; ui/index.html was restored from backup.\n${check.stderr || check.stdout}`);
}

const verified = await fs.readFile(htmlPath, 'utf8');
if (!verified.includes('<button id="dismissLabModelStatus"') ||
    (verified.match(/id="dismissLabModelStatus"/g) || []).length !== 1) {
  await fs.copyFile(backupPath, htmlPath);
  throw new Error('Post-patch verification failed; ui/index.html was restored from backup.');
}

console.log('Falco v1.9.3 boot hotfix applied successfully.');
console.log('Added id="dismissLabModelStatus" to the existing Test Lab model-status dismiss button.');
console.log(`Backup: ${path.relative(root, backupPath)}`);
console.log('No application logic, project data, provider keys, or Cloudflare resources were changed.');
