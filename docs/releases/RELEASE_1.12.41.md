# Release AS — Factory 1.12.41

**Worker runtime:** 1.15.0  
**Focus:** deterministic prompt-context optimization, selective action schemas and request-level usage diagnostics.

## Summary

This release addresses the oversized Copilot prompt assembly. Previously, each request carried the full Instructions, Knowledge, action schemas and broad example material. The new runtime retrieves only relevant Markdown sections and exposes full action schemas selectively while retaining mandatory policy and conservative fallback behavior.

The implementation is intentionally simple and local: deterministic Markdown parsing, lexical/BM25-style retrieval, a small English/Spanish synonym map and existing action validation. No embeddings, external retrieval service, vector database or new provider dependency were introduced.

## Results

The repository benchmark compared 60 fixed prompts per corpus using the Factory's `estimateTokens` heuristic.

| Corpus | Baseline median | Optimized median | Median reduction | Optimized p95 |
|---|---:|---:|---:|---:|
| Canonical Copilot | 15,880 | 6,998 | **56.6%** | 7,651 |
| Falco Configuration | 17,822 | 7,367 | **58.7%** | 7,763 |

The benchmark also recorded 53 selected-schema cases and 7 no-schema cases per corpus; it did not expose all 15 full action schemas in any benchmark case. Broad or low-confidence retrieval retained full-source fallback in 2 canonical Copilot cases and 3 Falco Configuration cases.

**Measurement qualification:** these are heuristic token estimates, not actual provider-tokenizer measurements. The benchmark makes no live provider calls and does not, by itself, prove response-quality equivalence.

## Implementation

### Context planning

- Added `src/context-retrieval.mjs` for stable Markdown section parsing and deterministic lexical retrieval.
- Added `src/context-builder.mjs` for mandatory policy, retrieved context, fixed-context accounting and safe fallback.
- Preserved heading hierarchy, FAQ pairs, lists, tables and fenced code.
- Added broad-query, low-confidence and policy-only handling.
- Added an 8,000-token default planning budget. Mandatory policy and fixed request content are never truncated to force compliance with the budget.

### Action schemas

- The complete action directory remains visible to the model.
- Full schemas are included only for actions selected from the request intent.
- Current workspace context and explicit negative scope are considered during selection.
- Informational/no-action requests receive no schemas.
- Successful workflows exclude every previously successful action in the reported history. Error, cancellation and unknown outcomes do not continue.
- Generic non-Studio action manifests retain a compatibility path.

### Usage and diagnostics

- Added logical-request and provider-request accounting, including initial and schema-repair calls.
- Added numeric prompt-section estimates, selected section/action IDs, fallback reasons and budget diagnostics.
- Detailed telemetry remains subject to the existing capture profile and excludes raw prompt/Knowledge/Instructions content and credentials.

### Runtime compatibility

- Bumped Worker runtime to 1.15.0.
- Added an exact-fingerprint Factory 1.12.40 migration profile. It updates five reviewed runtime modules and adds the two context modules only when the predecessor hashes match.
- Migration remains backup-protected and verifies the new runtime manifest.
- Preserved the historical Factory 1.12.31 / Worker 1.14.0 recovery fingerprint using a separate compatibility source set.

## Files and areas

- `templates/worker/src/context-retrieval.mjs`
- `templates/worker/src/context-builder.mjs`
- `templates/worker/src/index.mjs`
- `templates/worker/src/client-actions.mjs`
- `templates/worker/src/providers/orchestrator.mjs`
- `templates/worker/src/telemetry.mjs`
- `lib/runtime/runtime-manifest.mjs`
- `lib/runtime/runtime-upgrades.mjs`
- `lib/projects/project-refresh.mjs`
- `scripts/repair-local-runtime.mjs`
- Context optimization, runtime migration, project refresh and telemetry tests
- Architecture and benchmark reports

The canonical Copilot Instructions, Knowledge, Actions and Examples source content was not rewritten as part of this release.

## Validation

- `npm test` — 700 total tests: 699 passed, 1 skipped, 0 failed.
- `node scripts/benchmark-context.mjs --source=copilot` — 60 cases; 56.6% median estimated-token reduction.
- `node scripts/benchmark-context.mjs --source=falco_configuration` — 60 cases; 58.7% median estimated-token reduction.
- The 4-arm repeated mocked-Gemini qualification regression preserved all 18 strict scenarios and 360 planned requests. `npm run check` also passed the core QA, action-contract, Copilot package validation, deterministic workflow simulation and both 95-example libraries.
- Runtime migration tests verify exact fingerprints, backups, added modules and post-upgrade manifest verification.
- No live provider calls or Cloudflare deployment were performed for the benchmark.

## Migration and rollback

Newly generated projects use Worker runtime 1.15.0. Existing 1.14.0 projects are eligible for the reviewed migration only when all source fingerprints match the exact Factory 1.12.40 predecessor profile. Customized or unknown source is left untouched.

Before migration, the tool creates a backup. If the upgraded runtime fails local verification, restore the backup rather than manually copying a partial set of runtime modules. The local repair path does not deploy to Cloudflare.

## Known limits

- Token counts are estimates; actual provider tokenization varies by model and provider.
- Lexical retrieval can miss unusual wording. The conservative full-source fallback favors correctness over token savings.
- A budget overrun is reported rather than solved by truncating mandatory policy or fixed request content.
- Provider-specific live quality and actual input-token savings should be checked during the normal qualification/production canary process.

See [Context optimization architecture](../architecture/CONTEXT_OPTIMIZATION.md), [Copilot benchmark](TOKEN_OPTIMIZATION_BENCHMARK_COPILOT_1.12.41.md) and [Falco Configuration benchmark](TOKEN_OPTIMIZATION_BENCHMARK_FALCO_CONFIGURATION_1.12.41.md).
