# Release I — Falco Factory 1.12.5

**Worker runtime:** 1.13.0 · **Action protocol:** v3 · **Baseline:** v1.12.4 / Release H

## What changed

### Copilot orchestration

- A successful Studio action result is retained when the next model request times out, returns a 5xx, or fails proposal validation.
- The client no longer abandons a completed action on a continuation/network failure.
- A continuation-only retry reuses the same workflow ID, action request ID and immutable action result. It does not call the Studio handler again.
- The workflow controller can resume from a stored successful result and continue the remaining bounded steps.
- Model-generated action schema errors receive one bounded correction attempt against the same canonical action catalog. The Studio proxy independently validates every proposal and reports exact safe schema mismatch codes before any handler can run.
- Explicit single-operation scope is reinforced: no redundant connection-verification or navigation preflight when the requested host handler can validate its own exact account/target.

### Provider reliability and diagnostics

- Ordered failover supports a primary provider plus up to three fallback provider/model tiers.
- Each tier uses its own secret binding: `FALCO_FALLBACK_1_API_KEY`, `FALCO_FALLBACK_2_API_KEY`, `FALCO_FALLBACK_3_API_KEY`.
- `FALCO_FALLBACK_CHAIN_JSON` stores only provider/model/binding metadata; it never contains credentials.
- Timeout, network/upstream 5xx and action-schema failures can move to an eligible fallback. Provider 429 is opt-in per tier using `onRateLimit`; Worker rate limiting is not treated as a provider failure.
- The same workflow/action result context is passed to each model attempt. The host action is never retried by the provider layer.
- Total provider time, per-attempt time, attempt count and the workflow length are bounded.
- Provider attempt diagnostics include request/attempt IDs, workflow/action IDs, provider/model, tier, duration, upstream status, retryability, validation codes and safe token usage. Secret values, keys and local Studio tokens are excluded.
- Studio's local proxy returns only allowlisted, sanitized diagnostics.

### Cloudflare and project state

- Worker inspection reports transport HTTP status separately from the health body's status/error, runtime version, active deployment and safe binding metadata.
- A healthy HTTP transport response is no longer presented as proof of healthy application runtime.
- Known load/recovery rejections preserve their error code and HTTP status; transport/5xx uncertainty remains distinct.
- Connection verification records the exact last-verified account and Workers-read result, so Copilot can avoid unnecessary verification calls and distinguish local from remote inventory.
- Ordered fallback configuration is retained by local project reads, remote recovery, refresh, ordinary settings updates and backup export. Disabling the chain retains its JSON and secrets while setting `FALCO_FALLBACK_ENABLED=false`; re-enabling the same chain can reuse its existing secret bindings.
- The legacy single `FALLBACK_API_KEY` configuration remains supported.

### Studio UX

- Copilot action proposals/results are available in expandable step traces with sensitive parameter redaction.
- Continuation failures show provider diagnostics and a **Retry continuation only** control.
- Copilot widget styling now follows Studio's dark/mint design, with a smaller responsive panel.
- Manage navigation hit targets and Workers-list keyboard/nested scrolling affordances are improved.
- Examples help text identifies the active project library and explains replacement, retrieval enablement, maximum examples and context budget.

## Ordered fallback configuration

A project may configure one to three fallback entries in `FALCO_FALLBACK_CHAIN_JSON`:

```json
[
  { "provider": "openai", "model": "gpt-4.1-mini", "secretBinding": "FALCO_FALLBACK_1_API_KEY" },
  { "provider": "anthropic", "model": "claude-3-5-haiku", "secretBinding": "FALCO_FALLBACK_2_API_KEY", "onRateLimit": true }
]
```

Set the corresponding secrets with the generated `secret:fallback:1`, `secret:fallback:2`, and `secret:fallback:3` npm scripts (or `wrangler secret put` directly). Set `FALCO_FALLBACK_SECRET_CONFIGURED=true` only when all configured bindings exist. `/health` reports whether each credential is configured but never reveals secret values. An explicitly false `FALCO_FALLBACK_ENABLED` disables the chain without deleting its configuration or secret bindings.

At Release I, the Manage UI still exposed the legacy single-fallback controls; ordered chain edits/rotations required Wrangler configuration and per-tier secret commands. **Release J closes that gap** by wiring the Studio chain editor, per-tier credential prechecks, secret injection and unchanged-binding preservation end-to-end.

## Safety boundaries

- No Cloudflare deployment, remote Worker load, update, deletion, secret write, KV write or production action was performed while producing this source release.
- No local connection credentials, `.generated`, `.wrangler`, `.env`, `.dev.vars`, operation history or other private state belongs in the shareable source archive.
- A source/test pass does not constitute native Windows, live provider, live Cloudflare or 24-point manual acceptance.
- Runtime upgrade planning recognizes the exact v1.12.4 baseline fingerprints and continues to refuse unknown/customized Worker source.

## Validation

See [VALIDATION_I.md](VALIDATION_I.md) for the retrospective record limitation and [VALIDATION_J.md](VALIDATION_J.md) for the fresh Release J validation. Live Cloudflare deployment and native Windows execution require separate authorization and a Windows environment.
