# Implementation report — Falco Factory 1.12.31 / Release AI

## Problem

`falco-qa/lib/live-resume-profile.mjs` launched `powershell.exe` with `stdio: ['pipe', 'pipe', 'ignore']`, then immediately called `child.stderr.setEncoding('utf8')`. With stderr ignored, Node exposes `child.stderr` as `null`. That synchronous exception rejects the Promise executor before `child.stdin.end(...)` runs. The PowerShell script is blocked in `[Console]::In.ReadToEnd()`, and the already-started child was neither timed out nor terminated.

The stuck child prevented the Windows `tests/qualification` suite from completing. The Technical Qualification runner's 180-second suite timeout then surfaced `spawnSync ... ETIMEDOUT`; the full local regression runner could independently hit its 600-second watchdog. Neither timeout was increased.

## Changes

- `falco-qa/lib/live-resume-profile.mjs`
  - Pipe and drain stderr; never dereference an ignored stream.
  - Send the Base64 input and explicitly end stdin, delivering EOF to PowerShell.
  - Add a 15-second timeout and terminate the child on timeout, spawn/stream errors or output-limit violations.
  - Bound stdout to 64 KiB and validate Base64 before decoding.
  - Clear encrypted output buffers after persistence and remove incomplete temporary vault files on write/rename failure.
- `tests/qualification/live-resume-profile.test.mjs`
  - Add platform-independent fake-child tests for stderr piping, stdin EOF, successful output, timeout termination, oversized output and spawn errors.
  - Preserve the real Windows DPAPI round-trip test and the non-Windows fail-closed test.
- Bump Factory/package version to 1.12.31 and update current-version assertions, installation guidance and release documentation. The Worker runtime version and Copilot action contract are unchanged.

## Validation

Environment: Node.js v22.16.0, Linux. No Windows DPAPI execution is possible in this environment.

- Focused resume-profile suite: **6/6 passed**, 0 failed, 0 skipped.
- Complete qualification directory: **82/82 passed**, 0 failed, 0 skipped (approximately 0.68 seconds).
- Runtime and provider suites: **106/106 passed**, 0 failed, 0 skipped.
- Copilot contract, handler and simulation suites: **43/43 passed**, 0 failed, 0 skipped.
- Copilot browser suites: **10 skipped** because Playwright is not installed in this build host. The required `npm ci` attempt could not complete because registry requests failed with DNS `EAI_AGAIN`; browser execution therefore remains unverified here.
- `npm run check`: **passed**, including the core regression, action-manifest check, Copilot validation/contract/handler/simulation checks, and English/Spanish Examples validation.
- Release packaging: **passed**; ZIP integrity verified.
- Full local regression: **649 total; 648 passed; 0 failed; 1 skipped** (the native Windows launcher test is intentionally skipped on Linux).
- The full local regression completed in approximately **23.2 seconds**, well below the existing 600-second limit.

The integrated `technical()` gate was not invoked against a real local `falco-studio-copilot` candidate because this source archive does not include the private `.generated/falco-studio-copilot` project state. Its contract, handler and simulation suites passed directly, but the browser suite was skipped because Playwright could not be installed in this network-restricted host. The actual candidate's bundle/runtime verification, browser suite with Playwright, and Windows technical gate still need to be run in the user's Factory installation.

## Remaining platform acceptance

Run Technical Qualification on Windows under the same Windows account that owns the DPAPI vault. Confirm the real save/load round trip, plaintext exclusion and zero-skipped qualification result. No live provider qualification, deployment, Cloudflare write or production approval was run as part of this patch.
