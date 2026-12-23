# Falco Studio Copilot — configuration package 1.2.3

**Target Worker:** `falco-studio-copilot` (existing Worker; do not recreate or rename)  
**Factory baseline:** 1.12.38  
**Action protocol:** v3  
**Actions:** 15  
**Live AI scenarios:** 36 (unchanged from 1.2.2)  
**Core manual acceptance checks:** 8 (reduced from 44)  
**Spanish Examples:** 95 (`libraryVersion` 1.2.2)

This package contains the five components imported into Studio: Actions, Instructions, Knowledge, Examples and Tests. It does not contain Factory runtime code, credentials, connection files, generated projects or deployment instructions that perform a publish. Importing these files does not deploy or modify Cloudflare.

## What changed in 1.2.3

- The 36 Live AI scenarios and three workflow definitions are preserved exactly from configuration 1.2.2.
- Manual acceptance is reduced to eight founder-level checks covering the core Studio journeys: navigation, remote Worker loading, local project review, Create, generate/deploy/update, local deletion, Test Lab and cancellation safety.
- The previous 44-case catalogue is retained in the Factory QA archive; it is not part of the founder-facing production gate.
- The ten one-prompt demonstrations live separately in `falco-qa/falco-studio-copilot-v2/MANUAL_SHOWCASE.json`. They are shown by Studio for hands-on Copilot demonstrations and must not replace or be imported instead of this eight-check acceptance suite.
- Importing this suite resets manual checkmarks. Existing Technical and Live AI passes are preserved only when the candidate, workflows and all 36 live scenarios are unchanged.

## Import into the existing Copilot

1. Back up the currently saved five components for `falco-studio-copilot`.
2. Replace Actions with `ACTIONS.json`; keep all 15 action IDs, schemas, confirmation flags and result fields unchanged.
3. Replace Instructions with `WORKER_INSTRUCTIONS.md` and Knowledge with `WORKER_KNOWLEDGE.md`.
4. Import `examples.es.json` into the separate **Manage → Examples** component. Keep it separate from Instructions, Knowledge and Actions.
5. Import `TESTS.json` into the Copilot Tests component and the Production Qualification suite. It contains 36 Live AI scenarios and only eight core manual checks.
6. Run the two automated gates if they are not already current. Complete the eight manual checks in Studio by ticking each checkbox only after verifying the function.

Do not recreate the Worker, change its name, rotate credentials, change Cloudflare accounts or deploy as part of this import. Publishing remains a separate explicit decision.
