# ENTREGA OBLIGATORIA PARA EL AGENTE INTEGRADOR — FALCO

> **ESTE ARCHIVO ES PARTE DEL CONTRATO DE ENTREGA.** El chatbot no se considera integrado si la web funciona solo mediante un comando manual o si el agente entrega un `index.html` que el cliente debe abrir con doble clic usando `file://`.

## Debes entregar un `.cmd` funcional en la RAÍZ de la web FINAL

**Nombre obligatorio: `ABRIR_DEMO.cmd`** (no solamente dentro del ZIP de Falco).

Su comportamiento al hacer doble clic en Windows debe ser:

1. Ubicar automáticamente la raíz del proyecto con `cd /d "%~dp0"` (sin rutas absolutas del desarrollador).
2. Comprobar dependencias necesarias; mostrar errores claros si faltan.
3. Iniciar el servidor de desarrollo local de **la web final integrada**, no únicamente la demo de Falco, en `http://localhost:3000/`.
4. Abrir esa URL en el navegador predeterminado.
5. Mantener el servidor activo hasta que la persona cierre la consola o pulse Ctrl+C.
6. Funcionar desde una carpeta extraída del ZIP, incluso si la ruta tiene espacios.

### Si la web es HTML/CSS/JS estático

**NO hay que inventar el launcher:** copia los dos archivos que ya incluimos:

```text
DEL ZIP DE FALCO                           A LA RAÍZ DE LA WEB FINAL
integration/ABRIR_DEMO.cmd                  ABRIR_DEMO.cmd
integration/tools/falco-static-server.mjs   tools/falco-static-server.mjs
```

El `.cmd` inicia un servidor HTTP solo local, sin paquetes npm ni Python, con Node.js 20+.
El `index.html` **de la web final** debe estar junto a `ABRIR_DEMO.cmd`.

### Si la web usa React, Vite, Next.js u otro framework

Debes **crear/adaptar `ABRIR_DEMO.cmd` en la raíz del proyecto** para iniciar su servidor de desarrollo real en el puerto 3000 y abrir `http://localhost:3000/`.

- Por ejemplo, con Vite: ejecutar su `npm run dev -- --host localhost --port 3000 --strictPort` si ese script existe; resolver las dependencias de manera segura.
- Para Next.js u otro framework, utilizar sus comandos y flags reales. No copiar ciegamente el servidor estático, porque no compila ni ejecuta el framework.
- Si el framework no puede utilizar el puerto 3000, coordinar la adición del origen exacto (incluido el puerto) en Falco Factory **antes de dar la integración por terminada**.

## CORS y hosting: lo que NO puedes hacer

- **PROHIBIDO usar `file://`** para probar un widget que hace `fetch('/chat')` en Cloudflare; los navegadores suelen mandar `Origin: null` y el Worker responde 403.
- **PROHIBIDO habilitar `Origin: null`, `Access-Control-Allow-Origin: *`, desactivar seguridad del navegador o introducir una API key del proveedor en el frontend.**
- Lee `ALLOWED_ORIGINS.json`: `http://localhost:3000` debe figurar si quieres que funcione durante el desarrollo. Si falta, solicita configurarlo en Falco Factory → Manage Existing → Allowed website origins → Save & Deploy Changes.
- En **GitHub Pages o Cloudflare Pages**, el hosting sirve la web por HTTPS sin necesitar `.cmd` en producción. Se debe autorizar el origen HTTPS real del sitio, **no** una ruta de repositorio ni el nombre de un proyecto.
- El `.cmd` es solo para ejecución local en Windows. No es requisito para que GitHub Pages o Cloudflare Pages funcionen.

## Acciones opcionales y API integrations

Lee `ACTIONS_MANIFEST.json` y `ACTION_INTEGRATION_GUIDE.md`. Las acciones son propuestas declaradas, no ejecución automática. El ejemplo genérico `integration/api-actions.example.js` muestra cómo conectar GET de solo lectura y escrituras POST/PATCH/archive mediante métodos fijos del API client confiable de la web. Registra únicamente handlers explícitos, requiere confirmación para escrituras, utiliza idempotency keys y devuelve solo los campos públicos declarados. Nunca aceptes URLs, métodos, headers, credenciales ni código arbitrario desde el modelo.

## Pruebas OBLIGATORIAS antes de entregar

- [ ] Entregué `ABRIR_DEMO.cmd` en la raíz de **la web terminada**.
- [ ] Probé doble clic en Windows o, si no dispongo de Windows, ejecuté y comprobé el servidor + revisé el `.cmd` e indiqué la limitación.
- [ ] `http://localhost:3000/` muestra la página final completa (no una demo aislada).
- [ ] Falco abre, envía una pregunta y muestra una respuesta real del Worker.
- [ ] Verifiqué en la pestaña Network/Red que `OPTIONS /chat` no falla por CORS y que `POST /chat` funciona.
- [ ] Confirmé que el `Origin` de desarrollo está listado en `ALLOWED_ORIGINS.json`, o señalé que el usuario debe actualizar el Worker.
- [ ] Probé las acciones UI y API registradas, incluida la confirmación de escrituras y el manejo de errores, sin perder el chat cuando debe persistir.
- [ ] Documenté en el README final: «Para abrir la demo, doble clic en `ABRIR_DEMO.cmd`. Mantén la consola abierta».
- [ ] No inserté secretos en archivos públicos ni modifiqué CORS para permitir `null`.

