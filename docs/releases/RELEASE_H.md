# Release H — Falco Factory 1.12.4

## Wrangler configuration recovery fix

Release G diagnostics exposed two configuration-schema defects in remote project rehydration:

- Cloudflare Workers Settings API placement unions can return targeted placement as `{ region }`, `{ hostname }`, or `{ host }`. The recovered Wrangler v4 config requires `mode: "targeted"` for those targeted shapes. Factory now normalizes the API union and strips API-only analysis metadata. Smart placement remains `{ mode: "smart" }`. Ambiguous or unsupported placement shapes fail closed before local files are changed.
- Cloudflare may return `usage_model`, but Wrangler v4 no longer accepts it as a configuration field and Cloudflare documents that it has no effect. Factory now omits it.

The same normalization runs during both initial remote reconstruction and subsequent Manage → Load Worker refresh, repairing projects recovered by earlier releases. No Cloudflare writes are performed by refresh.

## Validation

Added regression coverage for smart placement, targeted region/hostname/host/target placement, invalid/ambiguous values, recovery, refresh migration, and removal of `usage_model`.

No live Worker deployment is performed by this release build.
