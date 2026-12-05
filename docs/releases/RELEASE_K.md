# Release K — Falco Factory 1.12.7

**Worker runtime source:** 1.13.0 (unchanged) · **Action protocol:** v3 · **Baseline:** Release J / Factory 1.12.6

## Copilot action-contract parity

- Adopt the user-approved registered 14-action manifest as the canonical Factory source (`copilot/actions.manifest.js`).
- Align `copilot/ACTIONS.json`, `copilot/ACTIONS_MANIFEST.json`, and the active per-Worker QA manifest, coverage, fixtures and fingerprint.
- Preserve strict exact Worker/Studio action-definition validation. The fix is manifest parity, not a weaker validator.
- Add regression assertions for the intended `studio.worker.inspect` and `studio.worker.load` definitions.

## Studio acceptance fixes

- Render the Studio version labels from the canonical Factory `VERSION` constant instead of hard-coded stale text.
- Display Examples `libraryVersion` and `schemaVersion` as distinct values.
- Show action binding usage with two decimal places so a nearly full 4.8 KB budget is visible accurately.
- Make invalid-proposal messaging conditional: first-step rejection no longer claims a prior successful action remains complete; continuation rejection preserves that accurate message.

## Safety and deployment

- No Cloudflare Worker was deployed, updated or deleted as part of this source release.
- The Copilot Worker must not be recreated just to consume the Factory-side contract fix. Install/restart the patched local Studio, then retest the existing deployed Worker.
- Any later Copilot Worker update/deployment requires explicit authorization and must target the confirmed account and Worker.
