# Falco Factory Release A — action lifecycle and reporting

Factory **1.11.6** | Worker runtime **1.11.1** | Action protocol **3** (unchanged)

## Scope and result

Release A implements the first independently testable phase of the Intelligence & Reliability upgrade. Examples, dynamic retrieval, the curated 90-example library, provider fallback and controlled example experiments belong to subsequent releases. This release adds no provider credentials, creates no Workers and changes no Cloudflare accounts. No production calls or deployments were performed.

### 1. Action lifecycle

**Confirmed source defect:** the protocol-3 frontend and live QA path sent the original user request both in history and as the next message after an action result. The model was asked to continue but received what looked like a new request to do the same work. This is a plausible contributor to the historical nine duplicate proposals, not a proven explanation for every live failure.

The shared frontend history builder now preserves the original goal once in bounded history, prior correlated action results as compact JSON, and the most recent assistant action proposal. The next message explicitly identifies continuation; the full latest result is sent separately with its request ID, exact action, parameters and lifecycle status. The common Worker action context adapter interprets both this format and older clients' repeated-goal format. Gemini, OpenAI and Anthropic receive the same logical continuation context through their existing adapter paths; no opaque native tool identifiers are transferred between providers. No extra inference calls or automatic retries were added. Actual provider responses remain subject to the existing action manifest validation.

Completion now tells the model to acknowledge or proceed only to a distinct necessary next action. Error, cancelled and unknown statuses stop automatic continuation. Successful duplicate proposals are still visible to QA: they are not silently filtered to manufacture a pass. Independently, the frontend workflow refuses repeated completed action/parameter signatures, reused request IDs and mismatched action results before invoking a handler. Separate user-authorized workflows may legitimately request the same operation again. This is a session/workflow-local guard, not a distributed or persistent exactly-once transaction system.

Host confirmation is bound to the exact proposal and trusted local target snapshot. If the context changes while confirmation is pending, the action is cancelled. Model-supplied acknowledgment is not user authorization. Studio handlers also reject failed connection verification, mismatched discovery accounts, unintended Manage-project switching and ambiguous deletion targets. Existing server-side account resolution/Worker discovery checks remain authoritative. The canonical remote-load benchmark sequence is unchanged, but production is not forced to list or verify an account redundantly when the trusted host already has the prerequisites. No draft capability was newly approved.

### 2. Reporting

The old TAP-derived report path depended on test output and could lose scenario diagnostics. Some traces were emitted before final reply assertions. The exact cause of every historical omission cannot be established from the old JSON alone.

The v2 use-case suite now writes a per-run JSONL ledger, after each scenario reaches its terminal assertion outcome. The CLI assembles the JSON report from that ledger in canonical use-case order and cross-checks the test-run summary. Failed final replies, reasoning errors, infrastructure failures, circuit-breaker skips and blocked preflights remain distinct. Missing records are represented explicitly, not invented as completed traces. Missing, duplicate, malformed and inconsistent records prevent a successful report. Ledger records include redacted action trace information; they do not represent real host operations in the live test.

Inspect `liveDiagnostics.actionTraces` (18 canonical scenario records), `traceCount`, `recordedTraceCount`, `complete`, `missingIds`, and `reportingErrors`. `traceCount: 18` alone is not proof of a complete run: check `complete`, statuses and `recordedTraceCount` too. A blocked preflight produces 18 blocked placeholders and is not a successful evaluation. The provider canary, 8.5-second pacing, 60-chat-request cap, circuit breaker, original 18 use cases and strict assertions remain in place.

## Local verification (Node 22.16.0, Linux)

| Suite | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| `npm test` | 376 | 0 | 1 |
| Canonical action contract | 18 | 0 | 0 |
| Studio handlers | 6 | 0 | 0 |
| Canonical workflow simulations | 18 | 0 | 0 |
| Total deterministic core | 418 | 0 | 1 |
| Browser QA (attempted) | 0 | 0 | 8 |

`npm run falco:qa:core:v2` exited successfully; action-manifest synchronization and QA package validation also passed. The one core skip is the Windows-native launcher test. Browser QA exited nonzero intentionally because all eight cases were skipped: the pinned Playwright dependency is unavailable in this container. Do not interpret that as browser approval. The 10 Release A regression tests are included in the 376 Factory passes, not additional to them. One regression runs the actual 18-case live suite against a mocked network and demonstrates complete reporting with deliberate reasoning, final-reply, infrastructure and skip outcomes. Those outcomes are not measurements of the real LLM. No live model results are claimed. 

## Apply to your existing Windows installation (recommended)

1. Close Studio and stop its local server. Back up the entire installation and keep your original archive. Preserve `.generated/`, `.falco-operations/`, `.falco-connections.json`, `.falco-test-lab/`, local credentials and previous reports. Do not copy secrets into a release ZIP.
2. Extract `Falco-Factory-Release-A-patch.zip` to a separate directory. In PowerShell, change to your existing Factory root (the folder containing `package.json`). Adjust the sample path to where you extracted the patch.

