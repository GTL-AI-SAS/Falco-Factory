// Pinned from the supplied Falco Studio Copilot frontend-kit action export.
// Its exported worker/endpoint identity was not reused; this contract is adopted
// for the separately planned v2 integration target. This metadata never executes actions.
export const falcoActions = [
  {
    "id": "studio.navigate",
    "description": "Navigate Studio panels.",
    "parameters": {
      "view": {
        "type": "string",
        "enum": [
          "create",
          "manage",
          "connections"
        ]
      }
    },
    "requiresConfirmation": false,
    "resultFields": [
      "view"
    ]
  },
  {
    "id": "studio.connections.list",
    "description": "List verified Cloudflare connections.",
    "parameters": {},
    "requiresConfirmation": false,
    "resultFields": [
      "connectionCount",
      "profiles",
      "wranglerStatus"
    ]
  },
  {
    "id": "studio.connections.verify",
    "description": "Verify a connection and account.",
    "parameters": {
      "authProfile": {
        "type": "string",
        "maxLength": 64,
        "required": false
      },
      "accountId": {
        "type": "string",
        "minLength": 32,
        "maxLength": 32,
        "required": false
      }
    },
    "requiresConfirmation": false,
    "resultFields": [
      "authProfile",
      "accountId",
      "connected",
      "workersRead"
    ]
  },
  {
    "id": "studio.projects.list",
    "description": "List local Falco projects.",
    "parameters": {},
    "requiresConfirmation": false,
    "resultFields": [
      "projectCount",
      "projects"
    ]
  },
  {
    "id": "studio.project.inspect",
    "description": "Inspect one local project.",
    "parameters": {
      "folder": {
        "type": "string",
        "minLength": 3,
        "maxLength": 63
      }
    },
    "requiresConfirmation": false,
    "resultFields": [
      "workerName",
      "provider",
      "model",
      "knowledgeMode",
      "accountId"
    ]
  },
  {
    "id": "studio.workers.discover",
    "description": "Discover remote falco-* Workers.",
    "parameters": {
      "authProfile": {
        "type": "string",
        "maxLength": 64,
        "required": false
      },
      "accountId": {
        "type": "string",
        "minLength": 32,
        "maxLength": 32,
        "required": false
      }
    },
    "requiresConfirmation": false,
    "resultFields": [
      "accountId",
      "workerCount",
      "workerNames",
      "inventoryComplete"
    ]
  },
  {
    "id": "studio.worker.inspect",
    "description": "Inspect a remote falco-* Worker.",
    "parameters": {
      "authProfile": {
        "type": "string",
        "maxLength": 64,
        "required": false
      },
      "accountId": {
        "type": "string",
        "minLength": 32,
        "maxLength": 32,
        "required": false
      },
      "workerName": {
        "type": "string",
        "minLength": 7,
        "maxLength": 63
      }
    },
    "requiresConfirmation": false,
    "resultFields": [
      "workerName",
      "healthStatus",
      "runtimeVersion",
      "activeVersion",
      "endpoint",
      "bindingsSummary"
    ]
  },
  {
    "id": "studio.worker.load",
    "description": "Link a remote falco-* Worker locally.",
    "parameters": {
      "authProfile": {
        "type": "string",
        "maxLength": 64,
        "required": false
      },
      "accountId": {
        "type": "string",
        "minLength": 32,
        "maxLength": 32,
        "required": false
      },
      "workerName": {
        "type": "string",
        "minLength": 7,
        "maxLength": 63
      }
    },
    "requiresConfirmation": true,
    "resultFields": [
      "workerName",
      "folder",
      "status",
      "remoteResourcesChanged"
    ]
  },
  {
    "id": "studio.project.remote_state",
    "description": "Compare local and remote state.",
    "parameters": {
      "folder": {
        "type": "string",
        "minLength": 3,
        "maxLength": 63
      }
    },
    "requiresConfirmation": false,
    "resultFields": [
      "workerName",
      "status",
      "activeVersion",
      "changeSummary"
    ]
  },
  {
    "id": "studio.project.operations",
    "description": "Read local operation history.",
    "parameters": {
      "workerName": {
        "type": "string",
        "minLength": 7,
        "maxLength": 63
      }
    },
    "requiresConfirmation": false,
    "resultFields": [
      "workerName",
      "operationCount",
      "latestOperation",
      "latestStatus"
    ]
  },
  {
    "id": "studio.create.configure",
    "description": "Prefill Create fields; no deployment.",
    "parameters": {
      "workerName": {
        "type": "string",
        "minLength": 7,
        "maxLength": 63
      },
      "provider": {
        "type": "string",
        "enum": [
          "anthropic",
          "openai",
          "gemini"
        ]
      },
      "business": {
        "type": "string",
        "maxLength": 100,
        "required": false
      },
      "model": {
        "type": "string",
        "maxLength": 100,
        "required": false
      }
    },
    "requiresConfirmation": true,
    "resultFields": [
      "workerName",
      "provider",
      "businessRequired",
      "modelRequired",
      "providerKeyRequired",
      "configuredFields",
      "business",
      "model"
    ]
  },
  {
    "id": "studio.project.run_current",
    "description": "Run the current Create or Manage project.",
    "parameters": {
      "workerName": {
        "type": "string",
        "minLength": 7,
        "maxLength": 63
      },
      "mode": {
        "type": "string",
        "enum": [
          "generate",
          "deploy",
          "update"
        ]
      }
    },
    "requiresConfirmation": true,
    "resultFields": [
      "workerName",
      "status",
      "url",
      "accountId"
    ]
  },
  {
    "id": "studio.project.delete_local",
    "description": "Delete only a local project copy.",
    "parameters": {
      "workerName": {
        "type": "string",
        "minLength": 7,
        "maxLength": 63
      },
      "acknowledge": {
        "type": "string",
        "enum": [
          "DELETE LOCAL COPY"
        ]
      }
    },
    "requiresConfirmation": true,
    "resultFields": [
      "workerName",
      "localDeleted",
      "cloudflareWorkerRetained"
    ]
  },
  {
    "id": "studio.test_lab.start",
    "description": "Start an isolated Test Lab Preview.",
    "parameters": {
      "folder": {
        "type": "string",
        "minLength": 3,
        "maxLength": 63
      },
      "acknowledge": {
        "type": "string",
        "enum": [
          "START ISOLATED TEST"
        ]
      }
    },
    "requiresConfirmation": true,
    "resultFields": [
      "workerName",
      "previewName",
      "state",
      "previewUrl"
    ]
  }
];
