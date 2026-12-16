# Implementation report — Falco Factory 1.12.30 / Release AH

## Problem

The 1.12.29 Technical Gate on Windows reported one skipped qualification test. The test explicitly skipped on `win32`, meaning the DPAPI implementation was not tested on the platform where it is intended to operate. Source inspection also found that `runPowerShell()` returns a Promise but its encryption and decryption call sites treated it as a synchronous Buffer.

## Changes

- `falco-qa/lib/live-resume-profile.mjs`: await DPAPI encryption before persisting the encrypted credential vault; await DPAPI decryption before parsing credential JSON. Clear transient plaintext buffers after processing.
- `tests/qualification/live-resume-profile.test.mjs`: register exactly one platform-appropriate test, so neither platform skips. Windows performs a real current-user DPAPI save/load round trip, verifies restored credentials/settings/request cap, and asserts plaintext secrets do not appear in either the vault or profile JSON. Non-Windows verifies fail-closed behavior and absence of persisted credential/profile files.
- Bump Factory/package version to 1.12.30 and update current-version assertions and release/install documentation. Because the runner artifact fingerprint changes, the upgrade requires a fresh Technical Qualification and fresh Live AI run; 1.12.29 checkpoints are not assumed portable.

## Validation

- Focused resume-profile, CLI-version and project-refresh tests: **37/37 passed**, 0 failed, 0 skipped.
- Technical Gate suites: **184/184 passed**, 0 failed, 0 skipped:
  - Runtime: 57/57.
  - Providers: 49/49.
  - Qualification: 78/78.
- `npm test`: **645 total; 644 passed; 0 failed; 1 skipped**. The single skip is the native Windows launcher test on this Linux build host; it is unrelated to qualification and is expected to execute on Windows.
- `npm run check`: **passed**, including the full core suite, canonical Copilot action manifest check, QA package validation, contract 18/18, handler 7/7, simulation 18/18, English Examples 90 validated and Spanish Examples 90 validated.
- JavaScript syntax checks for the changed module and test: passed.
- Release ZIP integrity and SHA-256 are verified separately in `dist/SHA256SUMS.txt`.

## Platform limitations

This build environment is Linux. It executed the non-Windows fail-closed test, but cannot execute Windows DPAPI. The Windows test is included and is no longer skipped on Windows; it will exercise actual DPAPI encrypt/decrypt, profile restore and plaintext exclusion when the Technical Gate runs on the user's Windows machine. Windows-native DPAPI acceptance is therefore still required before declaring the credential persistence feature platform-validated.

No real provider inference, Cloudflare write, Worker deployment or remote mutation was performed by this release.