```powershell
Set-Location 'C:\path\to\Falco-Factory'
node 'C:\path\to\release-a-patch\apply-release-a.mjs' .
```

The installer checks all old and new SHA-256 fingerprints before writing, tolerates CRLF line endings in text files, refuses conflicting custom source and retains backups of replaced files. It does not touch local projects, secrets, Cloudflare accounts or generated reports. If it reports a conflict, do not force replacement; compare that file with your local version. Use the clean full ZIP in a separate folder if you want to test without modifying your installation. The full ZIP intentionally excludes local state, historical diagnostic logs/reports and temporary Test Lab output; it is not a backup of your data.

3. Verify locally. If dependencies are missing, install the declared pinned versions from the lockfile. On Windows use `npm.cmd` to avoid PowerShell execution-policy issues.

```powershell
npm.cmd run falco:qa:core:v2
npm.cmd ci
npx.cmd playwright install chromium
npm.cmd run falco:qa:browser:v2
```

Start Studio normally with `Falco Studio.exe` or `main.cmd`. The local app should report 1.11.6. Validate a non-destructive navigation flow and confirm that a second action card does not appear merely because the original action succeeded. If testing cancellation, decline the confirmation; verify no action executes. The browser suite must pass on your environment before calling the full regression complete.

## Safely update the existing Copilot Worker

The local source update alone does **not** change the deployed runtime. Do not create `falco-studio-copilot-v2` or any new Worker. The actual existing target remains `falco-studio-copilot`.

1. Open Manage, select the existing project, explicitly verify the Wrangler profile, account and Worker name. If the project is not local, load the existing Worker through the normal account-scoped Load workflow. Back up the local project and record its current configuration. Confirm any unsaved changes separately; do not overwrite custom runtime files.
2. Check the runtime status displayed in Manage. Release A recognizes the shipped 1.11.0 source fingerprints. If the UI offers **Upgrade runtime & deploy**, inspect the planned source changes and explicitly authorize the operation for the intended account. The existing upgrade flow preserves the configured API key and backs up the old source. If custom source is detected and manual review is required, stop and inspect the differences instead of bypassing the guard. If already current, no new deployment is needed merely to check health.
3. Check the same Worker, without sending model traffic:

```powershell
Invoke-RestMethod 'https://falco-studio-copilot.gtl-ai.workers.dev/health'
```

Expect `status: ok`, `runtimeVersion: 1.11.1`, `actionProtocolVersion: 3`. If the deployed source differs from the shipped baseline, the real upgrade path must be reviewed on the user's machine. Actual deployment and deployed configuration were not inspected here.

4. Only when ready, run a fresh **no-examples** baseline with the exact existing model and provider configuration, if available. Avoid concurrent traffic from the same IP.

```powershell
npm.cmd run falco:qa:live:v2
```

The command retains interactive confirmation: exact Worker name `falco-studio-copilot` and `PRODUCTION`. It uses real model quota but simulated action results only, capped at 60 requests including the canary. Do not change the provider/model or business instructions while establishing a comparable baseline unless you document the change. Inspect the new report under `falco-qa/falco-studio-copilot-v2/reports/`. Historical baseline: 6/18, nine repeated-action failures. Record actual new pass rate and category counts; improvement has not yet been measured. A new baseline is necessary before Release B/C experiments.

## Modified files

- `INSTALL.md`
- `README.md`
- `RELEASE_A.md` (new)
- `falco-qa/falco-studio-copilot-v2/tests/live/README.md`
- `falco-qa/falco-studio-copilot-v2/tests/live/use-cases.live.test.mjs`
- `falco-qa/lib/cli.mjs`
- `falco-qa/lib/live-client.mjs`
- `frontend-kit-template/API_CONTRACT.md`
- `frontend-kit-template/core/falco-client.js`
- `frontend-kit-template/core/falco-workflow.js`
- `frontend-kit-template/widget/falco-widget.js`
- `lib/args.mjs`
- `lib/runtime-manifest.mjs`
- `lib/runtime-upgrades.mjs`
- `package-lock.json`
- `package.json`
- `templates/worker/src/client-actions.mjs`
- `templates/worker/src/index.mjs`
- `tests/api-actions.test.mjs`
- `tests/cli.test.mjs`
- `tests/fixtures/release-a-mock-live.mjs` (new)
- `tests/fixtures/v1.11.0-action-runtime.json` (new)
- `tests/qa.test.mjs`
- `tests/release-a.test.mjs` (new)
- `tests/worker.test.mjs`
- `tests/workflow.test.mjs`
- `ui/app.js`
- `ui/copilot-actions.js`

Patch-only files: `apply-release-a.mjs`, `manifest.json` and `PATCH_README.md` (not installed into the project).
