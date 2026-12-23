# Factory 1.12.44 / Release AV — Separate Manual Showcase and qualification repair

## Summary

Separates the ten single-prompt Copilot demonstrations from the formal Production Qualification suite. Restores the canonical importable `TESTS.json` to 36 Live AI scenarios, three declared workflows and eight founder-facing manual acceptance checks. Production Qualification remains strict; no action or workflow coverage requirement is weakened.

## Changes

- Adds `falco-qa/falco-studio-copilot-v2/MANUAL_SHOWCASE.json` with ten independent prompts, each targeting exactly one registered Studio action.
- Adds a dedicated **Quality & Observability → Manual Showcase** panel. Each case shows its expected result and setup, and offers a Copy prompt control. Copying never sends the prompt, executes an action, records acceptance evidence or changes a qualification gate.
- Serves the showcase through an explicit local Studio static-asset route. The showcase JSON is not part of the Copilot import package and is not consumed by `normalizeQualificationSuite()`.
- Restores `falco_configuration/TESTS.json` byte-for-byte to the active QA package's canonical suite. The formal suite retains 36 live scenarios, three workflows and eight manual acceptance checks, satisfying the action, workflow and confirmation-coverage contract.
- Fixes Windows repository-layout assertions to compare exact directory-entry casing instead of using case-insensitive `fs.access()`.
- Removes a duplicate root-level legacy snapshot after verifying it is byte-for-byte identical to the canonical copy under `falco-qa/archive/legacy-snapshots/`.
- Adds regression coverage for the separate suite contract, static delivery, ten one-action showcase cases and Windows-safe repository layout.

## Compatibility and safety

- Factory version: **1.12.44**.
- Worker runtime: **1.16.0**, unchanged.
- Copilot action manifest: 15 actions, unchanged.
- Configuration package: **1.2.3**, unchanged; its canonical `TESTS.json` returns to the existing manifest/checksum fingerprint.
- No Cloudflare Worker was deployed, updated, deleted or recreated. No account, secret, connection or remote resource was changed.

## Install and requalify

1. Extract the complete Factory 1.12.44 release into a fresh directory; preserve private local state according to `INSTALL.md`.
2. Start Studio and open **Manage → Quality & Observability**. The ten-case Manual Showcase loads independently.
3. For the existing `falco-studio-copilot` local project, import **`falco_configuration/TESTS.json`** into Copilot Tests / Production Qualification. This is the formal suite: 36 live scenarios and eight manual acceptance checks.
4. Do **not** import `MANUAL_SHOWCASE.json` as a qualification suite. Use its Copy prompt controls and paste each prompt into Falco Copilot when performing a hands-on demonstration.
5. Because Studio source is part of the Copilot candidate fingerprint, the Factory update changes the candidate hash. Refresh/re-import the formal suite and rerun Technical, then Live AI qualification as required. No Worker deployment is required for this Studio-only change.

## Validation

- `npm test`: **712 passed, 0 failed, 1 skipped** (713 total).
- `npm run check`: passed, including Copilot action-manifest synchronization, QA package validation, contract **18/18**, handler **8/8**, deterministic simulation **19/19**, and English/Spanish Examples checks.
- Direct qualification preflight: 15 registered actions, 36 live scenarios, eight manual acceptance checks, three workflows, **zero missing coverage**.
- Focused Studio/configuration/layout tests: **57/57 passed**.
- `npm run falco:qa:browser:v2`: **1 passed, 0 failed, 12 skipped** because Playwright is not installed. `npm ci` could not complete because the npm registry DNS lookup failed (`EAI_AGAIN`); no graphical browser verification is claimed.
- `npm run release`: completed; ZIP integrity and the embedded suite/manifest/checksum contents were verified.

Manual browser verification and live provider qualification remain operator tasks; this release does not claim either has been performed.
