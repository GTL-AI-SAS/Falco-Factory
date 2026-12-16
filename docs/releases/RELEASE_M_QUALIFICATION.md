# Factory 1.12.9 / runtime 1.14.0 — M + N–Q foundations

Status: engineering candidate, not qualified for production. Baseline: Factory v1.12.8 Release L. Fox deliberately excluded. No remote resources or credentials used. Previous manual QA history and findings remain valid; no historical findings closed by these changes.

## Install / rollback

Extract the full ZIP to a fresh directory, retain the previous Factory ZIP, and use the existing Windows launcher (`main.cmd` or `Falco Studio.exe`). Use Node >=22.12; install pinned dependencies with `npm ci` in a supported environment if needed. Do not copy secrets into the source archive. Back up `.generated` and connection records privately before migration. Use the existing supported local project migration/upgrade paths; importing a project does not deploy. If rollback is needed, close Studio and restore the prior directory and private local project backup. No remote rollback is implied; Cloudflare version rollback must be explicitly authorized using the previous release's guarded operations. The existing native Windows launcher is preserved, not recompiled or tested in Windows.

## M — Observability

New Falcos use BASIC by default at 100% platform sampling. Existing configurations remain unchanged unless explicitly edited; legacy boolean settings map to off/detailed for presentation. Create / Manage provide OFF, BASIC, DETAILED, INTERACTION DEBUG, individual capture flags, sampling, platform invocation logs and tracing. `Save telemetry to local candidate only` makes a local edit; the old settings/deploy operation remains a remote mutation and is not the recommended way to prepare a new candidate. Runtime 1.14 is necessary for new telemetry. Do not deploy merely to update a preference. Expired debug consent stops text capture, not deletion of existing logs. Capture only authorized non-sensitive test conversations, with best-effort redaction; no general DLP guarantee. Secret-shaped text and known string secret bindings are removed before emission. Logs should not be used as conversational memory. Schema uses bounded structured `falco_chat` events, request/workflow identifiers, tokens, Examples metadata, provider attempts, action identifiers and client-reported result references; it does not prove host execution. Native invocation logs/tracing are separately controlled. Sampling is delegated to Cloudflare; local emitter does not independently double-sample. Configuration hash identifies selected non-secret settings, not complete artifact identity. No performance benchmark or live platform validation yet. Detailed host lifecycle export, full taxonomy and end-to-end correlation remain pending; existing Copilot local lifecycle log remains intact.

## N — Explorer MVP

Manage → Telemetry Explorer: select the local linked Worker, query 1–168 hours, paginate and export JSON. Queries are account/Worker scoped, use a temporary `dry:true` Cloudflare query, and accept only recognized structured events with matching Cloudflare metadata. Raw upstream payloads are not exported. Explicit opt-in for previously captured conversation content. Pages are bounded and deduplicated by event ID. Every export is marked incomplete because sampling, expiry, missing metadata and quota can hide records. The API's current permission requirement is Observability Write (despite the temporary query); do not broaden permissions automatically. API response/permissions and native trace capture must be verified with a disposable Worker after SEC-001. No actual Cloudflare query was made. No JSONL/Markdown/ZIP bundles, scheduled collector, historical artifact matching, trace waterfall, host event join or retention service yet. Use short intervals and export before expiry. API: `POST /accounts/{account_id}/workers/observability/telemetry/query` (official documentation: https://developers.cloudflare.com/api/resources/workers/subresources/observability/subresources/telemetry/methods/query/).

## O–Q — Qualification MVP

Each local Falco starts with `productionReady=false`. Tests are separate from prompt content. Import a JSON suite in Manage → Production Qualification, or use the CLI. This is a new schema, not a direct import of the historical Excel tracker. See `examples/qualification/actionless.example.json` for a deliberately minimal example, not a real qualification suite. Define all real capabilities and workflows, use synthetic fixture results and non-sensitive prompts. Each registered action must appear in both live and manual cases; declared workflows require matching live sequence and manual coverage. Confirmation-required actions need a live cancellation and manual positive/negative safety cases. A suite must be reviewed by the operator for adequacy; coverage cannot discover omitted real-world workflows or prove correctness of operator-defined assertions.

