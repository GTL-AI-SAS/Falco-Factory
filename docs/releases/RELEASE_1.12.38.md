# Release AP — Falco Factory 1.12.38

## Purpose

Make Production Qualification manageable by a founder/operator without a dedicated QA hire. The main path is now a short, visible sequence rather than a diagnostic form.

## Changes

- Four visible production gates: Technical, Live AI, Core Manual Acceptance and Human Approval. Each shows status and the next action/blocker.
- Manual acceptance is a list of eight core functionality checks. Each row has one checkbox; checked records PASS, clearing a previously checked row records SKIPPED. No per-test form, evidence text area, outcome selector, operator field or confirmation prompt is required. The local host records minimal audit metadata and retains the optional staged-preview version field under a collapsed advanced section.
- The import controls for Instructions, Knowledge, Actions and Examples now share one button style and alignment.
- Advanced diagnostics, CLI commands and suite import are collapsed by default. The Live AI monitor and diagnostic report remain available.
- Reimporting a suite with unchanged workflows and Live AI scenarios preserves valid Technical and Live AI evidence bound to the same candidate. Manual records and Production Ready approval reset; prior evidence remains in history. Interrupted Live runs are not carried across a suite revision.
- The importable Copilot configuration package is revised to 1.2.3: the 36 Live AI scenarios and three workflows from 1.2.2 are unchanged; manual acceptance is reduced from 44 cases to eight core checks. The previous 44-case catalogue is archived in `falco-qa/archive/`.

## Qualification fingerprint compatibility

This release changes only the Studio qualification presentation and manual-suite workflow. The candidate fingerprint uses a compatibility manifest for the exact reviewed UI/qualification source files so existing 1.12.37 Technical/Live evidence remains valid for the unchanged Worker candidate. Any subsequent change to those source files changes their hashes and invalidates evidence normally. The 36-scenario imported suite is independently hash-bound; changing Live scenarios or workflows does not qualify for this preservation path.

## Safety

- No Worker is recreated, deployed, updated or deleted.
- No action contract, provider behavior, runtime template or Cloudflare operation changes.
- The eight manual checks still cover all 15 actions, all three declared workflows, and positive plus cancellation paths for every confirmation-protected action.
- A manual checkbox is only an operator attestation; it does not perform the underlying test. Tick it only after the relevant QA action has been exercised.

## Installation

Overlay the 1.12.38 Factory source onto the existing Factory directory, or use the full archive. Preserve `.generated`, `.falco-connections.json`, `.falco-operations`, `.falco-test-lab`, `.wrangler`, `.env*`, credentials and local projects. Import configuration package 1.2.3 `TESTS.json` into the existing Copilot Tests component and Production Qualification suite. If the 36 Live AI scenarios and workflows match the currently imported suite, the import preserves valid Technical/Live passes and resets only manual acceptance. No Copilot Worker deployment is part of this release.

## Validation summary

- `npm run check`: PASS; 680 unit tests (679 pass, one platform skip), 18/18 contract, 8/8 handler, 19/19 simulation, 15-action contract sync and both 95-example libraries.
- Importable suite: 36 live scenarios, eight manual checks, three workflows, zero missing action coverage.
- Browser suite: 1/13 passed, 12 skipped because Playwright is not installed in this build environment; native Windows visual acceptance remains pending.
- No live provider calls, Cloudflare writes, Worker deployment or production approval were performed.
