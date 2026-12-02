# Falco Factory v1.11.2 — Discovery-first Integration Kits

## Highlights

- Adds a dedicated, read-only Use-Case Discovery Agent prompt to every exported Integration Kit.
- Makes product/use-case discovery a mandatory stage before implementation, separate from integration and QA generation.
- Requires discovery from product/user goals and evidence across Instructions, Knowledge, action manifests, handlers, host APIs, existing UI workflows and requirements; the Actions manifest alone is explicitly insufficient.
- Defines three candidate classifications: `supported`, `proposed` and `unsupported`, plus independent human review states.
- Requires evidence, confidence, conceptual multi-step workflows, branches, safety considerations, open questions and capability-gap records.
- Adds a human scope-review gate. Discovery agents cannot self-approve; implementation is limited to approved scope.
- Adds per-Falco discovery catalog, capability-gap and notes templates to every exported QA package.
- Adds versioned discovery and capability-gap JSON schemas and QA CLI validation for candidate identity, evidence, action references, gap references and human approval state.
- Preserves discovery files during Copilot QA regeneration by seeding templates only when they do not already exist.
- Backfills `falco-studio-copilot` with 18 candidate goals mapped to its existing QA cases. The backfill is marked `legacy_backfill`, `ready_for_review` and pending human review; all discovery candidates remain draft.

## Validation performed

| Suite | Result |
|---|---:|
| Full Factory `node --test ./tests/*.test.mjs` | 349 passed, 0 failed, 1 skipped |
| Frontend Kit + QA targeted tests | 28 passed, 0 failed |
| Copilot QA package validation | PASS; 14 actions, 18 canonical use cases, 18 discovery candidates, 0 capability gaps |
| Discovery status | `ready_for_review`; pending human approval |

No live model calls were made. No Cloudflare Workers were deployed or modified.
