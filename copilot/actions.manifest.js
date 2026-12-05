// Canonical 14-action contract matching the user-approved Copilot Actions file.
// Metadata only: Studio validates this contract before any registered handler executes.
export const falcoActions = [
  {
    "id": "studio.navigate",
    "description": "Abrir Crear, Gestionar o Conexiones en Studio.",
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
    "description": "Listar perfiles Wrangler sin revelar credenciales.",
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
    "description": "Comprobar conexión y permiso de lectura en una cuenta.",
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
    "description": "Listar los proyectos Falco guardados localmente.",
    "parameters": {},
    "requiresConfirmation": false,
    "resultFields": [
      "projectCount",
      "projects"
    ]
  },
  {
    "id": "studio.project.inspect",
    "description": "Consultar metadatos de un proyecto local.",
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
    "description": "Buscar Workers falco-* dentro de una cuenta Cloudflare concreta.",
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
    "description": "Consultar salud, versión, endpoint y tipos de bindings de un Worker remoto; nunca sus secretos.",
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
    "description": "Vincular localmente un Worker remoto verificado; no modifica Cloudflare.",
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
    "description": "Comparar el estado remoto con la referencia local.",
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
    "description": "Consultar el resumen del historial local de operaciones de un Worker.",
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
    "description": "Completar campos del formulario Crear; no genera archivos ni despliega.",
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
    "description": "Generar localmente, desplegar o publicar cambios del proyecto abierto, según el modo.",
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
    "description": "Eliminar solo la copia local del proyecto; conserva el Worker remoto.",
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
    "description": "Iniciar una vista previa aislada de Test Lab; puede consumir cuota del proveedor.",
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
