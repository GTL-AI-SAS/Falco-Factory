# Example Workspace starter

A neutral starter project for Falco Factory. It demonstrates a knowledgebase, concise assistant instructions, and four registered API action patterns:

| Action | HTTP pattern | Safety |
|---|---|---|
| `api.records.get` | GET | Read-only; no confirmation |
| `api.tickets.create` | POST | Explicit confirmation and idempotency |
| `api.tickets.update` | PATCH | Explicit confirmation and idempotency |
| `api.records.archive` | DELETE-style archive | Explicit confirmation; archive only, no permanent deletion |

The manifest contains no URLs, credentials, executable code, or arbitrary endpoint parameters. The website integration must register handlers that call its own trusted API client. See `frontend-kit-template/integration/api-actions.example.js`.
