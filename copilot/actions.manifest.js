// Canonical 16-action contract: original Studio actions plus local semantic UI navigation.
// Metadata only: Studio validates this contract before any registered handler executes.
export const falcoActions = [
  {
    "id": "studio.navigate",
    "description": "Cambiar vista Create/Manage/Connections.",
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
    "id": "studio.ui.navigate_to",
    "description": "Localizar y desplazar Studio a una sección.",
    "parameters": {
      "target": {
        "type": "string",
        "minLength": 1,
        "maxLength": 120
      },
      "scope": {
        "type": "string",
        "maxLength": 80,
        "required": false
      },
      "expand": {
        "type": "boolean",
        "required": false
      }
    },
    "requiresConfirmation": false,
    "resultFields": [
      "label",
      "view",
      "navigationStatus",
      "expanded"
    ]
  },
  {
    "id": "studio.connections.list",
    "description": "Listar perfiles Wrangler.",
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
    "description": "Verificar conexión y lectura de Workers.",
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
    "description": "Listar proyectos locales.",
    "parameters": {},
    "requiresConfirmation": false,
    "resultFields": [
      "projectCount",
      "projects"
    ]
  },
  {
    "id": "studio.project.inspect",
    "description": "Leer metadatos de un proyecto local.",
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
    "id": "studio.project.open",
    "description": "Abrir un proyecto local en Gestionar.",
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
      "folder"
    ]
  },
  {
    "id": "studio.workers.discover",
    "description": "Buscar Workers falco-* en una cuenta.",
    "parameters": {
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
    "description": "Inspeccionar Worker sin secretos.",
    "parameters": {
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
      "healthHttpStatus",
      "healthBodyStatus",
      "runtimeVersion",
      "activeVersion",
      "endpoint",
      "bindingsSummary"
    ]
  },
  {
    "id": "studio.worker.load",
    "description": "Vincular localmente; no modifica Cloudflare.",
    "parameters": {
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
    "description": "Comparar estado remoto/local.",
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
    "description": "Consultar historial local.",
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
    "description": "Completar formulario Crear; no genera ni despliega.",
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
    "description": "Generar, desplegar o actualizar proyecto.",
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
    "description": "Eliminar copia local; conserva Worker remoto.",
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
    "description": "Iniciar Preview aislada; puede usar cuota.",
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
