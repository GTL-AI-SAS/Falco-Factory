# Falco Factory v1.9.2

**Text-file imports and optional, bounded local history**

## Import text files into editors

Create and Manage now provide import controls for all three editable text areas:

- Assistant instructions
- FAQ and knowledge base
- Actions manifest

The controls accept `.txt` and `.md`. Text is decoded as strict UTF-8 and inserted directly into the selected editor. The import replaces that editor's current contents; it does not append. Knowledge imports respect the active Embedded/KV size limits. Actions imports are validated against the existing closed JSON action contract before the editor is changed. Markdown Actions files may contain a fenced JSON block; Falco extracts and validates that block.

## Optional local content history

Local history is an opt-in, per-Worker setting. New Workers default to OFF. Existing Workers without an explicit setting preserve their previous history behavior so an upgrade does not silently disable an existing user's history.

When enabled, Falco stores only the previous editable content:

- Instructions
- FAQ/knowledge
- Actions manifest

Retention is strict: at most 3 content snapshots, each no older than 7 days. The oldest snapshot is pruned when the count limit is exceeded. Expiry and pruning run when Studio opens/refreshes projects, when history is viewed, and before a new snapshot is written.

Local history no longer stores a full Worker configuration. Restoring a snapshot restores only instructions, knowledge and actions. Provider/model settings, origins, bindings, secrets and source code are not included. Cloudflare deployment rollback remains separate and is not disabled by this setting.

The same toggle controls the redacted local operation timeline. It stores at most 10 entries per Worker for 3 days. Raw user prompts, provider responses, credentials and arbitrary error text are not persisted.

Disabling history deletes that Worker's local content snapshots and operation records. It does not delete the Worker, actual instructions, knowledge, actions, Cloudflare deployment versions or remote KV data.

## Temporary recovery copies

Transactional and source-level safety copies are no longer mixed with user-visible history. They live in `.falco-recovery`, are limited to the latest recovery bundle for up to 24 hours, and are pruned on Studio startup/project refresh and before another recovery bundle is created. A pending interrupted transaction is never pruned until it has been recovered.

Legacy `.falco-history` content snapshots are migrated to the new content-only format for existing projects with history enabled. Older than 7-day snapshots and excess entries are removed. Legacy source backups are moved into the short-lived recovery area and pruned.

## Portability

Worker project files remain portable through the existing project import/export workflow. Local history is intentionally not transferred to another Studio installation. Cloudflare deployment versions remain available through Cloudflare's own version history.

## Validation

- `npm test`: **259 passed, 0 failed, 1 skipped** (260 tests total).
- Added tests for all six import controls, strict UTF-8/action validation wiring, history opt-in, content-only snapshot shape, 3-snapshot cap, 7-day expiry, history deletion and operation-log suppression.
- No Cloudflare Worker was deployed or modified by this local Factory patch.
