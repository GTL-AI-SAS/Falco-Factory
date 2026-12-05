# Falco Factory — Release B (v1.11.7)

**Baseline:** exact Release A archive, Factory 1.11.6 / Worker 1.11.1. New Worker runtime: 1.11.2, action protocol 3. No production deploy, secret rotation, account change or live model call was performed.

## Implementation

Examples are a fourth independent Falco component. Their versioned library and retrieval policy are stored in generated `src/examples-data.mjs`, separate from `src/business-context.mjs` and action contracts. Factory verifies the canonical JSON SHA-256 against the public `FALCO_EXAMPLES_SHA` binding. The runtime verifies the checksum and validates against the current action manifest. Old projects without examples remain usable; the default is an empty disabled library. Regeneration without an explicit Examples edit preserves the existing library. Explicit replacement or clear is available.

The collapsed Examples editor in Create and Manage supports import, JSON editing, export, individual removal, clear, retrieval toggle, maximum retrieved count, inference budget, validation status, library count, use-case coverage and storage. Editing actions revalidates examples. Snapshot, restore, export, local source import, runtime upgrade, and deployed settings refresh preserve the library. Remote refresh recovers only recognizable static literals and checks the deployed hash, never executes downloaded code. Missing/ambiguous/tampered remote content fails closed. At this release, a remote-only Worker without editable local source still required linking its original source. Factory 1.12.2 later adds supported Factory-managed project rehydration; arbitrary custom source reconstruction remains unsupported. Refresh of a legacy deployment without checksum refuses to erase local nonempty examples. Custom unknown runtime source is not overwritten automatically.

### Schema v1.0

The root object has `schemaVersion: "1.0"`, `libraryVersion` (semantic version), `enabled` (boolean), `maxRetrieved` (1–10, default 3), `contextBudgetTokens` (128–8000, default 2000), and `examples` (array, maximum 2000 entries subject to byte budget). Import without explicit `enabled` defaults to true; no library defaults to false. Each entry has a unique `id`, optional `useCaseId`, `tags`, `stage`, optional flat scalar `context`, required `user`, `steps`, `finalReply`, `lesson`, and optional `outcome` (default `reply`). Stages: `initial-request`, `action-result`, `clarification`, `confirmation`, `cancellation`, `failure`. Outcomes: `reply`, `clarification`, `confirmation`, `cancelled`, `error`. Empty steps are allowed. A step has `action: {id, params}`, `result: {status, data?, message?, code?}` and, when required by the action contract, `confirmation: "approved"` or `"cancelled"`. Confirmation is illustrative only and cannot authorize runtime operations. Result data must conform to public result fields; cancellation stops the workflow; repeated successful actions are rejected. The schema validates structural constraints, not the truth of synthetic content. Generic examples may omit use-case identifiers; Release C will require them for the curated Copilot library.

See `examples/examples-demo/examples.json` for a synthetic, chat-only library that can be imported with any action manifest. It is not automatically installed in any Falco and is not part of the future 90-example Copilot library.

### Storage and context budgets

- Embedded mode: serialized and escaped Examples source shares the remaining existing 256,000-byte content budget with knowledge, instructions and actions. KV mode: Examples has a separate bundled 256,000-byte limit; existing KV knowledge/action limits remain unchanged. Actual Cloudflare bundle limits are separate. Raw JSON import limit is 1 MB; normalized library and generated source have bounded size. UTF-8 bytes and JS string-literal escaping are accounted for. The static context meter excludes dynamic examples.
- Retrieval is deterministic, local, and requires no embeddings, extra inference request, or vector database. It scores original user request, tags, bilingual keyword aliases, last action identity and status, and workflow stage. Stable ID tie-break, relevance threshold, maximum count and conservative estimated token budget apply. No relevant matches means no example block. Post-action success prioritizes completion/continuation; failures and cancellation prioritize corresponding demonstrations. The initial implementation is lexical rather than semantic; it does not yet match arbitrary synonyms, all languages, or every application-state field.
- The shared Worker context builder puts selected examples in a clearly labelled synthetic system-context block, not in real message history or action results. All adapters consume that context. Existing action validation, confirmation and duplicate guards remain authoritative. Do not put credentials, private facts or personal data into examples; selected examples are sent to the configured provider and the full library is bundled in the Worker. Treat library authors as trusted administrators.
- If existing Worker telemetry is enabled (`FALCO_TELEMETRY=true`), `falco_chat` logs include example enabled status, version, selected IDs/scores, estimated tokens, budget, truncation and retrieval duration. No example body or prompt is added to telemetry. Estimates are conservative heuristics, not exact provider token counts. Test Lab synthetic previews deliberately strip production examples; controlled count/budget overrides and comparative intelligence reporting are reserved for Release E.

