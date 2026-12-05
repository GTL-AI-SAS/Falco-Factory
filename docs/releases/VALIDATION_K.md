# Release K validation — Factory 1.12.7

## Source checks

- User-provided `ACTIONS(4).json` parses successfully and contains 14 actions.
- `ACTIONS(4).json` is byte-for-byte identical to the earlier `ACTIONS(3).json` (SHA-256 `a41b51f0c77cc01c0b98032767ab5fe64a18ba23a287590df6bf2e7b9ebdbd92`).
- Factory canonical manifest was aligned to the user-designated file; generated snapshots and QA package were synchronized.
- `npm run falco:check-actions`: PASS, 14 actions synchronized.
- `node falco-qa/cli.mjs validate --worker falco-studio-copilot`: PASS; 14 actions, 18 use cases, no uncovered actions. Existing product-review/draft warnings remain intentionally visible.
- `node --check` passed for changed JavaScript modules and tests.

## Automated tests

- Focused regression set: **98 passed, 0 failed**.
- `npm test`: **516 passed, 0 failed, 1 skipped**.
- `npm run check`: **PASS**. Includes the full test suite, action-manifest check, QA validation, contract suite (**18/18**), handler suite (**7/7**), simulation suite (**18/18**), and both Examples library checks (**90 examples each**).
- `npm run falco:qa:browser:v2`: **not validated**. All **10 browser tests were skipped** because Playwright is not installed in this host project. The command intentionally exits nonzero rather than treating an all-skipped browser suite as a pass. Install dependencies and a supported browser binary, then rerun.

## Packaging

- `npm run release`: PASS.
- Output: `GTL_AI_Falco_Factory_v1.12.7.zip` (544 entries).
- Package, lockfile and canonical Factory version all report `1.12.7`.
- Packaged `copilot/ACTIONS.json`, `copilot/ACTIONS_MANIFEST.json`, and QA action snapshot match the user-designated 14-action file.
- The existing Windows launcher binary was retained from the v1.12.6 baseline; this Linux environment did not rebuild or validate the native Windows launcher. The Studio UI version is served dynamically from the canonical `VERSION` constant.

## Live operations

No Cloudflare Worker was deployed, updated, loaded, deleted or modified while preparing or validating this source release. The current deployed Copilot must be retested with the patched local Studio; no live result is claimed here.
