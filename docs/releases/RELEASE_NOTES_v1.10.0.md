# Falco Factory v1.10.0 — Shared content budget

Instructions and knowledge now share 256,000 UTF-8 bytes in Embedded mode or 1,000,000 bytes for the serialized active KV envelope (including the revision hash and JSON overhead). Actions have a separate 4,800-byte normalized binding cap and up to 32 definitions. The editor/file transport accepts up to 64,000 bytes of formatted action JSON; only the normalized manifest counts against the binding.

Create and Manage display dynamically available per-field capacity, shared and action usage, an 80% warning, and a rough custom prompt token estimate. Token warnings start at 8,000 and escalate at 16,000; they are advisory, not a model-specific token count. The provider may reject requests exceeding its actual context window. No model context limit is inferred from its name.

CLI, generation, project edits, imports, KV publication and Worker runtime enforce the shared limits. The local API accepts bounded JSON up to 4 MB to accommodate the larger editors and JSON encoding. Wrangler dry-run preflight checks the uncompressed Total Upload size against Cloudflare's 64 MiB ceiling before real Factory deploys and staged uploads. Mocked deployment runners bypass this external build; the preflight function has independent tests. Test Lab retains its isolated preview and the same action contract.

Existing Workers need a verified live v1.10.0 runtime before publishing KV values exceeding the old 24/96 KB individual limits. In Manage, use Upgrade runtime first. This deliberately avoids publishing oversized content to an old runtime. Native Worker rollback is blocked while locally known KV content exceeds the legacy limits; reduce/restore KV first. Cloudflare's remote rollback versions and KV history are not deleted. Older front-end kits keep their old action limits until re-exported.

The 256 KB and 1 MB limits are Falco operational caps, not Cloudflare platform capacity. The 4.8 KB limit leaves headroom under Cloudflare's 5 KB per-variable cap. Storing more context increases provider input costs and latency; retrieval-based knowledge is a separate future feature.

Platform documentation: https://developers.cloudflare.com/workers/platform/limits/ and https://developers.cloudflare.com/workers/wrangler/commands/workers/.
