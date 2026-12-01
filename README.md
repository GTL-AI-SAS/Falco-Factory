# Falco Factory v1.10.1

# Falco Factory v1.10.1 patch

Storage threshold audio cues, provider-calculated token usage, a four-part token composition graph, model input-limit meter, and Create Action manifest header alignment.

**Baseline:** v1.10.0 Shared Storage Budget patch.

See [INSTALL.md](INSTALL.md) for the check-first installation procedure and token measurement behavior.


## v1.10.1 — Audio thresholds and token context visualization

Distinct audio cues mark 80% and 100% shared storage usage and 80% and 100% of the model's maximum input limit. Token usage is provider-measured after editing pauses (or on demand) and visualized against the maximum input limit when provider metadata is available. The previous arbitrary 8k/16k token warning bands have been removed. See [release notes](docs/releases/RELEASE_NOTES_v1.10.1.md).
