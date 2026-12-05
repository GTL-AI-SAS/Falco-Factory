# Falco Factory — Release E | Controlled intelligence evaluation

**Factory:** 1.12.1 · **Worker runtime:** 1.12.0 (unchanged) · **Action protocol:** 3 · **Baseline:** Release D 1.12.0

## Deliverable

This release completes the planned A–E source implementation, with a separate local experimental runner for the 18 canonical Copilot workflows. It can compare retrieval disabled (0) against maximum 1, 3 or 5 retrieved examples, using the same normalized library, fixed budget, provider, model, instruction/knowledge snapshot, actions, runtime source and exact workflow assertions. A treatment is a maximum, not a guarantee of how many examples are retrieved; irrelevant examples or examples outside the budget are excluded. Fallback is disabled only in these local runtime instances, not in deployed or saved configuration. This release adds no production HTTP request override, endpoint, deployment, secret rotation, account change or external action execution.

### Why a local runner?

The existing Cloudflare Test Lab Preview is designed to replace business knowledge and actions with fictional playground content; that is useful for operational testing, but not a controlled Copilot reasoning comparison. Release E uses the official Factory runtime in a temporary local module workspace, with the selected saved project's inference settings or an explicit bundled-reference configuration. The canonical evaluator is shared with the existing live benchmark. It never imports arbitrary project JavaScript, invokes a Studio handler, deploys a Preview, calls a Cloudflare API or contacts the production Copilot endpoint. The only external HTTP calls during a real experiment are POST requests to the selected AI provider's existing adapter endpoint; redirects are refused. Local saved knowledge, including KV, is snapshotted as data; no remote KV or other production bindings are read. Custom project runtime behavior, edge controls, remote drift, actual deployed state and actual external effects are not reproduced. The local rate and quota guards replace production controls only inside this separate runner; the existing production live command and its gates are unchanged.

The official template runtime is frozen in memory before the run. Each treatment is materialized in a disposable, access-restricted temporary directory using generated JSON literals and its own example checksum. The runtime has no public listener. Existing structured telemetry is captured in the dedicated, sequential CLI process and parsed for bounded safe metrics; a process-local guard rejects overlapping captures. Secrets are passed only in memory to the selected provider adapter, never written to generated modules or reports. Saved project content is temporarily serialized in that directory (embedded knowledge) or held in memory (KV). Normal completion and controlled cancellation remove temporary modules; a hard process termination may leave temporary directories in the OS temp folder named `falco-experiment-*`, which should be deleted manually after verifying the process has stopped. A saved project can contain private information: its content and selected examples are sent to the chosen provider when the user explicitly authorizes calls. Use a dedicated test key and suitable non-sensitive test data.

## Installation and verification (Windows PowerShell)

Close Studio. Extract the patch outside your existing repository and run from the exact Release D root:

```powershell
node "C:\path\to\patch\apply-release-e.mjs" .
npm.cmd run falco:qa:experiment:test
npm.cmd run falco:qa:core:v2
npm.cmd run falco:check-examples
```

The patch verifies every old and replacement source checksum (normalized line endings), refuses conflicts before writing, creates backups, rolls back written files if a replacement fails, and is idempotent. Local generated projects, connections, credentials, history and existing QA reports are not included in the patch. Full source ZIP is an alternative, not a backup of local projects. Release E requires no Worker redeployment. If the deployed Copilot is older than runtime 1.12.0, use the existing guarded Release D upgrade separately when authorized. Never create a competing Copilot Worker.

## 1. Plan before spending quota

From the Factory root, select the exact **local folder** of the existing `falco-studio-copilot` project. This can differ from its Worker name. For the common folder name:

```powershell
npm.cmd run falco:qa:experiment -- --project falco-studio-copilot --arms "0,3" --repeats 1 --context-budget 2000 --max-requests 90 --plan
```

