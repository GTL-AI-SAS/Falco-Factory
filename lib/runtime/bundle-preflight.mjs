import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runWrangler } from '../cloudflare/cloudflare-auth.mjs';
import { createCommandDiagnostics } from '../shared/diagnostics.mjs';

export const MAX_WORKER_BUNDLE_BYTES = 64 * 1024 * 1024;
export function parseBundleBytes(output) {
  const clean = String(output).replace(/\x1b\[[0-9;]*m/g, '');
  const matches = [...clean.matchAll(/Total Upload:\s*([0-9]+(?:\.[0-9]+)?)\s*(B|KiB|MiB|GiB|KB|MB|GB)\b/gi)];
  if (matches.length !== 1) throw Error('Wrangler did not report one uncompressed Total Upload size. Deployment refused.');
  const [, number, unit] = matches[0];
  const scale = {b:1,kib:1024,mib:1048576,gib:1073741824,kb:1000,mb:1000000,gb:1000000000}[unit.toLowerCase()];
  // Wrangler rounds for display. Round the upper bound up instead of claiming exact bytes.
  const decimals = (number.split('.')[1] || '').length;
  return Math.ceil((Number(number) + 0.5 * 10 ** -decimals) * scale);
}
export async function verifyBundle(project, {wrangler = runWrangler, signal, logger = () => {}} = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'falco-bundle-check-'));
  const args = ['deploy','--dry-run','--outdir',dir,'--config','wrangler.json'];
  const command = `wrangler deploy --dry-run --outdir "${dir}" --config wrangler.json`;
  const started = Date.now();
  let result = null;
  try {
    try {
      result = await wrangler(args, {
        cwd:project.output, accountId:project.accountId, authProfile:project.authProfile, signal
      });
    } catch (cause) {
      const error = new Error('Wrangler dry-run bundle validation could not complete. No deployment was performed.', { cause });
      error.code = 'wrangler_dry_run_unavailable';
      error.diagnostics = createCommandDiagnostics({ tool:'Wrangler', stage:'bundle-preflight', command, cwd:project.output,
        error:cause?.stack || cause?.message || String(cause), durationMs:Date.now()-started });
      throw error;
    }
    const diagnostics = () => createCommandDiagnostics({ tool:'Wrangler', stage:'bundle-preflight', command, cwd:project.output,
      result, durationMs:Date.now()-started });
    if (result.code !== 0) {
      const error = new Error(`Wrangler dry-run bundle validation failed (exit ${result.code}). No deployment was performed.`);
      error.code = 'wrangler_dry_run_failed';
      error.diagnostics = diagnostics();
      throw error;
    }
    let size;
    try { size = parseBundleBytes(result.stdout + '\n' + result.stderr); }
    catch (cause) {
      const error = new Error(cause.message + ' No deployment was performed.', { cause });
      error.code = 'wrangler_bundle_size_unavailable';
      error.diagnostics = diagnostics();
      throw error;
    }
    if (size > MAX_WORKER_BUNDLE_BYTES) {
      const error = new Error('Worker bundle exceeds the 64 MiB uncompressed Cloudflare limit (including measurement rounding). No deployment was performed.');
      error.code = 'wrangler_bundle_too_large';
      error.diagnostics = diagnostics();
      throw error;
    }
    logger(`Bundle preflight: ≤ ${(size/1024).toFixed(2)} KiB uncompressed / 64 MiB. No upload performed.`);
    return size;
  } finally { await fs.rm(dir,{recursive:true,force:true}); }
}