Commands (run from Factory directory; replace placeholders):

```text
npm run falco:qualify -- import <folder> <suite.json>
npm run falco:qualify -- technical <folder>
npm run falco:qualify -- live <folder> <exact-worker-name> <max-chat-requests>
npm run falco:qualify -- status <folder>
npm run falco:qualify -- manual <folder> <manual-result.json>
npm run falco:qualify -- approve <folder> <exact-worker-name> <operator-label>
npm run falco:qualify -- revoke <folder> <exact-worker-name> <operator-label>
```

Live runs use the configured real provider with the exact local library and known runtime, but simulated action results only. The operator must explicitly authorize the exact Worker name and finite chat-request cap. Supply the selected provider key only in the local process environment (`GEMINI_API_KEY`, `OPENAI_API_KEY`, or `ANTHROPIC_API_KEY`); do not paste it in chat or suite JSON. The chat-request cap does not count additional provider-internal repair calls, and no precise token budget enforcement yet. No production endpoint, Cloudflare action or real handler is invoked by live evaluation. Technical runs execute trusted local runtime/provider tests and, for the canonical Studio Copilot contract, the existing contract/handler/simulation/browser suites, followed by Wrangler dry-run. Skips block that gate. Actionful non-Copilot integrations require a dedicated trusted adapter. Fallback, KV, budget-enabled or nonstandard runtime candidates are BLOCKED; exact failover/version/adapter support is pending. Generic live cases currently support bounded protocol-3 action sequences, exact parameters, fixture result, confirmation decision and literal case-insensitive reply assertions. The existing canonical Copilot QA suite remains available; importing/adapting all its scenarios and historical manual cases is pending.

Manual evidence is recorded only after both automated gates pass, using an exact test ID, outcome, observed result, sanitized evidence, operator label and optional preview version ID. Example:

```json
{"caseId":"M-GREETING","status":"PASS","observed":"Hello displayed; idle restored","evidence":"Sanitized local evidence ID","operator":"local-owner","testedVersionId":"00000000-0000-4000-8000-000000000001"}
```

This JSON is illustrative only; never submit it as actual evidence. All mandatory manual tests must pass. Approval is separate and requires exact Worker name and operator label. Sidecar `.falco-qualification.json` preserves prior runs and approvals; keep it private, back it up separately. Artifact hash includes generated source/configuration and selected Factory runner/integration source; suite hash binds tests. Any candidate edits invalidate current approval; previous records remain in history. State is enforced server-side for supported APIs; only trusted local CLI records automated outcomes. Local operator labels are attestations, not a multi-user authenticated identity; a person with full filesystem access can alter evidence, so this is not tamper-proof certification. Tests and evidence may include sensitive information; never use secrets in them.

Explicit staged preview promotion (`publishVersion(..., operation:'promote')`) now requires current qualification, exact recorded artifact hash and manual evidence linked to the staged preview version. Old stage records without artifact hash are not promotable via this path; stage again only when authorized. Rollback retains existing restrictions. This is **not complete production routing/enforcement**: legacy Deploy/Update/settings/secret/KV/other direct mutation paths are unchanged and can affect a live endpoint; Factory cannot prevent direct changes via Cloudflare. Do not use those paths as a production promotion bypass. Separate candidate/production lifecycle and remote artifact verification remain outstanding. No candidate has been certified or promoted in this delivery.

## Verification

`npm run check` and the focused new regression suite are run locally; exact counts in delivery report. Tests exercise state-machine transitions using injected fake runner results, not real provider or manual passes. Browser suite availability and real Cloudflare/provider verification remain separate gates. Prior release L FMT-015/016 only partially addressed; FMT-021/022/030 still pending; remaining historical findings retain prior status. SEC-001 rotation belongs to owner; QA-DEV-001 remains historical deviation.

## Next

Finish host evidence telemetry and correlation; implement incremental complete evidence bundle/export; make real fallback and generic integration test adapters; connect the existing canonical Copilot test plan and historical acceptance suite; enable automated execution UX; separate candidate staging from all live mutation paths; verify on authorized disposable target; complete browser, live reasoning and manual acceptance; obtain explicit owner approval. Do not certify Copilot before then. No Fox work.
