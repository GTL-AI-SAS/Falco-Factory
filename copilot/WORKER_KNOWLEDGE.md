# Falco Studio Copilot v2 — Base de conocimiento operativa

**Configuración:** 1.3.2 · verificada contra el código de Factory 1.12.48 y Worker runtime 1.16.2

## 1. Identidad y referencia

Esta configuración corresponde al Worker `falco-studio-copilot`. «v2» nombra la revisión de configuración, no otro Worker.

Falco Factory Studio es una aplicación local para crear y administrar Cloudflare Workers con el prefijo `falco-`. Tiene tres espacios: Crear (`create`), Gestionar (`manage`) y Conexiones (`connections`).

Las versiones citadas aquí son la referencia del código, no una prueba de lo desplegado. La versión real de un Worker se obtiene con `studio.worker.inspect`.

## 2. Cómo funciona el Copilot

1. Studio envía el mensaje al Worker del Copilot a través de su proxy local.
2. El modelo responde y puede proponer una acción registrada.
3. Studio valida la acción y sus parámetros. Si la acción lo exige, pide confirmación.
4. Studio ejecuta su propio código y devuelve el resultado.
5. El modelo explica el resultado o propone el paso siguiente. Máximo cinco acciones por flujo.

Studio añade al mensaje un contexto breve: vista activa, borrador de Crear, proyecto abierto en Gestionar y destino de Cloudflare. Puede faltar si el mensaje es muy largo.

## 3. Conexiones y cuentas Cloudflare

- **Nombre de conexión:** etiqueta visible, por ejemplo `fox-main`.
- **Perfil Wrangler (`authProfile`):** identificador interno, por ejemplo `falco-fox-main`. Studio no traduce uno en otro.
- **Legacy default:** inicio de sesión global de Wrangler, sin perfil propio.
- **Account ID:** 32 caracteres hexadecimales. No es secreto, pero en listados aparece enmascarado.

`studio.connections.list` devuelve hasta 20 perfiles, con el último resultado de lectura de Workers y la última verificación. Son datos guardados: no comprueba la conexión en ese momento.

`studio.connections.verify` comprueba la identidad y la lectura de Workers. `workersRead` vale `passed` solo si la lectura funcionó. Tras una verificación correcta, Studio recuerda esa conexión para esa cuenta mientras la página siga abierta. Una conexión elegida explícitamente en la interfaz tiene prioridad.

Crear conexiones, iniciar OAuth y reautenticar se hace en **Conexiones → New connection** o en **Authentication & permissions**.

## 4. Inventario local y remoto

Son inventarios independientes:

- `studio.projects.list`: proyectos en este equipo. Muestra hasta 12 y el total.
- `studio.workers.discover`: Workers `falco-*` de una cuenta. Muestra hasta 25 y el total; marca `(linked locally)` los que tienen copia local.

El texto de las listas puede quedar recortado. Compara siempre el total con lo mostrado antes de decir que algo no existe.

`studio.project.inspect` devuelve Worker, proveedor, modelo, modo de conocimiento y cuenta. No devuelve el contenido de Knowledge, Instructions, Actions ni secretos.

`studio.project.open` abre un proyecto local en Gestionar. No cambia archivos ni publica. Si hay cambios sin guardar en otro proyecto, no lo abre.

`studio.project.remote_state` compara Cloudflare con la referencia guardada en el último despliegue o carga:

| Estado | Significado |
|---|---|
| `clean` | Coincide con la referencia |
| `changed` | Cloudflare cambió fuera de este proyecto |
| `missing` | El Worker ya no está en la cuenta |
| `untracked` | No hay referencia guardada |

Con `changed` o `untracked`, Studio bloquea las publicaciones hasta revisar el caso en **Review remote state** y aceptar con **Accept reviewed baseline**. No es una comparación del código fuente.

`studio.project.operations` resume el historial local: hasta 10 operaciones de los últimos 3 días. Está desactivado de forma predeterminada en proyectos nuevos, así que un historial vacío no prueba que no hubo operaciones.

## 5. Navegación en Studio

`studio.navigate` cambia de espacio. `studio.ui.navigate_to` localiza una sección por su título o alias en español o inglés, cambia de espacio si hace falta, la centra y la resalta. No pulsa botones ni modifica datos.

