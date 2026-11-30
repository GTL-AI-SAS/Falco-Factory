# Falco Factory v1.9.1 — Patch installation

This patch is cumulative with the previous Falco prefix, Anthropic/dynamic model catalog and startup-error fixes. It updates the source files only; it does not contain or overwrite your generated project folders, Cloudflare credentials, Wrangler profile, operation history or deployed Workers.

## Install

1. Close Falco Studio.
2. Back up the current Falco Factory folder.
3. Extract this ZIP into the repository root (the folder containing `package.json`), allowing included source files to be replaced.
4. Delete the two obsolete integration examples listed in `DELETE_FILES.txt`.
5. Restart using the existing `main.cmd` or `Falco Studio.exe` launcher.

No dependency changes were made, so `npm ci` is not required when the existing installation already has its dependencies.

## What changed

- Model catalog requests now show loading, success, warning and failure states, report the number of compatible models and play a success/error cue when Studio sounds are enabled. This is wired into Create, Manage and Test Lab.
- The first-run sample is now **Example Workspace**, a neutral starter with knowledge, instructions and API actions: GET record, POST ticket, PATCH ticket status and archive a record.
- Replaces vertical-specific presets with Customer support, Project operations and Knowledge assistant.
- Test Lab's isolated Demo API and Inspector now exercise GET, POST, PATCH and DELETE-style archive requests, including confirmation and idempotency.
- Frontend kit contains `integration/api-actions.example.js`, which calls fixed methods on the host application's trusted API client. It does not allow model-selected URLs or credentials.

## Existing data deliberately preserved

Your old generated project and its operation history are not part of this source patch and are not deleted or renamed. The generic starter replaces the old example buttons and defaults; it does not mutate an existing Worker or its local project files. This avoids breaking the currently deployed Worker name, its linked source or its history.

## Validation

- `npm test`: 256 passed, 0 failed, 1 skipped (257 total).
- Browser E2E suites are included but could not be completed in this environment because Chromium blocked local loopback navigation with `ERR_BLOCKED_BY_ADMINISTRATOR`. Run them on your Windows machine or CI with local browser access:
  - `npm run test:browser`
  - `npm run test:lab-browser`
  - `npm run test:api-actions-browser`

No Cloudflare Worker was deployed or modified while preparing this patch.
