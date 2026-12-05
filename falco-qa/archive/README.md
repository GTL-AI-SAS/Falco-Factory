# Archived Copilot QA evidence

This area is for historical records, not executable current QA packages.

- `falco-studio-copilot-pre-recreation/`: previously archived snapshot of the old deployment.
- `falco-studio-copilot-legacy-root/`: second inactive snapshot formerly located directly under `falco-qa/falco-studio-copilot/`, including its 12 historical reports. Preserved for provenance rather than deduplicated because the snapshots are not guaranteed identical.
- `reports/falco-studio-copilot-v2/`: 47 reports from earlier runs of the active revision, moved out of the live report directory.

Archived code, fixtures, JSON and recorded paths refer to their original locations and may not execute from this archive. In particular, legacy references in fingerprinted discovery data still refer to the former `falco-qa/falco-studio-copilot/` path; the corresponding snapshot now lives in `falco-studio-copilot-legacy-root/`.

The active package is still `../falco-studio-copilot-v2/`, selected by `../registry.json` under the exact Worker name `falco-studio-copilot`. New run reports are written to the active package's `reports/` folder. Do not run live tests against either archived snapshot.
