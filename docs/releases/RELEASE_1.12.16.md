# Falco Factory v1.12.16 — Release T

## Purpose

Fix the final Windows-specific failure in the Full local regression run: the mocked 18-scenario live-runner test passed a raw Windows absolute path to Node's `--import` option. Node interpreted the drive prefix (`C:`) as a URL scheme and aborted before loading the mocked-network preload, so no scenario outcomes were recorded.

## Change

Updated `tests/copilot/release-a.test.mjs`:

- The mocked-network preload is now passed using `new URL(..., import.meta.url).href`, producing a canonical `file://` URL on Windows and POSIX.
- The live suite itself remains a native filesystem path via `fileURLToPath()`, as expected by Node's `--test` CLI.
- An explicit assertion verifies that the preload specifier starts with `file:`.
- Added a code comment documenting why a raw `C:\...` path is invalid for `--import` on Windows.

This is a test-harness compatibility fix. It does not change the Live AI gate, scenario expectations, network mocks, production runtime, or Cloudflare behavior.

## Validation performed in this build environment

| Validation | Result |
|---|---:|
| `node --check tests/copilot/release-a.test.mjs` | PASS |
| `node --test tests/copilot/release-a.test.mjs` | 12/12 PASS |
| `npm test` | 553 PASS · 0 FAIL · 1 expected OS-permission SKIP (symlink creation returned `EPERM`) |
| `npm run check` | PASS — core regression, action-manifest check, Copilot validate/contract/handler/simulation and both Examples libraries |
| Windows-native regression | Pending user's Windows rerun |

The exact Windows failure is fixed by using a standards-compliant file URL for the ESM preload. The user's Windows full-regression rerun remains the final confirmation. No Cloudflare calls, deployments, Worker updates, provider API calls or remote resource mutations were performed.

## Next action

Install v1.12.16 in a separate directory, preserve local state, and rerun **Full local regression** on Windows. Expected result: the previous `[167]` test now records all 18 mocked scenarios and the suite reaches zero failures. After full regression passes, proceed to the separately authorized Live AI Qualification gate; this mocked test is not a substitute for that gate.