`--plan` sends no provider or Cloudflare requests and does not require credentials. It prints the provider/model, input fingerprints, library version/count, suite, order, and worst-case requests. The saved project provides business name, provider/model, instructions, knowledge mode, knowledge and actions; its action manifest must match the canonical QA contract. The default library is the bundled Release C 90 examples; pass `--library project` to test the saved project's own nonempty library. This does not enable, replace or save examples in the real project.

If the existing project is not available locally, use the explicitly labeled reference configuration instead:

```powershell
npm.cmd run falco:qa:experiment -- --reference --provider gemini --model YOUR_EXACT_MODEL_ID --arms "0,3" --repeats 1 --max-requests 90 --plan
```

Replace `YOUR_EXACT_MODEL_ID` with the identifier from Studio's model discovery. Reference configuration uses the repository's `copilot/WORKER_INSTRUCTIONS.md`, `WORKER_KNOWLEDGE.md`, canonical manifest, and bundled library, not the live project's actual configuration. Do not combine saved-project and reference flags. No model is silently substituted.

## 2. Explicitly authorize a real experiment

Use a dedicated provider API key for the selected provider. In the same PowerShell terminal, enter it without putting its literal value in the command history:

```powershell
$secure = Read-Host "Dedicated test provider API key" -AsSecureString
$env:FALCO_TEST_LAB_API_KEY = [System.Net.NetworkCredential]::new('', $secure).Password
Remove-Variable secure
npm.cmd run falco:qa:experiment -- --project falco-studio-copilot --arms "0,3" --repeats 1 --context-budget 2000 --max-requests 90 --confirm-live
```

Read the plan and type exactly `LOCAL PROVIDER CALLS` at the interactive prompt. No model call is made unless `--confirm-live`, an interactive terminal and that confirmation are present. The key must be explicitly set in this process; primary production secrets and fallback secrets are not reused or retrieved. Remove the environment variable when finished:

```powershell
Remove-Item Env:\FALCO_TEST_LAB_API_KEY
```

A successful canonical workflow budget is 44 chat requests per arm, plus one canary = 45 maximum. The same 18 cases execute in every arm/repeat. The cap is enforced globally within the experiment, including canaries. One provider attempt maximum per chat (no fallback or automatic retries). The minimum start spacing is 8.5 seconds, shared across arms and repeats. Use a quota-appropriate dedicated account and do not run parallel experiments using the same quota. Any canary, configuration or infrastructure failure stops the experiment; all remaining planned scenario records remain explicitly blocked. Model reasoning/response-quality failures are scored and do not halt an otherwise healthy experiment. Ctrl+C requests cancellation; a second hard interrupt can leave the last checkpoint rather than a terminal record.

| Configuration | Scenario evaluations | Maximum provider calls including canaries |
|---|---:|---:|
| 0 vs 3, 1 repeat | 36 | 90 |
| 0/1/3/5, 1 repeat | 72 | 180 |
| 0/1/3/5, 2 repeats | 144 | 360 |
| 0/1/3/5, 5 repeats | 360 | 900 |

Example for the full four-arm repeated comparison:

```powershell
npm.cmd run falco:qa:experiment -- --project falco-studio-copilot --arms "0,1,3,5" --repeats 2 --context-budget 2000 --max-requests 360 --confirm-live
```

Repeat count 1–5, budget 128–8000 estimated tokens, arms chosen from 0/1/3/5 and must include 0 plus at least one treatment. An explicit request ceiling must cover the entire planned worst case. The runner rotates and reverses the arm order across repeats to reduce (not eliminate) time/order effects. Model responses remain stochastic; provider version changes, UTC date changes, caches and quota differences may still affect comparisons. Model temperature and generation options are the same official adapter defaults in every arm.

## 3. Evaluation sets and scope