## Install on Windows

Close Studio. Back up the entire installation and `.generated/`, `.falco-connections.json`, `.falco-operations/` and `.falco-test-lab/`. Extract the patch separately. In PowerShell from the Factory root:

```powershell
node "C:\path\to\patch\apply-release-b.mjs" .
npm.cmd run falco:qa:core:v2
```

The patch checks every source hash before making changes and backs up changed files. It accepts exact Release A source or an already-applied Release B. If a local source conflict is reported, preserve your changes and inspect the conflict rather than forcing an overwrite. The complete archive is source only, not a local project-data backup. Use the existing launcher after patching.

## Local smoke test (no deployment)

1. Open Create, expand Examples, import `examples/examples-demo/examples.json`. Expect 3 entries, enabled retrieval, default maximum 3 and budget 2000. Edit JSON, toggle retrieval, export, remove an example, or re-import to restore the sample. Malformed JSON or an action incompatible with the manifest must show an error.
2. Generate a local test Falco without deployment. Alternatively run `npm.cmd run falco:new -- --name falco-examples-demo --business "Demo" --provider gemini --examples ./examples/examples-demo/examples.json` (no `--deploy`). The generated source and `wrangler.json` contain the library and checksum, not a new secret.
3. Open Manage, select the local project and inspect Examples. Verify export, count, byte meter, and policy persistence. A managed Update can deploy remotely, so use an explicitly selected disposable Worker if testing that operation. Do not click Update on production merely to test the UI.
4. Run `node --test tests/release-b.test.mjs` for mocked action/response, storage, lifecycle and provider context checks without provider quota.

## Existing Copilot upgrade (only when you authorize deployment)

Keep the exact existing `falco-studio-copilot` name. Verify its local project/account/profile, back up its source/config, and inspect Manage runtime upgrade. Use the supported runtime upgrade and deploy operation only after verifying the target. Custom runtime files may require a manual merge. Do not import the sample into the real Copilot unless intentionally testing that library. Verify `/health` reports runtime `1.11.2`, action protocol 3. No new provider secret is required for Examples. This is not a request to recreate the Worker. Run the existing explicitly gated live QA only when ready to consume real provider quota. Keep examples disabled for a clean Release A/B no-examples baseline before installing the Release C library. No improvement in real model intelligence is claimed yet.

## Validation and limitations

- `npm run falco:qa:core:v2`: 388 Factory tests passed, 1 platform-specific skip, 18 contract tests passed, 6 handler tests passed, 18 simulated workflow tests passed. Total **430 passed, 0 failed, 1 skipped**. Includes 12 new Release B tests. Existing manifest checks and QA validation passed. Runtime tests used mocked provider responses, including all three adapters. Managed KV examples-only update tested with mocked deploy (existing Worker/secret preserved, knowledge not published). Local lifecycle and static remote recovery/checksum handling tested. No real Wrangler/Cloudflare deploy, live provider, or production benchmark was executed. Full browser E2E is not part of this verification.
- The 90 curated independent Copilot examples are Release C; provider fallback is Release D; controlled experiment settings, aggregate benchmarks and full browser/live QA are Release E. This release intentionally does not alter the held-out benchmark fixtures or use examples to relax assertions.

## Modified files

- `INSTALL.md`
- `README.md`
- `RELEASE_B.md`
- `bin/falco.mjs`
- `examples/examples-demo/examples.json`
- `lib/action-updates.mjs`
- `lib/args.mjs`
- `lib/deploy.mjs`
- `lib/examples.mjs`
- `lib/generate.mjs`
- `lib/kv-migration.mjs`
- `lib/management.mjs`
- `lib/project-refresh.mjs`
- `lib/projects.mjs`
- `lib/runtime-manifest.mjs`
- `lib/runtime-upgrades.mjs`
- `lib/test-lab-templates.mjs`
- `lib/ui-server.mjs`
- `package-lock.json`
- `package.json`
- `templates/worker/src/examples-data.mjs`
- `templates/worker/src/examples.mjs`
- `templates/worker/src/index.mjs`
- `tests/cli.test.mjs`
- `tests/release-b.test.mjs`
- `tests/worker.test.mjs`
- `ui/app.js`
- `ui/index.html`
