# Upgrade to Falco Factory v1.9.2

This is a local Factory/Studio update. It does not deploy, rename, delete or otherwise modify existing Cloudflare Workers.

## Install

1. Close Falco Studio.
2. Back up the existing Falco Factory folder.
3. Extract the v1.9.2 patch into the repository root, alongside `package.json`, allowing the included files to be replaced.
4. Run `npm ci` only if dependencies are missing or the lockfile changed in your installation; otherwise no reinstall is required.
5. Start Studio using the existing `main.cmd` or `Falco Studio.exe` launcher.

## Text imports

Create and Manage now show **Import file** beside Instructions, Knowledge and Actions. Select a `.txt` or `.md` file. Its contents replace the selected editor. The file must be valid UTF-8 and within that editor's existing size limit. Actions files must contain a valid JSON action array; Markdown files may wrap the array in a fenced JSON code block.

## Local history

- New Workers default to local history OFF. You can opt in during creation or later from Manage → Local snapshots.
- Existing Workers retain their previous history behavior until you change the toggle.
- When enabled, only previous instructions, knowledge and actions are saved: maximum 3 snapshots and 7 days.
- Restoring a snapshot restores content/actions only. It does not restore provider, model, origins, secrets or source code.
- Disabling history permanently deletes that Worker's local content snapshots and operation records. It does not affect deployed Cloudflare versions or remote KV data.
- Temporary source/transaction recovery is kept separately for at most 24 hours; an unfinished transaction is preserved until recovery.

## Moving projects to another computer

Project import still transfers the actual Worker project files. It intentionally resets local history to OFF and does not transfer the old computer's snapshots or operation timeline. Cloudflare deployment versions remain managed by Cloudflare.

## Validation

Run `npm test`. The v1.9.2 source suite passes 259 tests with 1 skipped. Optional browser/E2E scripts require an installed Playwright browser executable and should be run on the target Windows machine.
