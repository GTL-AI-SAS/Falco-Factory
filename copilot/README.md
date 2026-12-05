# Falco Studio Copilot configuration inputs

This folder contains the Factory-owned configuration inputs for the `falco-studio-copilot` Worker:

- `ACTIONS.json` — action contract snapshot
- `WORKER_INSTRUCTIONS.md` — operating instructions
- `WORKER_KNOWLEDGE.md` — reference knowledge
- `examples.json` — original canonical Examples library
- `examples.es.json` — Spanish-first import candidate (library version 1.1.0)

Examples are a separate fourth component. Do not append them to Actions, Knowledge or Instructions. The Spanish candidate preserves the 90 original demonstration IDs, use-case links, action references, result shapes and approval boundaries. It is prepared for import through **Manage → Examples**; it is not automatically injected into a project or deployed by the Factory.

The `project.run_current`, `project.delete_local` and `test_lab.start` use cases remain draft. Their demonstrations are intentionally non-executing and must not be used to authorize those actions.
