# Falco Factory v1.12.15 — Release S

## Purpose

This release fixes three failures reported by the Full local regression run in v1.12.14 and improves how Studio presents local test output.

## Changes

### 1. Live AI trace reliability

- `recordLiveScenario` now creates the trace file's parent directory before appending JSONL records.
- The deterministic live-runner regression fixture creates its trace file before launching the child test process.
- If the child process produces an incomplete trace, the assertion now includes the child's stdout and stderr to make the actual setup failure diagnosable instead of surfacing only a missing-file error.
- Added a test for nested trace-directory creation and private file permissions on POSIX.

### 2. Diagnostics test port isolation

- The two diagnostics integration tests now start Studio with `port: 0` and use the dynamically assigned port.
- Tests no longer contend for Studio's default `127.0.0.1:4317` when Node runs test files concurrently.

### 3. Windows-safe project refresh fixture

- `tests/projects/project-refresh.test.mjs` now converts `import.meta.url` using `fileURLToPath()` before deriving the repository root.
- This avoids treating a Windows URL pathname such as `/C:/repo/...` as a native path and constructing the invalid `C:\C:\repo\...` path.

### 4. Failure-first Studio test output

- Provider, runtime and full-regression TAP tasks show suite totals and failing test names/diagnostics only by default.
- The complete sanitized TAP output is saved under `.falco-operations/qualification-runs/<worker>/<run-id>.tap`.
- The Qualification panel includes **Show full TAP output for local test suites** for an explicit verbose view.
- TAP capture is bounded at 2 MB; if that limit is exceeded, Studio marks the output/log as truncated rather than implying it is complete.
- Existing TAP parsing continues to populate structured summary and failure data.

## Version and scope

- Factory version: `1.12.15`.
- Worker runtime remains `1.14.0`.
- Action protocol remains v3; canonical Copilot action manifest remains 14 actions.
- No Cloudflare API writes, deployments, Worker updates, provider calls or remote resource mutations were performed for this release.

## Validation performed

| Validation | Result |
|---|---:|
| Focused regression tests for trace, diagnostics ports, Windows path, TAP output and Studio API | 107/107 PASS |
| `npm test` | 553 PASS · 0 FAIL · 1 expected OS-permission SKIP (symlink creation returned `EPERM`) |
| `npm run check` | PASS — core tests, action-manifest check, Copilot validate/contract/handler/simulation and both Examples libraries |
| `npm run falco:qa:browser:v2` | NOT PASSED — all 10 browser tests skipped because Playwright was not installed |
| `npm ci --ignore-scripts` | Timed out in this build environment; Playwright dependency could not be installed |
| Windows-native rerun | Not available in this build environment; the path correction still requires confirmation on the user's Windows host |

The skipped browser suite is not counted as a pass. Browser E2E and native Windows validation remain outstanding.

## Next action

Install this release in a clean directory on Windows, rerun **Full local regression**, and confirm the three previously failing areas pass. Then install the declared dependencies and rerun the browser E2E suite. Continue with the separately authorized Live AI gate only after the local regression and browser validation are satisfactory.
