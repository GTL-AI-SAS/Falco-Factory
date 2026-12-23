# Context optimization architecture — Worker runtime 1.15.0

## Purpose

Falco's previous prompt assembly sent the full Instructions document, full Knowledge document, every action schema and broad example material with each request. Runtime 1.15.0 replaces that default with deterministic, conservative context planning.

The design goal is to reduce repeated input tokens without making retrieval a hard dependency for correctness. It is deliberately lexical and bounded: no vector database, embedding service, remote retrieval service, cache invalidation subsystem or new provider dependency.

## Prompt composition

The system prompt is assembled from six layers:

1. **Always-on policy.** A compact runtime-owned safety and behavior contract. It is not retrieved or truncated.
2. **Mandatory Instructions sections.** Sections that define global operating constraints remain present on every request.
3. **Mandatory Knowledge sections.** Business-critical boundaries remain present on every request.
4. **Retrieved Instructions and Knowledge.** Relevant Markdown sections are added using deterministic retrieval.
5. **Action directory and selected schemas.** The directory retains the complete action IDs and short descriptions. Full parameter schemas are included only for actions selected for the current intent.
6. **Examples, history and current message.** Existing example retrieval and conversation context remain available; the runtime reports their estimated contribution separately.

## Markdown retrieval

`src/context-retrieval.mjs` parses Markdown without splitting headings inside fenced code blocks. It preserves heading hierarchy, lists, tables, code fences and FAQ question/answer pairs. Stable section IDs are derived from source order and heading paths.

Retrieval uses normalized English/Spanish terms, a small synonym map and BM25-style lexical scoring. It is intentionally conservative:

- Short, high-confidence requests retrieve a small number of relevant sections.
- Broad questions receive the full source rather than an arbitrary narrow answer.
- Low-confidence or unstructured sources fall back to their full content.
- Policy/status questions can use the mandatory policy layer without loading unrelated operational playbooks.
- Mandatory policy and fixed request content are never silently truncated to meet the budget.

The default context budget is 8,000 estimated tokens. `FALCO_CONTEXT_BUDGET_TOKENS` may raise it; values below the safety minimum are clamped. The budget is a planning target, not permission to discard mandatory context. If fixed content plus mandatory policy already exceeds it, the runtime preserves the content and sets `budgetExceeded`.

## Action schema selection

The model always sees the full action directory. Since Worker runtime 1.16.1, a new `studio.*` request also receives every action schema, because an action outside the visible set is rejected even when the model chose it correctly.

No schemas are supplied for explicit no-action or explanation requests, cancellations, small talk or remote-Worker deletion. Studio's appended screen context is removed before these checks. The full catalog has its own token allowance on top of the context budget.

After a successful step, actions already completed are excluded. The keyword plan narrows the remainder, or ends the workflow, only when it explains every completed step. Error, cancellation and unknown outcomes never authorize continuation. Client manifests that are not `studio.*` receive every configured action on a new request and every action not yet completed on a continuation.

The provider still validates every proposed action against the canonical action manifest and the schemas visible for that request. A selected schema is not authorization: existing confirmation, parameter validation, account binding and client-side workflow limits remain in force.

## Provider usage and telemetry

Provider usage is tracked at two levels:

- **Logical chat request:** sum of provider input/output usage across its attempts.
- **Provider request:** each initial generation, schema-repair call or fallback-provider request, with request kind and token usage/estimate.

Prompt diagnostics report numeric estimates for mandatory policy, retrieved Instructions, retrieved Knowledge, action schemas, examples, history and the estimated system prompt. They include selected section/action IDs, fallback reasons, budget status and retrieval strategy.

The telemetry path follows the existing user-selected capture profile. It records numeric diagnostics and safe identifiers only; it does not persist raw prompts, Knowledge text, Instructions text, credentials or provider payloads.

## Runtime migration

Factory 1.12.41 generates Worker runtime 1.15.0. Existing Factory 1.12.40 / Worker 1.14.0 projects can use the exact-fingerprint migration profile:

- Five reviewed runtime modules are updated only when their source hashes match the known predecessor.
- `src/context-builder.mjs` and `src/context-retrieval.mjs` are added.
- A recovery backup is created before any write.
- The runtime manifest is refreshed and verified after migration.
- Customized, mixed or unknown source fingerprints are not silently overwritten.

The historical Factory 1.12.31 / Worker 1.14.0 recovery fingerprint remains recognized through a separate compatibility source set.

## Validation and limits

The local benchmark uses the repository's `estimateTokens` heuristic. It is not a provider tokenizer measurement and does not establish answer-quality equivalence by itself. The benchmark makes no live provider calls.

Latest benchmark reports:

- [Canonical Copilot corpus](../releases/TOKEN_OPTIMIZATION_BENCHMARK_COPILOT_1.12.41.md)
- [Falco Configuration corpus](../releases/TOKEN_OPTIMIZATION_BENCHMARK_FALCO_CONFIGURATION_1.12.41.md)

A retrieval miss intentionally costs tokens rather than silently omitting potentially important context. The next validation layer is the existing Technical/Live AI qualification suite against generated Worker builds and provider-specific token accounting.
