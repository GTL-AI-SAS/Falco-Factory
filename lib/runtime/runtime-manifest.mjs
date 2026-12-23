import { createHash } from 'node:crypto';

export const RUNTIME_VERSION = '1.16.0';
export const LEGACY_RUNTIME_VERSION = '1.14.0';
export const legacyRuntimeFiles = [
  'src/telemetry.mjs', 'src/examples.mjs', 'src/index.mjs', 'src/entry.mjs', 'src/budget-object.mjs', 'src/operations.mjs', 'src/knowledge-store.mjs', 'src/client-actions.mjs', 'src/action-contract.mjs',
  'src/providers/index.mjs', 'src/providers/orchestrator.mjs', 'src/providers/mock.mjs', 'src/providers/openai.mjs',
  'src/providers/gemini.mjs', 'src/providers/anthropic.mjs', 'src/providers/shared.mjs'
];
export const runtimeFiles = [
  'src/telemetry.mjs', 'src/examples.mjs', 'src/index.mjs', 'src/entry.mjs', 'src/budget-object.mjs', 'src/operations.mjs', 'src/knowledge-store.mjs', 'src/client-actions.mjs', 'src/context-builder.mjs', 'src/context-retrieval.mjs', 'src/action-contract.mjs',
  'src/providers/index.mjs', 'src/providers/orchestrator.mjs', 'src/providers/mock.mjs', 'src/providers/openai.mjs',
  'src/providers/gemini.mjs', 'src/providers/anthropic.mjs', 'src/providers/shared.mjs'
];

export const sha256 = data => createHash('sha256').update(data).digest('hex');

export function runtimeManifest(files, version = RUNTIME_VERSION) {
  return { schema: 1, version, files: Object.fromEntries([...files].map(([name, data]) => [name, sha256(data)])) };
}

export function runtimeManifestFingerprint(manifest) {
  return sha256(JSON.stringify(manifest));
}