- `--suite canonical` (default): exact existing 18 benchmark requests, initial-state fixtures, action sequence, parameter checks, confirmation checks and final reply assertions. The shared `evaluate-use-case.mjs` contains the original assertions, now reused by both production and local runners; no behavioral assertions were relaxed; provider call accounting now checks complete observed diagnostics instead of always assuming unknown.
- `--suite held-out`: 18 separately authored English/Spanish wording variations in `falco-qa/falco-studio-copilot-v2/fixtures/held-out-requests.json`. Uses the same canonical workflow state, synthetic results and assertions, with distinct prompts. A deterministic overlap check refuses exact normalized duplicates of canonical or library user prompts. It measures wording robustness, not generalization to entirely novel capabilities. Do not directly compare scores across different suite fingerprints as if the inputs were identical. Keep this evaluation set out of the examples library.
- The 15 approved cases and 3 draft cases remain separately labeled in the aggregate. The canonical draft benchmarks retain their simulated successful-path expectations; the library intentionally teaches safe preparation/cancellation rather than unauthorized execution. A lower draft-case score may reflect that conflict, not a reason to loosen production permission checks. No real action is executed by either runner.

The historical 6/18 (33.3%) baseline predates the action lifecycle fix. The correct comparison is the **fresh arm 0 versus treatment arms** within the same local experiment. A real production run still requires the separate `npm.cmd run falco:qa:live:v2` workflow, exact Worker and PRODUCTION confirmations, canary, pacing and 60-chat cap. It does not expose per-request experiment overrides. Do not treat local scores as verified deployed performance. Deploy/test in production separately only when explicitly authorized.

## 4. Test Lab integration

Select the saved Copilot project in Manage. In the Test Lab card, open **Intelligence experiments** (independent of Preview eligibility). Choose the control/treatment counts, repeat count, library, evaluation suite and example token budget. The planner displays the maximum request count and creates a PowerShell plan command. It never sends credentials, starts a Preview or silently launches provider calls. Copy it to a terminal and use the explicit authorization flow above. Unsaved editor changes are not evaluated. After a run, select the generated JSON file in the same dialog to view arm summaries and expandable scenario/request diagnostics. Report import is local browser-side (no upload). This design deliberately keeps potentially long quota-consuming runs in an interactive terminal, not a browser background job. Browser E2E is still pending because Playwright is unavailable in the build environment.

## 5. JSON reports and interpretation

Reports are created under `falco-qa/falco-studio-copilot-v2/reports/<timestamp>-experiment-<id>.json` and atomically checkpointed before calls and after each scenario. One record per planned arm × repeat × use-case is allocated from the start, even if a run is blocked. `complete` requires every record to have a scored terminal outcome and no halt reason. The CLI exit status is nonzero for incomplete experiments; a completed experiment can legitimately have low scores. A hard kill between checkpoints may omit in-flight usage from the last checkpoint. The report schema is version 1:

- `identity`: source (saved or reference), suite, provider/model, knowledge mode, official runtime version and fingerprint, inference configuration fingerprint, normalized library fingerprint/version/count, evaluation fingerprint, fallback disabled.
- `plan`: arm counts, repeats, order, context budget, interval, explicit cap and worst-case calls.
- `canaries`: separate status and request metrics for each arm/repeat.
- `records`: repeat, arm, canonical case ID, approved/draft status, outcome, category, stage, safe failure kind/code, action identity sequence, synthetic status/confirmation events, and every observed request's retrieval IDs/scores/token estimates, latency, HTTP status, provider attempt and usage diagnostics. Model prose, action parameters, assertion diffs, full prompts and secrets are not retained by this local report.
- `summary`: scored/passed/planned, reasoning/response-quality failures, infrastructure/configuration failures, blocked, pass rate, approved/draft breakdown, paired count, wins/losses and paired delta against zero examples, mean retrieval size/tokens, mean latency and known input/output tokens (totals and per-measured-call averages), observed provider attempts and coverage. Arm metrics exclude canaries, while overall `providerAccounting` includes them.
- `providerAccounting`: logical requests versus known provider attempts; unknown diagnostics and partial usage remain explicitly unknown rather than counted as free calls. Existing production QA reports now also aggregate provider diagnostics when available, including fallback attempt counts, without changing production gates.