**CRITERIO DE RECHAZO:** entregar solamente `index.html` + Falco y afirmar que está probado sin una URL `http://localhost:3000` o HTTPS autorizada no cumple el contrato.


## Falco v1.2 — Diagnóstico seguro de errores

`/chat` puede devolver `{ "error": "provider_model_not_found", "message": "...", "providerStatus": 404, "requestId": "UUID", "retryable": false }` con estado HTTP no 2xx. **Nunca renderices cuerpos de error crudos del proveedor ni claves de API.** El frontend puede mostrar el `requestId` y `providerStatus` para soporte técnico; usa `textContent` y evita insertar HTML no confiable. El código de error permite distinguir modelo inexistente, clave rechazada, límite gratuito, timeout, JSON inválido y bloqueo de seguridad. Cuando `retryable` es false no repitas automáticamente la petición; no malgastes cuota de Gemini. Las acciones solamente pueden ejecutarse cuando `/chat` devuelve una respuesta exitosa, válida y verificada por `action-controller.js`.


## Descubrimiento obligatorio de casos de uso — ANTES DE PROGRAMAR

**Lee y ejecuta `USE_CASE_DISCOVERY_AGENT.md` antes de implementar código.** Esta fase es separada y de solo lectura. Si el entorno permite subagentes, delega el archivo a un agente dedicado de Descubrimiento de Casos de Uso. Si no permite subagentes, realiza esa misma fase como un paso separado, sin modificar código.

El agente debe descubrir objetivos reales de usuario a partir del producto, requisitos, Instructions, Knowledge, manifiesto Actions, handlers, APIs confiables y flujos existentes. No basta con convertir cada Action en un caso de uso: debe identificar tareas completas, combinar capacidades en workflows conceptuales, registrar ramas, ambigüedades, recuperación, seguridad y capacidades faltantes.

Entregables obligatorios en `falco-qa/<worker>/discovery/`:

- `discovery-catalog.json`: objetivos de usuario clasificados como `supported`, `proposed` o `unsupported`, con evidencia, confianza y estado de revisión.
- `capability-gaps.json`: acciones, handlers, APIs, permisos, reglas de negocio o decisiones de producto faltantes.
- `discovery-notes.md`: hallazgos, supuestos explícitos, límites y decisiones pendientes.
- `product-spec.json`: taxonomía, alcance recomendado, prioridades, límites de producto e iniciativas; todas las recomendaciones quedan pendientes de aprobación humana.

Cada registro debe clasificarse como `user_journey`, `supporting_capability`, `cross_cutting_requirement` o `negative_scenario`, y mapearse a una disposición recomendada (`copilot_core`, `ui_assisted`, `defer`, `out_of_scope`) y prioridad P0–P3. Todo candidato nuevo comienza como `draft`. El agente de descubrimiento no puede aprobar sus propios hallazgos. **Pausa y presenta el catálogo al usuario/responsable de producto para revisión antes de programar.** Implementa únicamente el alcance aprobado. Si la tarea tiene autorización explícita para avanzar sin una ronda de revisión, limita la implementación a objetivos `supported` respaldados por evidencia y deja los `proposed` como borradores. Nunca inventes requisitos ni amplíes el alcance silenciosamente.

El agente integrador recibe los objetivos aprobados y los mapea a acciones/handlers reales. El agente QA genera las pruebas ejecutables a partir de esos objetivos aprobados y de los contratos implementados. Son responsabilidades separadas aunque las ejecute el mismo agente.

## Infraestructura QA obligatoria por cada Falco

El ZIP exportado incluye `falco-qa/`. Debes conservar esa carpeta en el repositorio de la web final. Contiene la especificación del Worker, el snapshot del manifest, los casos de uso iniciales, cobertura de acciones, fixtures y pruebas deterministas.

Los casos derivados del manifest son `draft`: no son requisitos aprobados. Debes revisar las instrucciones/conocimiento disponibles, los handlers y los contratos del host; convertir capacidades atómicas en objetivos reales de usuario; definir workflows multi-paso, ramas, estados intermedios/finales, confirmaciones y recuperación. No inventes capacidades ni marques casos como aprobados sin pruebas.

Comandos explícitos, desde la raíz del sitio:

```bash
node falco-qa/cli.mjs list
node falco-qa/cli.mjs validate --worker falco-nombre
node falco-qa/cli.mjs contract --worker falco-nombre
node falco-qa/cli.mjs simulate --worker falco-nombre
node falco-qa/cli.mjs browser --worker falco-nombre
```

Los tests de contrato y simulación no llaman modelos. Los E2E usan `/chat` y APIs mock por defecto. Las evaluaciones live están separadas y nunca deben ejecutarse automáticamente: requieren target staging/aislado, suite, presupuesto obligatorio, `--confirm-live` y escribir el nombre exacto del Worker en terminal interactiva. Nunca agregues live QA a `npm test`, build o deploy.


## Factory qualification delivery (mandatory)

Create and deliver a reviewed `TESTS.json` for this Falco using [QUALIFICATION_TESTS_GUIDE.md](QUALIFICATION_TESTS_GUIDE.md), `QUALIFICATION_TESTS.schema.json` and `TESTS.example.json`. This is separate from the portable QA suite. Derive tests from approved use cases and the exact action manifest; include positive, cancellation, negative and manual evidence cases. Do not ship the example as approved evidence or invent capabilities.
