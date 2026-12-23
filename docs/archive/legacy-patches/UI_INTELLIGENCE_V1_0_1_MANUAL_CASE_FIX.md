# UI Intelligence v1.0.1 — Manual case schema correction

The initial UI Intelligence v1 package incorrectly used `risk: "low"` in three new manual navigation cases. Factory qualification schema v1 accepts only `read-only`, `local-write`, `remote-write`, or `safety`.

Corrected cases:
- `MAN-UI-NAV-SEMANTIC`
- `MAN-UI-NAV-CROSS-WORKSPACE`
- `MAN-UI-NAV-AMBIGUOUS`

All three now use `risk: "read-only"`. No action definitions, prompts, expected outcomes, instructions, knowledge, examples, runtime code, or project state were changed for this correction.

Validation performed against `lib/projects/qualification.mjs`:
- 15 registered actions
- 35 live cases
- 43 manual cases
- 3 workflows
- `normalizeQualificationSuite()` completed successfully
- `missing: []`

This is a configuration-only correction. It does not deploy or modify the remote Worker.
