# Release P — Falco Factory 1.12.12

## Windows test-runner path normalization

- Fixes the Technical Qualification failure in `tests/qualification/studio-test-runner.test.mjs` on Windows.
- Studio test task discovery now uses native paths only for filesystem access and emits canonical forward-slash relative paths for Node test-runner arguments.
- Adds a regression assertion that all allowlisted test paths use `/` regardless of host operating system.
- No changes to Worker runtime, provider fallback behavior, action contracts, Cloudflare resources, or deployment behavior.

## Validation

- The fix is designed to resolve the reported mismatch between `tests/providers/example.test.mjs` and `tests\\providers\\example.test.mjs`.
- Full Windows Technical Qualification must be rerun by the user after installing this release.
- This release does not claim a production qualification PASS.
