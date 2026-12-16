# Release AQ — Falco Factory 1.12.39

## Manual acceptance: expandable operator guidance

- Each of the eight core manual acceptance checks remains a single pass checkbox.
- Selecting a check title expands the test's actual operator instructions, pass criteria, prerequisites and cleanup notes from the imported qualification suite.
- The checkbox and disclosure control are independent: opening instructions never marks a test passed.
- Instructions remain readable while the Manual gate is locked; only pass marking remains gated.
- The disclosure UI is keyboard accessible and respects reduced-motion preferences.
- No qualification suite, workflow, live scenario, action contract, runtime or deployment behavior changed.
- Candidate fingerprint compatibility is updated only for the reviewed presentation-only `ui/app.js` and `ui/styles.css` changes, preserving unchanged Technical/Live evidence.

## Installation

Overlay the Factory 1.12.39 source as usual. No Copilot configuration re-import, Worker deployment or live AI rerun is required. Existing manual PASS marks are retained because the suite is unchanged; review the new descriptions before continuing acceptance.
