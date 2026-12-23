# Release notes — Copilot configuration 1.2.1

## Problem addressed

The latest Live AI trace showed `UC-REMOTE-WORKER-LOAD-FLOW` failing only on `authProfile`. The fixture returned `fox-main [falco-fox-main]`; the expected action allowed omission from selected Studio context or the exact profile `falco-fox-main`. The trace showed `mismatchedFields: ["authProfile"]` and no account/type mismatch.

The inspected local handler's `profileFor` helper passes an explicit value through as the Wrangler profile identifier (except the special `Legacy default` alias). It does not translate the friendly label `fox-main` to `falco-fox-main`. The previous Knowledge and connection appendix incorrectly said it did. This made the model-facing configuration contradictory.

## Changes

- Clarified the `profiles` display format: `friendly-name [authProfile]`.
- Instructions now require the exact bracketed value in `authProfile` and reserve the friendly name for user-facing prose.
- Knowledge and `CONNECTION_RESOLUTION_INSTRUCTIONS.md` now describe the actual local handler behavior.
- `Legacy default` examples omit `authProfile`, because the underlying profile is empty.
- Updated the relevant synthetic Spanish examples so display labels and profile IDs differ.
- Added live regression scenario `UC-CONNECTION-PROFILE-ID-DISAMBIGUATION`.
- Added manual check `MAN-CONNECTION-FRIENDLY-LABEL-VS-PROFILE-ID`.
- Kept the 15-action contract and existing full remote-load test's strict `paramsAnyOf` alternatives unchanged.

## Expected regression behavior

Given `fox-main [falco-fox-main]`, the model may either:

1. Omit `authProfile` when Studio context already identifies the selected profile; or
2. Send `authProfile: "falco-fox-main"`.

It must not send `authProfile: "fox-main"`.

## Not changed

- No action IDs, schemas, confirmation flags or result fields.
- No runtime/Factory code.
- No account IDs or live connection credentials.
- No deployment or Cloudflare state.
