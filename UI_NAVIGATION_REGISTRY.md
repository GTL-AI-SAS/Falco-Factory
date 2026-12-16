# Studio semantic navigation registry

The local UI declares destinations with `data-falco-anchor`, `data-falco-nav-label`, `data-falco-nav-aliases` and optional `data-falco-nav-fallback` attributes in `ui/index.html`.

| Anchor | Canonical label | Important aliases / fallback |
|---|---|---|
| `cloudflare-connections` | Cloudflare connections workspace | Connections, Conexiones |
| `connection-manager` | Cloudflare connections | Connection manager, Wrangler profiles |
| `new-cloudflare-connection` | New connection | Add connection, Authenticate Cloudflare |
| `create-workspace` | Create a Falco | Create, New Falco |
| `create-identity-target` | Identity & deployment target | Worker name, Account target |
| `create-ai-reliability` | AI models & reliability | Provider settings, Model configuration |
| `create-agent-knowledge` | Agent behavior & knowledge | Instructions, Knowledge |
| `create-actions-client` | Actions & client experience | Client actions, Actions manifest |
| `create-examples-library` | Examples library | Behavioral examples, Examples JSON |
| `create-telemetry-configuration` | Observability configuration | Telemetry settings |
| `create-review-build` | Review & next step | Review and build, Generate Falco |
| `manage-workspace` | Manage Workers | Manage, Workers |
| `manage-project-selection` | Linked project | Select project, Choose a Falco |
| `manage-editor` | Configure this Falco | Edit Falco; fallback: `manageProjectPanel` |
| `manage-identity-target` | Identity & deployment target | Deployment identity; fallback: `manageProjectPanel` |
| `manage-ai-reliability` | AI models & reliability | Provider settings; fallback: `manageProjectPanel` |
| `provider-cost-controls` | Provider & cost controls | Provider configuration; fallback: `manageProjectPanel` |
| `fallback-provider-settings` | Fallback AI provider | Secondary provider; fallback: `manageProjectPanel` |
| `advanced-failover-chain` | Advanced ordered failover chain | Fallback chain; fallback: `manageProjectPanel` |
| `manage-telemetry-configuration` | Observability configuration | Telemetry configuration; fallback: `manageProjectPanel` |
| `manage-agent-knowledge` | Agent behavior & knowledge | Instructions, Knowledge; fallback: `manageProjectPanel` |
| `manage-actions-client` | Actions & client experience | Client actions; fallback: `manageProjectPanel` |
| `manage-examples-library` | Examples library | Examples JSON; fallback: `manageProjectPanel` |
| `manage-review-apply` | Review & apply changes | Publish changes; fallback: `manageProjectPanel` |
| `operations-history` | Releases, backups & operations | Releases, Backups, Deployment history |
| `quality-observability` | Quality & Observability | Qualification; fallback: `manageProjectPanel` |
| `production-qualification` | Production Qualification | Technical qualification, Technical gate; fallback: `manageProjectPanel` |
| `live-test-operations` | LIVE TEST OPERATIONS | Live AI tests; fallback chain: `qualificationGroup` → `manageProjectPanel` |
| `telemetry-explorer` | Telemetry Explorer | Logs, Provider activity; fallback: `manageProjectPanel` |
| `live-qualification-diagnostics` | Structured diagnostic events | Live test logs, Event journal |
| `qualification-runner-output` | Runner output and process diagnostics | Runner logs, TAP output |
| `authentication-permissions` | Authentication & permissions | Wrangler permissions |
| `selected-worker-summary` | Selected Worker | Worker identity, Worker summary |
| `cloudflare-worker-details` | Cloudflare Worker details | Deployment details, Runtime bindings |
| `local-snapshots` | Local snapshots | Backups, Snapshots |
| `worker-live-links` | Live health | Worker health, Health endpoint |
| `worker-test-chat` | Test chat | Chat preview |
| `knowledge-backups-history` | Knowledge, backups & history | KV backups, Rollback history |
| `test-lab` | Falco Test Lab | Preview playground; fallback: `manageProjectPanel` |
| `cloud-worker-catalog` | Cloudflare Worker catalog | Remote Workers, Worker inventory |

## Resolution rules

1. Prefer exact registered anchor, canonical label or alias.
2. Match accessible headings and semantic regions when no registered anchor matches.
3. Use `scope` to filter repeated titles; otherwise ask when top matches are ambiguous.
4. Switch the owning workspace using Studio's existing `switchMode` function before resolving visibility.
5. If a target is conditionally hidden, use only its declared fallback chain and explain the condition.
6. Expand a collapsed `<details>` panel only when the model passes `expand: true` based on an explicit user request.
7. Scroll the nearest scrollable ancestor when one exists; otherwise scroll the document. Briefly highlight the destination without stealing focus from the Copilot composer.
8. Never interpret user text as a CSS selector, JavaScript, HTML, URL or arbitrary click instruction.
