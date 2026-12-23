# Factory 1.12.46 / Release AX — Remote Examples recovery compatibility

## Summary

Fixes a remote project refresh/load failure that reported `Cannot recover exact deployed Examples` even when the deployed Worker contained the exact Examples payload. The recovery parser previously assumed generated declarations began at the start of a line and that the declaration semicolon was followed by a newline or end-of-file. Compact/bundled Worker content can place multiple declarations or statements on the same line, so the exact `falcoExamplesJson` literal was silently skipped.

## Changes

- Recognizes the known Factory context declarations (`businessInstructions`, `faqText`, `falcoExamplesJson`) anywhere in a source module, including compact one-line bundles.
- Still accepts only direct static string/template literals whose right-hand side ends at a statement terminator; dynamic expressions are never evaluated.
- Reads `sourcesContent` from a source map only for fields missing from direct deployed modules. Direct deployed module content remains authoritative, so stale source-map entries cannot override current deployed values.
- Accepts duplicate identical source representations but rejects conflicting declarations.
- Keeps the Examples SHA-256 check mandatory. A missing literal, dynamic expression, or checksum mismatch still fails closed and preserves local source.
- Adds tests for compact bundle recovery, source-map fallback and a complete refresh round-trip without changing the deployed Worker.

## Validation

- Focused remote project refresh/recovery suite: **26/26 passed**.
- Full `npm test`: **718 passed, 0 failed, 1 skipped** (719 total).
- Supporting quality checks: Copilot action manifest synchronized; QA package validation passed; contract **18/18**; handler **8/8**; deterministic simulation **19/19**; English and Spanish Examples validation passed. These constituent checks were run individually.
- Browser E2E and native Windows launcher execution were not performed in this environment.
- No real Cloudflare read, import, deploy or Worker modification was performed.

## Compatibility and safety

- Factory version: **1.12.46**.
- Worker runtime: **1.16.0**, unchanged.
- Copilot configuration, action manifest and Examples content are unchanged.
- Remote recovery remains read-only against Cloudflare.
- Local files are replaced only after the complete recovered project passes staging validation.
