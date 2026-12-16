# Implementation report — Falco Factory 1.12.39 / Release AQ

## Scope

Presentation-only enhancement to the founder-facing manual acceptance checklist. Each manual case now has a separate disclosure button that expands `prompt`, `expected`, `preconditions` and `cleanup` fields from the active imported suite. The pass checkbox remains independent.

## Safety and compatibility

- No suite content or suite hash changed.
- No action IDs, schemas, workflows, live scenarios, runtime source or remote behavior changed.
- Candidate fingerprint compatibility was updated for the two reviewed UI files only.
- The manual checkbox remains disabled until Technical and Live AI gates pass; descriptions remain readable while locked.
- All dynamic text is rendered with `textContent`, not HTML injection.

## Validation

- `node --check ui/app.js`: PASS.
- `node --test tests/studio/ui.test.mjs`: **49/49 PASS**, including the new expandable manual-instructions regression.
- Candidate fingerprint compatibility: `ui/app.js` and `ui/styles.css` are explicitly mapped to the reviewed 1.12.37 baseline hashes; no other candidate inputs changed.
- Qualification suite and action contract remain unchanged.
- Browser-level visual acceptance remains to be performed on the operator’s Windows installation.
