# Factory 1.12.31 runtime compatibility source

These two provider modules are retained verbatim from the official Factory 1.12.31 runtime:

- `src/providers/orchestrator.mjs` — SHA-256 `dc6a3d856e4d2dd612ca21d8e979ffbc24171ac7539aca488bfc5732e264b644`
- `src/providers/shared.mjs` — SHA-256 `f972a3006469090dfbd1ae18019fcb709a8901f739d0d03d3e200d967ace26b8`

They are not active runtime templates. Remote project recovery uses them only to recognize the exact reviewed 1.12.31 source fingerprint. A matching project is reconstructed with the current official template and explicitly marked as requiring a local runtime-source upgrade before its next deployment. Unknown or modified source remains blocked.

Do not edit these files. If the historical profile must change, add a separately named, reviewed compatibility profile and tests for its exact hashes.
