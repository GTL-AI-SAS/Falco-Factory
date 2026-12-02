# Falco Factory v1.11.4 — Windows QA Path Resolution

## Summary

This is a focused compatibility patch for the v1.11.3 product-scope QA command test on Windows.

## Fix

- Replaces `new URL(import.meta.url).pathname` with Node.js `fileURLToPath(import.meta.url)` when deriving the repository root in `tests/qa.test.mjs`.
- Prevents Windows drive-letter paths from being interpreted with an extra leading slash or otherwise passed incorrectly to `path.resolve()`.
- Keeps the `falco qa product` command read-only. No product specification, discovery records, action contracts, handlers, or Worker runtime behavior changed.

## Safety

- No Cloudflare API calls or Worker deployments were performed.
- No live model/provider evaluations were performed.
- The release package excludes local connection metadata, Test Lab sessions, operation history, environment files and generated test logs.
