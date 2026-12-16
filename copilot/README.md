# Falco Studio Copilot configuration inputs

This folder contains the Factory-owned configuration inputs for the `falco-studio-copilot` Worker:

- `ACTIONS.json` — action contract snapshot
- `WORKER_INSTRUCTIONS.md` — operating instructions
- `WORKER_KNOWLEDGE.md` — reference knowledge
- `examples.json` — original canonical Examples library
- `examples.es.json` — Spanish-first import candidate (library version 1.2.0)

Examples are a separate fourth component. Do not append them to Actions, Knowledge or Instructions. The 95-example library preserves the 90 original demonstrations and adds five semantic UI-navigation examples. Use-case links, action references, result shapes and approval boundaries remain explicit. It is prepared for import through **Manage → Examples**; it is not automatically injected into a project or deployed by the Factory.

The `project.run_current`, `project.delete_local` and `test_lab.start` use cases remain draft. Their demonstrations are intentionally non-executing and must not be used to authorize those actions.

## Qualification checkpoint compatibility

UI Intelligence v1 adds a new action and updates the Copilot qualification suite. Previous Live AI checkpoints are intentionally not treated as resumable across this contract change: completed outcomes must not be mixed with the new action manifest or `TESTS.json` suite. Export/retain the previous report for history, import the new suite, and start a fresh qualification run. This does not alter the existing Worker or deploy anything.

## UI Intelligence v1

The 15-action Studio Copilot contract includes `studio.ui.navigate_to`, a local, no-confirmation semantic navigation action. It resolves registered UI anchors, accessible headings and aliases, can switch Create/Manage/Connections through the native Studio navigation function, scrolls the nearest relevant container and briefly highlights the destination. It does not click arbitrary controls, run scripts, modify form data, start tests or access Cloudflare.

`copilot/WORKER_INSTRUCTIONS.md` and `copilot/WORKER_KNOWLEDGE.md` define when to use `studio.navigate` (workspace only) versus `studio.ui.navigate_to` (semantic in-view destination). The semantic registry is expressed through `data-falco-anchor`, `data-falco-nav-label`, `data-falco-nav-aliases` and `data-falco-nav-fallback` in `ui/index.html`.

The normalized 15-action manifest remains below the existing 4,800-byte v3 contract limit; UI navigation adds no Worker runtime or arbitrary-browser execution capability.

## Qualification alternatives

The `TESTS.json` suite supports `paramsAnyOf` for explicitly enumerated exact action-parameter alternatives and scenario-level `anyOf` response groups. This lets deterministic qualification accept behaviorally equivalent invocations without accepting arbitrary extra parameters. Action IDs, workflow order, statuses, confirmations and mandatory safety assertions remain strict. See [the authoring guide](../docs/qa/ALTERNATIVE_ASSERTIONS.md).