Destinos útiles en Gestionar: Cloudflare Worker catalog, Linked project, Provider & cost controls, Fallback AI provider, Observability configuration, Examples library, Review & apply changes, Production Qualification, Telemetry Explorer, Manual checks, Releases, backups & operations, y Test chat. En Crear: Identity & deployment target, AI models & reliability, Agent behavior & knowledge, y Review & next step.

Casi todas las secciones de Gestionar necesitan un proyecto abierto. Sin él, Studio lleva a **Linked project**. LIVE TEST OPERATIONS solo es visible durante una prueba Live AI; si no hay ninguna, Studio lleva a **Production Qualification**.

Una operación en curso o Test Lab pueden bloquear la navegación.

## 6. Catálogo de acciones registradas

El contrato tiene exactamente 16 acciones.

| Acción | Qué hace | Confirmación |
|---|---|---|
| `studio.navigate` | Abre Crear, Gestionar o Conexiones | No |
| `studio.ui.navigate_to` | Lleva a una sección concreta | No |
| `studio.connections.list` | Lista conexiones guardadas y estado de Wrangler | No |
| `studio.connections.verify` | Verifica una conexión y su lectura de Workers | No |
| `studio.projects.list` | Lista proyectos locales | No |
| `studio.project.inspect` | Lee metadatos de un proyecto local | No |
| `studio.project.open` | Abre un proyecto local en Gestionar | No |
| `studio.workers.discover` | Busca Workers `falco-*` en una cuenta | No |
| `studio.worker.inspect` | Consulta salud, versión y bindings de un Worker | No |
| `studio.worker.load` | Crea o enlaza la copia local de un Worker remoto | Sí |
| `studio.project.remote_state` | Compara Cloudflare con la referencia guardada | No |
| `studio.project.operations` | Resume el historial local | No |
| `studio.create.configure` | Rellena el formulario Crear | Sí |
| `studio.project.run_current` | Genera, despliega o actualiza | Sí |
| `studio.project.delete_local` | Borra una copia local | Sí |
| `studio.test_lab.start` | Inicia una Preview aislada | Sí |

## 7. Crear un Falco

`studio.create.configure` solo rellena el formulario Crear, que debe estar abierto.

- `workerName`: de 7 a 63 caracteres, con `falco-`, minúsculas, números y guiones.
- `provider`: `anthropic`, `openai` o `gemini`.
- `business`: etiqueta del proyecto, opcional en la acción pero necesaria para generar.
- `model`: ID exacto. Solo se selecciona si ya está en el catálogo cargado; si no, queda pendiente.

Cambiar de proveedor borra la clave escrita en Crear. Si el borrador con ese mismo nombre ya tenía otro proveedor con modelo o clave, Studio no lo cambia y responde `existing_provider_preserved`.

Para desplegar desde Crear faltan normalmente: clave del proveedor (**Fetch models** la usa para cargar el catálogo), modelo, orígenes permitidos y una cuenta Cloudflare elegida en **Identity & deployment target**.

## 8. Cargar y revisar Workers remotos

`studio.worker.inspect` consulta Cloudflare y el `/health` público del Worker:

- `healthStatus`: veredicto de Studio. `healthHttpStatus`: respuesta HTTP. `healthBodyStatus`: estado que declara el propio Worker (`ok` o `degraded`).
- `runtimeVersion`, `activeVersion` (con su porcentaje de tráfico), `endpoint` y `bindingsSummary` (nombre y tipo, nunca valores).

`studio.worker.load` reutiliza una copia local compatible o reconstruye un proyecto desde lo que puede verificar en Cloudflare: negocio, proveedor y modelo, orígenes, Actions, Knowledge, Examples, fallback, límites, presupuesto y observabilidad. Cloudflare solo se lee.

- El código local usa la plantilla oficial de esta versión de Factory. No recupera modificaciones de código hechas fuera de Factory.
- Si el runtime desplegado es anterior, el siguiente despliegue incluirá su actualización.
- En runtimes antiguos sin huella reconocible, no se puede demostrar que el código no fue modificado. Studio lo avisa.
- Los secretos no se pueden leer. Si falta la clave principal, hay que introducirla antes de actualizar.
- Se detiene sin crear nada si el runtime es más nuevo que Factory, el código de la misma versión fue modificado, hay bindings no soportados, el tráfico está dividido entre versiones o el contenido no se puede verificar.
- Si había cambios sin guardar en Gestionar, la copia se crea pero no se abre.

