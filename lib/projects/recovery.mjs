import fs from 'node:fs/promises';
import path from 'node:path';

export const RECOVERY_DIRECTORY = '.falco-recovery';
export const RECOVERY_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const RECOVERY_MAX_ENTRIES = 1;
const operationId = name => name.match(/^([a-f0-9-]{36})\./)?.[1] ?? name;

/** Keep one short-lived local safety bundle. Pending transactions are never pruned. */
export async function pruneRecovery(output, { now = Date.now(), maxAgeMs = RECOVERY_MAX_AGE_MS, maxEntries = RECOVERY_MAX_ENTRIES, preserveId = '' } = {}) {
  const directory = path.join(output, RECOVERY_DIRECTORY);
  const stat = await fs.lstat(directory).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error));
  if (!stat) return [];
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Unsafe Falco recovery directory.');
  const entries = await fs.readdir(directory, { withFileTypes: true });
  const groups = new Map();
  for (const entry of entries) {
    if (!entry.isDirectory() && !entry.isFile()) continue;
    const target = path.join(directory, entry.name);
    const info = await fs.lstat(target);
    if (info.isSymbolicLink()) continue;
    let pending = false;
    if (entry.isDirectory()) {
      const manifest = await fs.readFile(path.join(target, 'transaction.json'), 'utf8').then(JSON.parse, () => null);
      pending = manifest?.status === 'pending';
    }
    const id = operationId(entry.name);
    const group = groups.get(id) ?? { id, mtimeMs: 0, pending: false, targets: [] };
    group.mtimeMs = Math.max(group.mtimeMs, info.mtimeMs);
    group.pending ||= pending;
    group.targets.push(target);
    groups.set(id, group);
  }
  const records = [...groups.values()];
  const keep = new Set(records.filter(item => item.pending || (preserveId && item.id === preserveId)).map(item => item.id));
  const newest = records.filter(item => !keep.has(item.id) && now - item.mtimeMs <= maxAgeMs).sort((a, b) => b.mtimeMs - a.mtimeMs);
  for (const item of newest.slice(0, maxEntries)) keep.add(item.id);
  for (const item of records) {
    if (keep.has(item.id)) continue;
    await Promise.all(item.targets.map(target => fs.rm(target, { recursive: true, force: true })));
  }
  return records.filter(item => keep.has(item.id)).flatMap(item => item.targets);
}

export async function recoveryPath(output, id, suffix = '') {
  await pruneRecovery(output, { preserveId: id });
  const directory = path.join(output, RECOVERY_DIRECTORY);
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  return path.join(directory, id + suffix);
}