Pass rate = passes / scored scenarios (reasoning and response-quality failures included). Infrastructure/configuration failures and blocked cases are excluded from that denominator but remain visible; do not conclude improvement from an incomplete run. Paired delta is the mean treatment-minus-control binary outcome for matched repeat/use-case records that both arms scored. For example, 13/18 vs 9/18 in a complete one-repeat comparison gives +22.2 percentage points; a larger pass rate without matching cases is not a valid paired effect. Inspect wins, losses, category breakdown, the number of examples actually retrieved, and known token/latency coverage. More examples may increase cost and reduce quality. Repeat on the held-out wording suite to assess robustness. No statistical confidence or intelligence gain is claimed merely from deterministic fixture tests.

## 6. Implementation and verification

- `falco-qa/lib/evaluate-use-case.mjs`: shared strict canonical scenario evaluator.
- `falco-qa/lib/live-client.mjs`: shared simulated workflow transport; original production authorization, budget, pacing, circuit and no-retry behavior retained.
- `falco-qa/lib/experiment.mjs` and `falco-qa/experiment-cli.mjs`: local-only plan, immutable source/config snapshot, isolated treatment runtime, real provider transport, authorization, canaries, global quota, cancellation, metrics, matched comparison, complete reports.
- `falco-qa/lib/cli.mjs`: aggregate observed provider attempts and token coverage in live reports.
- `falco-qa/falco-studio-copilot-v2/tests/live/use-cases.live.test.mjs`: delegates to unchanged shared assertions.
- `falco-qa/falco-studio-copilot-v2/fixtures/held-out-requests.json`: separate wording robustness set.
- `ui/index.html`, `ui/test-lab.js`, `ui/styles.css`: local planner/report viewer.
- `tests/release-e.test.mjs`: focused deterministic experiments, all three mocked real adapter HTTP formats, 4-arm/2-repeat full simulated run (144 records, 360 mocked provider requests), gating, pacing plan, cancellation, incomplete reports, known/unknown accounting, embedded/KV local snapshots, public request override isolation and wording suite checks.
- Factory metadata, installation and documentation updated; Worker templates and original canonical use-case/fixture data unchanged.

Verified locally with Node 22.16.0: 10/10 focused Release E tests; full core suite 480 passed, 0 failed, 1 platform-specific skip (includes the focused tests). 90/90 examples validate; 18/18 canonical use cases preserved. Browser suite attempted: all 8 tests skipped because Playwright is not installed; the QA CLI correctly refuses to report full browser completion. Real provider intelligence, provider availability/failover and production deployment were not tested. No external API quota was consumed. The perfect 144/144 mocked result is a harness-validation fixture result, not a measured model score. Run the authorized local experiment to establish the actual fresh baseline and treatment effect.

## 7. Exact patch inventory

- `INSTALL.md` (modified)
- `README.md` (modified)
- `RELEASE_E.md` (new)
- `copilot/EXAMPLES_README.md` (modified)
- `falco-qa/experiment-cli.mjs` (new)
- `falco-qa/falco-studio-copilot-v2/README.md` (modified)
- `falco-qa/falco-studio-copilot-v2/fixtures/held-out-requests.json` (new)
- `falco-qa/falco-studio-copilot-v2/tests/live/use-cases.live.test.mjs` (modified)
- `falco-qa/lib/cli.mjs` (modified)
- `falco-qa/lib/evaluate-use-case.mjs` (new)
- `falco-qa/lib/experiment.mjs` (new)
- `falco-qa/lib/live-client.mjs` (modified)
- `lib/args.mjs` (modified)
- `package-lock.json` (modified)
- `package.json` (modified)
- `tests/cli.test.mjs` (modified)
- `tests/release-e.test.mjs` (new)
- `ui/index.html` (modified)
- `ui/styles.css` (modified)
- `ui/test-lab.js` (modified)