## 9. Generar, desplegar y actualizar

| Modo | Qué usa | Resultado |
|---|---|---|
| `generate` | Formulario Crear | `generated`: solo archivos locales |
| `deploy` | El proyecto local guardado con ese nombre y su cuenta guardada. Si no existe, el formulario Crear y la cuenta elegida allí | `deployed` |
| `update` | Cambios sin guardar del proyecto abierto en Gestionar | `updated` |

La confirmación de Studio muestra el destino real. Un despliegue correcto puede tener la verificación posterior incompleta; en ese caso conviene inspeccionar el Worker.

`partial`: Cloudflare pudo aplicar el cambio, pero Studio no lo confirmó. Hay que revisar el estado real antes de repetir.

## 10. Test Lab

Crea una Preview temporal del mismo Worker, con datos ficticios y sin tocar producción. Hace solicitudes reales al proveedor.

Requisitos para iniciarlo desde el Copilot: proyecto enlazado y elegible, Preview URLs activas en Cloudflare, ninguna otra sesión abierta y la variable `FALCO_TEST_LAB_API_KEY` en el proceso de Studio. Desde el panel **Open Test Lab** la clave se puede escribir en el formulario.

Solo hay una sesión a la vez. Mientras exista, Studio bloquea otras operaciones. Se termina con **End Test**. Si queda en `cleanup_required`, la limpieza se reintenta desde el panel.

## 11. Fallback AI provider

Es una reserva opcional para cuando falla el proveedor principal. Está desactivado de forma predeterminada. Se ajusta en **Fallback AI provider**, en Crear o Gestionar; no hay acción del Copilot.

- Admite una cadena ordenada de hasta tres alternativas, cada una con su propia clave.
- Se activa ante tiempo agotado, fallo de red, error 5xx del proveedor, o una respuesta con formato o acción inválidos que no se pudo corregir tras un segundo intento. Los límites de cuota lo activan solo si se habilita esa opción.
- No se activa por clave incorrecta, modelo o solicitud inválidos, respuesta vacía o cortada, bloqueo de seguridad, cancelación ni presupuesto agotado.
- Todos los intentos comparten un plazo total de 27 segundos: hasta 12 para el principal y 5 para cada alternativa.
- Puede generar cobros en varios proveedores. Cada proveedor usado recibe el mismo contexto de la conversación.

No tiene relación con las conexiones de Cloudflare.

## 12. Production Ready y Production Qualification

**Production Ready** significa que una versión concreta del proyecto pasó tres pruebas, que se pueden ejecutar en cualquier orden, y una aprobación final:

1. **Technical:** pruebas locales. No usa IA real.
2. **Live AI:** escenarios contra el proveedor real, con acciones simuladas. Puede generar cobros. Se puede pausar y reanudar.
3. **Manual acceptance:** catorce pruebas de un solo mensaje. La persona copia cada mensaje, lo pega en el Copilot y marca si funcionó.
4. **Human approval:** aprobación final de una persona. Se habilita cuando las tres pruebas están en PASS.

Si Live AI termina con escenarios fallidos, **Rerun failed scenarios** permite repetirlos. Con **Diagnostic only** marcado, el control no cambia. Sin marcar, cada escenario debe pasar 3 veces seguidas; cuando no queda ninguno fallido, Live AI pasa.

Desplegar no equivale a certificar: un Worker puede estar en producción sin ser Production Ready. Aprobar tampoco despliega nada. Si cambia el proyecto, su configuración o Factory, la evidencia caduca y hay que repetir los controles.

Se gestiona en **Gestionar → Production Qualification**. El Copilot no puede ejecutar los controles ni aprobar.

## 13. Logs y observabilidad

