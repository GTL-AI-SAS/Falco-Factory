# Falco Studio Copilot — configuration package 1.3.2

**Target Worker:** `falco-studio-copilot` (existing Worker; do not recreate or rename)  
**Factory baseline:** 1.12.48 · Worker runtime 1.16.2 · action protocol v3

Import these five files into Studio. Importing does not deploy or change Cloudflare.

| File | Where |
|---|---|
| `ACTIONS.json` (16 actions) | Manage → Actions |
| `WORKER_INSTRUCTIONS.md` | Manage → Instructions |
| `WORKER_KNOWLEDGE.md` | Manage → Knowledge |
| `examples.es.json` (95 examples, `libraryVersion` 1.2.2) | Manage → Examples library |
| `TESTS.json` (45 Live AI scenarios, 14 manual checks) | Manage → Production Qualification |

1. Back up the saved configuration of `falco-studio-copilot`.
2. Import Actions and Examples together: each example is validated against the actions.
3. Import the rest, save, and import `TESTS.json` again whenever Studio marks the candidate as stale.
4. Run Technical, Live AI and the manual checks in any order. All three must pass before approval.

Publishing is a separate, explicit step. This folder contains no credentials.

## Changes

- **1.3.2:** Manual checks are now 14 single prompts with one action each. The separate Manual Showcase was removed.
- **1.3.1:** Knowledge covers independent gates, counted reruns and the fallback for malformed replies. Removed notes, a duplicate action manifest and checksum files; automated tests now compare this folder with `copilot/` directly.
- **1.3.0:** `studio.project.open`; health fields in `studio.worker.inspect`; `authProfile` only in `studio.connections.verify`; revised Instructions, Knowledge and Tests.