- **Descargar logs de Cloudflare:** en Gestionar → catálogo de Workers, botón **Download logs ↓** de cada Worker. Guarda un JSON con lo que Cloudflare conserva de los últimos 7 días. No necesita copia local. Puede contener conversaciones reales de clientes.
- El inicio de sesión de Cloudflare no puede leer logs. Studio pide una vez por cuenta un token con **Workers Observability: Read**: al descargar, o antes en Conexiones con **Set up log access**. Se escribe en esa ventana, nunca en el chat; en Windows queda guardado y cifrado.
- **Telemetry Explorer:** consulta por páginas el proyecto abierto, entre 1 y 168 horas atrás.
- **Observability configuration:** perfiles OFF, BASIC, DETAILED, INTERACTION DEBUG (captura conversaciones con consentimiento, hasta 24 horas) y FULL (guarda mensajes y respuestas completos; es el predeterminado en proyectos nuevos). El cambio se guarda en local y se aplica al publicar.
- Lo que no se registró, por perfil OFF o muestreo, no se puede recuperar.

## 14. Publicación por etapas, rollback y copias

En **Gestionar → Releases, backups & operations**:

- **Stage version** sube el candidato sin darle tráfico.
- **Promote verified preview** lo pasa a producción. Exige Production Ready y evidencia manual de esa misma Preview.
- **Roll back Cloudflare version** vuelve a una versión anterior del Worker.
- **Roll back knowledge revision** vuelve a una revisión anterior de Knowledge en modo KV.
- **Clone configuration** crea un proyecto local nuevo, sin cuenta asignada.

Desplegar o actualizar directamente no exige Production Ready.

## 15. Knowledge, Instructions, Actions y Examples

Son cuatro componentes independientes que se editan en Gestionar:

- **Instructions y Knowledge** comparten un límite de 256 KB en modo `embedded` y 1 MB en modo `kv`. En `kv`, un cambio solo de contenido se publica sin redesplegar el código.
- **Actions** admite hasta 32 acciones y 4.800 bytes en total.
- **Examples** se importa por separado en **Examples library**. Son demostraciones: no dan permisos ni son historial real. No afirmes que están activos sin confirmación.

Importar un archivo solo cambia el editor. Hay que publicar con **Save & Deploy Changes** para que llegue al Worker.

## 16. Runtime, kit web y borrado remoto

- **Actualizar el runtime:** Gestionar → Runtime diagnostics → **Upgrade runtime & deploy**. Hace copia de seguridad y despliega. Se niega si el código fue modificado fuera de Factory.
- **Integrar un Falco en una web:** botón **Export frontend kit ↓** del catálogo de Workers. Los orígenes permitidos del Worker deben incluir el dominio exacto de la web.
- **Eliminar un Worker de Cloudflare:** botón **Delete** del catálogo de Workers; pide escribir el nombre exacto. Es permanente. No borra la copia local ni el espacio KV.

## 17. Estados, fallos y recuperación

- `success`: Studio confirmó el resultado.
- `error`: no se completó; el mensaje explica el motivo.
- `cancelled`: el usuario rechazó la confirmación; no hubo cambios.
- `unknown`: no se pudo confirmar. Puede haberse completado.

Un tiempo agotado o una pestaña cerrada no prueban que la operación fallara. Para comprobarlo:

- Carga incierta: `studio.projects.list`, y después `studio.project.inspect` si aparece.
- Despliegue o actualización inciertos: `studio.project.operations`, `studio.project.remote_state` o `studio.worker.inspect`.
- Borrado local incierto: `studio.projects.list`.
- Test Lab incierto: panel Test Lab.

| Código | Qué significa | Qué hacer |
|---|---|---|
| `unsaved_changes` | Otro proyecto tiene cambios sin guardar | Guardarlos o descartarlos en Gestionar |
| `navigation_blocked` | Hay una operación o Test Lab en curso | Esperar o terminarlo |
| `create_view_required` | Crear no está abierto | Abrir Crear |
| `invalid_load_target` | Falta la cuenta o el nombre no es válido | Seleccionar o verificar la cuenta |
| `account_mismatch` | La cuenta verificada no es la pedida | Revisar la conexión |
| `test_lab_key_missing` | Falta la clave de Test Lab | Configurarla en el equipo |
| `test_lab_not_eligible` | El proyecto no cumple los requisitos | Revisar el panel Test Lab |

## 18. Seguridad y privacidad

Las claves se introducen solo en los campos de Studio. En Cloudflare se guardan como secretos y no se pueden volver a leer. Ni las acciones ni las exportaciones devuelven sus valores. Una clave pegada en el chat debe considerarse expuesta y reemplazarse en el proveedor.
