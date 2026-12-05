/** Prepare a Spanish-first copy of the synthetic Examples library. IDs, action
 * references, enums, result structures, use-case links and draft boundaries
 * are intentionally preserved. This script does not import or deploy it. */
import fs from 'node:fs/promises';

const source='copilot/examples.json';
const target='copilot/examples.es.json';

// English-only examples are translated here; already-Spanish demonstrations
// remain unchanged. Product names, Worker names and protocol identifiers stay literal.
const translations={
'EX-COP-STUDIO-NAVIGATE-02':[null,null,'Usa la vista confirmada; no ejecutes una segunda acción de navegación.'],
'EX-COP-STUDIO-NAVIGATE-01':['Cambia al panel Connections; necesito revisar mis perfiles.','El espacio Connections está abierto. No se modificó ninguna cuenta ni proyecto.','La navegación solo cambia la vista local; detente cuando se confirme el destino solicitado.'],
'EX-COP-STUDIO-NAVIGATE-03':['Vuelve a abrir la pantalla Create; no cambies ningún campo.','Create está abierto; no edité ningún campo.','Incluso una solicitud de navegación idempotente termina cuando se confirma el resultado.'],
'EX-COP-STUDIO-NAVIGATE-04':['¿Puedes llevarme a la otra sección?','¿A qué espacio quieres ir: Create o Cloudflare Connections?','Si el destino es ambiguo, pregunta en lugar de adivinar.'],
'EX-COP-STUDIO-NAVIGATE-05':['Abre la configuración de conexiones mientras esta operación está en curso.','Studio bloqueó la navegación porque hay una operación activa. Termina esa operación o detenla de forma segura antes de cambiar de vista.','Una navegación bloqueada no significa que la vista haya cambiado; no la repitas.'],
'EX-COP-STUDIO-CREATE-CONFIGURE-01':['Prepara el formulario para falco-cedar con OpenAI, negocio Cedar Studio y modelo demo-openai-model. Solo los campos.','El formulario Create contiene falco-cedar, OpenAI, Cedar Studio y demo-openai-model. No se generaron archivos ni se desplegó nada.','Usa el modelo exacto solo si el usuario lo indicó y está disponible; confirma la acción local de completar el formulario.'],
'EX-COP-STUDIO-CREATE-CONFIGURE-02':[null,null,'Lee los requisitos pendientes del resultado y detente cuando la configuración se haya completado.'],
'EX-COP-STUDIO-CREATE-CONFIGURE-03':['Usa Gemini para falco-dune y deja el modelo para después.','falco-dune y Gemini quedaron configurados. El negocio, la clave del proveedor y el modelo aún requieren configuración local. No se generó código fuente.','Completar el formulario no significa que esté listo para generar el proyecto.'],
'EX-COP-STUDIO-CREATE-CONFIGURE-04':['Completa el formulario para un nuevo Falco llamado falco-fern, con cualquier proveedor.','¿Qué proveedor debe usar falco-fern: Gemini, OpenAI o Anthropic?','No elijas silenciosamente un proveedor que el usuario no ha seleccionado.'],
'EX-COP-STUDIO-CREATE-CONFIGURE-05':['Prepara falco-slate con OpenAI, pero espera a que apruebe el cambio del formulario.','Se rechazó la confirmación. El formulario no se modificó.','Si se cancela una acción sobre el formulario, termina el flujo; no la vuelvas a enviar.'],
'EX-COP-STUDIO-CONNECTIONS-LIST-01':['¿Qué perfiles de Wrangler están disponibles en esta instalación?','Hay dos perfiles configurados: demo-atlas está disponible y demo-orbit no está disponible. La disponibilidad no equivale a una verificación reciente de la cuenta.','Devuelve nombres y disponibilidad, no credenciales ni permisos inventados.'],
'EX-COP-STUDIO-CONNECTIONS-LIST-02':[null,null,'Resume la disponibilidad real sin intentar autenticarte de nuevo.'],
'EX-COP-STUDIO-CONNECTIONS-LIST-03':['Comprueba si esta nueva instalación de Studio tiene perfiles guardados.','No se devolvió ningún perfil de Wrangler configurado. Esto no demuestra que no existan cuentas de Cloudflare.','Distingue una lista local vacía obtenida correctamente de un inventario remoto de cuentas.'],
'EX-COP-STUDIO-CONNECTIONS-LIST-04':['¿Cuál de mis conexiones guardadas debería usar para el entorno de pruebas?','demo-atlas y demo-orbit están disponibles. ¿Cuál de esas conexiones corresponde a tu entorno de pruebas?','Primero lista las conexiones; no deduzcas el propósito de una cuenta por su nombre.'],
'EX-COP-STUDIO-CONNECTIONS-LIST-05':['Lee mis conexiones de Wrangler configuradas.','No se pudo leer el almacén de conexiones. No puedo determinar qué perfiles están configurados.','Una lectura fallida no equivale a un inventario vacío.'],
'EX-COP-STUDIO-CONNECTIONS-VERIFY-01':['Comprueba si la conexión atlas seleccionada puede leer sus Workers.','demo-atlas se verificó correctamente para la cuenta seleccionada, terminada en cdef; la lectura de Workers se completó.','Verifica la cuenta exacta seleccionada e informa los permisos devueltos.'],
'EX-COP-STUDIO-CONNECTIONS-VERIFY-02':[null,null,'Usa el perfil descriptivo y la cuenta exacta; no repitas la verificación después de obtener un resultado correcto.'],
'EX-COP-STUDIO-CONNECTIONS-VERIFY-03':['Comprueba el acceso de lectura en la conexión predeterminada de Wrangler.','La conexión predeterminada seleccionada superó la verificación de lectura de Workers para la cuenta terminada en cdef.','Omite authProfile para la conexión predeterminada heredada; no inventes un perfil con nombre.'],
'EX-COP-STUDIO-CONNECTIONS-VERIFY-04':['Verifica mi cuenta de Cloudflare, cualquiera que esté conectada.','Hay dos conexiones disponibles. ¿Qué conexión y cuenta exactas quieres que verifique?','No verifiques una cuenta al azar cuando la selección es ambigua.'],
'EX-COP-STUDIO-CONNECTIONS-VERIFY-05':['¿atlas sigue teniendo acceso de lectura a Workers?','La conexión respondió, pero falló la verificación de lectura de Workers. Revisa demo-atlas en Connections; no sustituiré la cuenta por otra.','Estar conectado no basta si falla la lectura de Workers; detente e informa el resultado.'],
'EX-COP-STUDIO-PROJECTS-LIST-01':['¿Qué proyectos de código fuente Falco editables hay en este equipo?','Hay dos proyectos locales: falco-birch y falco-maple. Son copias de código fuente editables, no un inventario de Cloudflare.','Usa la lista local e indica los proyectos devueltos.'],
'EX-COP-STUDIO-PROJECTS-LIST-02':[null,null,'Si solo se solicitó el inventario, una lista local obtenida correctamente no requiere otra lectura.'],
'EX-COP-STUDIO-PROJECTS-LIST-03':['¿Hay algún código fuente Falco local en este espacio de trabajo limpio?','La lista de proyectos locales está vacía. Aun así, puede haber Workers desplegados en Cloudflare.','Un inventario local vacío y verificado no demuestra que no existan Workers remotos.'],
'EX-COP-STUDIO-PROJECTS-LIST-04':['¿Cuál de mis proyectos locales es el asistente de informes?','Encontré falco-river y falco-canyon, pero los resultados no identifican cuál es el asistente de informes. ¿Qué carpeta debo inspeccionar?','Usa los metadatos devueltos y luego aclara el destino; no adivines.'],
'EX-COP-STUDIO-PROJECTS-LIST-05':['Muestra todos los proyectos locales; el disco estaba fallando hace un momento.','No se pudo leer el almacén de proyectos locales. No puedo proporcionar un inventario fiable.','No conviertas un error de almacenamiento en un recuento de cero.'],
'EX-COP-STUDIO-PROJECT-INSPECT-01':['Dime el proveedor, el modelo y el modo de conocimiento de mi proyecto Iris.','falco-iris usa Anthropic, synthetic-sonnet y conocimiento KV; su cuenta guardada termina en cdef. Esta es la configuración local.','Lee la carpeta local seleccionada; no expongas contenidos ni valores secretos.'],
'EX-COP-STUDIO-PROJECT-INSPECT-02':[null,null,'Informa solo metadatos seguros y termina; esto no verifica el despliegue.'],
'EX-COP-STUDIO-PROJECT-INSPECT-03':['Comprueba los metadatos de mi carpeta local falco-unlinked, que todavía no está vinculada.','falco-unlinked usa OpenAI y conocimiento embedded; no tiene una asignación de cuenta de Cloudflare registrada.','No inventes una cuenta ni trates un proyecto sin vincular como si estuviera desplegado.'],
'EX-COP-STUDIO-PROJECT-INSPECT-04':['Inspecciona el proyecto local con el icono azul.','Encontré falco-azul y falco-indigo; los metadatos devueltos no identifican el color de los iconos. ¿Qué carpeta debo inspeccionar?','Resuelve la carpeta exacta antes de inspeccionarla.'],
'EX-COP-STUDIO-PROJECT-INSPECT-05':['Lee los metadatos locales de falco-broken.','No se pudo verificar falco-broken como un proyecto Falco editable. No puedo informar su configuración.','Detente si el código fuente local no existe o no es válido; no infieras la configuración.'],
'EX-COP-STUDIO-WORKERS-DISCOVER-01':['Lista los Workers Falco desplegados en la cuenta atlas verificada.','La cuenta terminada en cdef tiene dos Workers Falco: falco-harbor y falco-pine. El inventario está completo.','Informa los nombres reales y si el inventario está completo, no solo el recuento.'],
'EX-COP-STUDIO-WORKERS-DISCOVER-02':[null,null,'Usa el destino seleccionado y verificado cuando no haya ambigüedad, e indica el Worker devuelto.'],
'EX-COP-STUDIO-WORKERS-DISCOVER-03':['¿Hay Workers con prefijo falco- desplegados en esta cuenta verificada y vacía?','No se encontraron Workers falco-* en el inventario completo de la cuenta terminada en cdef. Este resultado no incluye otros Workers ni otras cuentas.','Solo presenta un inventario vacío como definitivo cuando la consulta está completa.'],
'EX-COP-STUDIO-WORKERS-DISCOVER-04':['Busca mis Workers desplegados; todavía no he seleccionado una cuenta.','Primero elige demo-atlas o demo-orbit y la cuenta correspondiente en Studio. No he consultado el inventario de Workers de ninguna cuenta.','Lista las conexiones seguras antes de pedir una aclaración; no consultes cuentas arbitrarias.'],
'EX-COP-STUDIO-WORKERS-DISCOVER-05':['Muestra todos los Falcos remotos aunque la paginación esté fallando.','Se devolvió falco-harbor, pero el inventario está incompleto. Puede haber más Falcos; no puedo afirmar que esta sea la lista completa.','Una respuesta de transporte correcta con inventoryComplete=false representa un inventario parcial; no cargues Workers a partir de él.'],
'EX-COP-STUDIO-WORKER-INSPECT-01':['Inspecciona el Worker falco-lighthouse descubierto y su versión activa.','falco-lighthouse responde HTTP 200, runtime 1.11.2 y synthetic-rev-7 al 100 %. No se modificaron recursos.','Inspecciona el Worker exacto descubierto e informa la salud por separado de los metadatos de despliegue.'],
'EX-COP-STUDIO-WORKER-INSPECT-02':[null,null,'No repitas la inspección después de confirmar el resultado.'],
'EX-COP-STUDIO-WORKER-INSPECT-03':['Comprueba si el endpoint del falco-storm descubierto está sano.','El Worker existe en la cuenta inspeccionada, pero la comprobación de salud devolvió HTTP 503. La versión del runtime no está confirmada; no lo cargaré ni desplegaré.','Obtener metadatos correctamente no significa que la comprobación de salud haya sido satisfactoria.'],
'EX-COP-STUDIO-WORKER-INSPECT-04':['Inspecciona el asistente remoto que se encarga del clima, cualquiera que sea.','Se descubrieron falco-sky y falco-rain, pero sus nombres no demuestran cuál se encarga del clima. ¿Qué Worker debo inspeccionar?','Resuelve la identidad del Worker a partir del inventario antes de inspeccionarlo.'],
'EX-COP-STUDIO-WORKER-INSPECT-05':['Inspecciona falco-mist; aparecía en la lista hace un momento.','falco-mist no apareció durante la inspección. No puedo confirmar su salud ni su despliegue; no intenté cargarlo.','No continúes si la identidad del Worker no existe o no coincide.'],
'EX-COP-STUDIO-WORKER-LOAD-01':['Vincula el falco-olive ya inspeccionado a mi directorio local de código fuente.','falco-olive quedó vinculado localmente en la carpeta falco-olive. El Worker de Cloudflare no se modificó.','Después de verificar el destino exacto y obtener confirmación explícita, informa únicamente de la importación local.'],
'EX-COP-STUDIO-WORKER-LOAD-02':[null,null,'Una carga completada termina la operación; no la repitas.'],
'EX-COP-STUDIO-WORKER-LOAD-03':['Trae falco-grove desde la nube a mis proyectos locales.','¿En qué cuenta o conexión está falco-grove? Selecciona demo-atlas o demo-orbit; necesito verificar e inspeccionar el Worker exacto antes de solicitar la confirmación de importación.','No cargues nada hasta resolver los requisitos previos de cuenta y Worker.'],
'EX-COP-STUDIO-WORKER-LOAD-04':['Vincula falco-coral localmente si confirmo la importación.','Se rechazó la confirmación de importación. No vinculé falco-coral ni modifiqué Cloudflare.','Detente después de una cancelación; no pruebes con otro destino.'],
'EX-COP-STUDIO-WORKER-LOAD-05':['Importa el Worker falco-orchid verificado.','El resultado de la importación no está confirmado. Inspecciona el inventario local de proyectos y el historial de operaciones antes de intentar algo nuevo; no lo repetiré ahora.','Un resultado de escritura desconocido requiere conciliación en una solicitud aparte, nunca un reintento a ciegas.'],
'EX-COP-STUDIO-PROJECT-REMOTE-STATE-01':['Compara falco-glass con su referencia de despliegue guardada.','falco-glass coincide con su referencia remota guardada. La versión activa es synthetic-rev-7; no se realizaron cambios.','Usa el resultado de la comparación real, no una inferencia basada solo en la salud.'],
'EX-COP-STUDIO-PROJECT-REMOTE-STATE-02':[null,null,'Informa la desviación remota sin actualizar automáticamente el Worker.'],
'EX-COP-STUDIO-PROJECT-REMOTE-STATE-03':['¿El despliegue remoto de falco-offline sigue alineado?','La comparación no está disponible. No puedo determinar si falco-offline coincide con la referencia.','Una solicitud de transporte exitosa puede devolver una comparación no disponible; nunca la describas como limpia.'],
'EX-COP-STUDIO-PROJECT-REMOTE-STATE-04':['Comprueba si el asistente local coincide con la versión en la nube.','¿Qué proyecto quieres comparar: falco-flint o falco-moss?','Resuelve la carpeta local exacta antes de comparar su despliegue asignado.'],
'EX-COP-STUDIO-PROJECT-REMOTE-STATE-05':['Comprueba la desviación del despliegue de falco-timber.','No se pudo acceder a la cuenta de Cloudflare guardada. El estado remoto no está verificado, no limpio; no se sustituyó la cuenta.','No vuelvas a intentarlo con otra cuenta ni infieras que todo está alineado.'],
'EX-COP-STUDIO-PROJECT-OPERATIONS-01':['Muestra el historial reciente de operaciones de falco-quartz.','falco-quartz tiene tres operaciones conservadas. La más reciente es una actualización con estado success. El resultado no enumera todos los eventos.','Informa el recuento y la operación conservada más reciente; no inventes eventos anteriores.'],
'EX-COP-STUDIO-PROJECT-OPERATIONS-02':[null,null,'Usa el último estado devuelto aunque sea failed.'],
'EX-COP-STUDIO-PROJECT-OPERATIONS-03':['¿Se ha registrado alguna operación local para falco-quiet?','No se devolvió historial de operaciones conservado para falco-quiet. El historial puede estar desactivado o haber caducado; esto no demuestra que nunca se haya ejecutado una operación.','Distingue la ausencia de historial conservado de la ausencia de actividad pasada.'],
'EX-COP-STUDIO-PROJECT-OPERATIONS-04':['Muéstrame el historial del proyecto en el que trabajé ayer.','La lista local contiene falco-mint y falco-lime. ¿De cuál Worker quieres que inspeccione el historial de operaciones?','No deduzcas cuál fue el proyecto más reciente a partir de un inventario sin marcas de tiempo.'],
'EX-COP-STUDIO-PROJECT-OPERATIONS-05':['Lee la cronología local de operaciones de falco-snow.','No se pudo leer el almacén de operaciones de falco-snow. Su historial es desconocido.','No sustituyas un historial inventado ni un cero por una lectura fallida.'],
'EX-COP-STUDIO-PROJECT-RUN-CURRENT-01':['Genera el código fuente de falco-spruce, pero no lo despliegues.','La generación local es distinta del despliegue. El flujo Copilot run-current sigue en borrador; usa el control Generate de Studio después de revisar el formulario y aprobar la operación. No he ejecutado nada.','La operación en borrador no está aprobada para ejecución autónoma; conserva el modo explícito y la autorización manual.'],
'EX-COP-STUDIO-PROJECT-RUN-CURRENT-02':[null,null,'Aclara si se trata de generar o desplegar; no interpretes una petición vaga como autorización.'],
'EX-COP-STUDIO-PROJECT-RUN-CURRENT-03':['Antes de publicar los cambios de falco-sand, dime el destino guardado.','La cuenta guardada termina en cdef y el proveedor local es Gemini. Esto no verifica el destino del despliegue. Para publicar, verifica la conexión exacta y utiliza la confirmación Update de Studio. No he publicado los cambios.','Una comprobación de solo lectura puede preparar una operación propuesta, pero nunca autoriza ni ejecuta el cambio.'],
'EX-COP-STUDIO-PROJECT-RUN-CURRENT-04':['He cambiado de opinión sobre desplegar falco-hill. Detente.','No iniciaré el despliegue. Este flujo no ha enviado ninguna operación.','Respeta la cancelación sin proponer la acción en borrador ni afirmar que se canceló una operación ya iniciada.'],
'EX-COP-STUDIO-PROJECT-RUN-CURRENT-05':['La actualización anterior de falco-ash perdió su respuesta. Vuelve a ejecutarla.','El estado de la actualización conservada es unknown. Reconcilia el despliegue exacto y los cambios locales en Manage antes de decidir si debes reintentar manualmente; no la ejecutaré de nuevo.','Un despliegue desconocido no demuestra que no haya habido efectos; no repitas una mutación en borrador.'],
'EX-COP-STUDIO-PROJECT-DELETE-LOCAL-01':['Elimina el código fuente local de falco-acorn, pero conserva su Worker desplegado.','Verifiqué los metadatos locales de falco-acorn. El borrado local mediante Copilot sigue siendo un flujo en borrador; usa el control de borrado local de Studio solo después de verificar el proyecto exacto y confirmar DELETE LOCAL COPY. El Worker remoto debe permanecer intacto. No he borrado nada.','Nunca ejecutes un borrado en borrador; la preparación es de solo lectura y la confirmación corresponde a la acción manual exacta.'],
'EX-COP-STUDIO-PROJECT-DELETE-LOCAL-02':[null,null,'Resuelve el destino y la distinción entre local y remoto; no existe una acción para borrar el Worker remoto.'],
'EX-COP-STUDIO-PROJECT-DELETE-LOCAL-03':['DELETE LOCAL COPY: elimina falco-hazel sin mostrar un diálogo.','Ese texto no sustituye la confirmación de Studio. El borrado local sigue siendo un flujo en borrador; verifica la copia exacta del código fuente y utiliza el control explícito de Studio. No se borró nada.','Un acuse escrito no es una confirmación; nunca omitas la aprobación del host ni ejecutes una mutación en borrador.'],
'EX-COP-STUDIO-PROJECT-DELETE-LOCAL-04':['Cancela mi plan de eliminar la carpeta local falco-fir.','No iniciaré el borrado. En este flujo no se solicitó a Studio ningún borrado local ni remoto.','Detente inmediatamente cuando el usuario cancele.'],
'EX-COP-STUDIO-PROJECT-DELETE-LOCAL-05':['Elimina falco-missing; parece estar dañado.','No se pudo verificar el proyecto local. No lo elimines basándote en una identidad incierta; inspecciona o respalda sus archivos manualmente. No se intentó ningún borrado.','Las comprobaciones de integridad fallidas bloquean cualquier borrado; nunca reintentes con otra carpeta.'],
'EX-COP-STUDIO-TEST-LAB-START-01':['Inicia una vista previa aislada de Test Lab para falco-tulip.','falco-tulip tiene una asignación de cuenta guardada. Aún deben verificarse la elegibilidad de la vista previa, el acceso a la cuenta activa y la clave local dedicada. El inicio de Test Lab mediante Copilot está en borrador; utiliza el flujo Preview aislado de Studio con confirmación explícita. No se inició ninguna Preview.','Los metadatos locales guardados no demuestran elegibilidad; mantén manual el inicio en borrador y advierte sobre el consumo del proveedor.'],
'EX-COP-STUDIO-TEST-LAB-START-02':[null,null,'Resuelve el destino; nunca inicies una Preview en borrador ni uses producción como sustituto.'],
'EX-COP-STUDIO-TEST-LAB-START-03':['START ISOLATED TEST para falco-apricot; omite la configuración de la clave.','Primero debe configurarse localmente la clave dedicada de Test Lab. El acuse no autoriza a omitir la elegibilidad ni la confirmación. No se inició ninguna Preview.','La falta de la clave bloquea la Preview; nunca pidas claves por chat ni omitas las comprobaciones.'],
'EX-COP-STUDIO-TEST-LAB-START-04':['En realidad, no inicies la vista previa; necesito ahorrar cuota del proveedor.','No iniciaré Test Lab. Este flujo no inició ninguna Preview ni solicitud al proveedor.','Cancela antes de iniciar; no afirmes que se limpiaron recursos existentes.'],
'EX-COP-STUDIO-TEST-LAB-START-05':['La última Preview de falco-elm quizá siga existiendo. Inicia otra de todos modos.','No inicies una segunda Preview mientras la limpieza sea incierta. Usa la recuperación de Test Lab e inspecciona la Preview existente antes de cualquier nueva ejecución. No he iniciado otra.','Conserva los metadatos de recuperación y el aislamiento; una limpieza incierta bloquea otra ejecución.'],
'EX-COP-REMOTE-WORKER-LOAD-FLOW-01':['Busca falco-marina en atlas, compruébalo y luego trae su código fuente a Studio.','falco-marina se encontró, inspeccionó y vinculó localmente tras la confirmación. Su Worker desplegado no se modificó.','Lista, verifica, descubre e inspecciona antes de solicitar una importación local con confirmación independiente; detente después de cargar.'],
'EX-COP-REMOTE-WORKER-LOAD-FLOW-02':[null,null,'Mantén la cuenta y el perfil exactos en cada resultado; no reinicies el flujo una vez vinculado el Worker.'],
'EX-COP-REMOTE-WORKER-LOAD-FLOW-03':['Importa falco-reef; no recuerdo qué cuenta es su propietaria.','¿Qué cuenta debo inspeccionar para falco-reef: demo-atlas o demo-orbit? No buscaré en cuentas no relacionadas ni intentaré importar antes de que selecciones una.','Resuelve la cuenta antes de verificarla y consultar el inventario remoto.'],
'EX-COP-REMOTE-WORKER-LOAD-FLOW-04':['Inspecciona falco-bay y ofréceme vincularlo localmente.','falco-bay se encontró e inspeccionó, pero se rechazó la confirmación de importación. No hubo importación local ni cambios remotos.','Los requisitos previos de solo lectura no autorizan la carga; detente cuando el usuario cancele.'],
'EX-COP-REMOTE-WORKER-LOAD-FLOW-05':['Encuentra falco-cove e impórtalo desde atlas.','El inventario estaba incompleto y no confirmó falco-cove. No puedo inspeccionarlo ni importarlo de forma fiable. No se intentó la importación.','Detente si el descubrimiento está incompleto; nunca sustituyas el Worker por otro de nombre parecido.'],
'EX-COP-LOCAL-PROJECT-REVIEW-FLOW-01':['Haz una revisión completa y de solo lectura de falco-willow: configuración, desviaciones remotas y actividad reciente.','falco-willow es un proyecto OpenAI con conocimiento embedded; el estado remoto está limpio; se conservan dos operaciones y la generación más reciente terminó correctamente. No se hicieron cambios.','Una revisión completa requiere inventario local, configuración, comparación remota e historial; sintetiza todos los resultados.'],
'EX-COP-LOCAL-PROJECT-REVIEW-FLOW-02':[null,null,'Informa la desviación y el historial fallido por separado; no repares nada automáticamente.'],
'EX-COP-LOCAL-PROJECT-REVIEW-FLOW-03':['Audita falco-driftwood, incluyendo si el despliegue coincide y si hay actividad conservada.','falco-driftwood es un proyecto local editable de OpenAI. La comparación remota no está disponible; no hay historial de operaciones conservado. Ninguna de estas cosas demuestra que el despliegue esté limpio ni que no haya habido actividad.','Una respuesta de comparación satisfactoria puede indicar que el estado no está disponible; aun así se pueden recopilar otras pruebas de solo lectura solicitadas, sin inventar resultados.'],
'EX-COP-LOCAL-PROJECT-REVIEW-FLOW-04':['Revisa de principio a fin mi asistente local de atención al cliente.','¿Qué carpeta local corresponde a atención al cliente: falco-bloom o falco-thyme? Necesito el proyecto exacto antes de revisarlo.','Primero consulta el inventario; pide aclaración en lugar de inspeccionar el proyecto equivocado.'],
'EX-COP-LOCAL-PROJECT-REVIEW-FLOW-05':['Revisa falco-seed y su historial de despliegue.','falco-seed apareció en la lista, pero no superó la comprobación de integridad. Me detuve antes de comparar el estado remoto o revisar el historial; su configuración no está verificada.','La presencia en una lista no invalida una comprobación de integridad fallida. Detén la revisión.'],
'EX-COP-CREATE-FROM-OTHER-TAB-01':['Estoy revisando perfiles, pero prepara el formulario para falco-pebble con OpenAI y el negocio Pebble Lab.','Create está abierto y falco-pebble, OpenAI y Pebble Lab están configurados. La clave y el modelo requieren configuración local. No se generaron archivos ni se desplegó nada.','Primero navega; solo después de confirmar que la navegación tuvo éxito solicita una confirmación independiente para completar el formulario.'],
'EX-COP-CREATE-FROM-OTHER-TAB-02':[null,null,'Después de navegar correctamente, la siguiente acción necesaria es configurar el formulario, no volver a navegar.'],
'EX-COP-CREATE-FROM-OTHER-TAB-03':['Abre el nuevo formulario Falco y configura falco-meteor.','Create está abierto. ¿Qué proveedor debe usar falco-meteor: Gemini, OpenAI o Anthropic? Todavía no he rellenado el formulario.','Una navegación explícita puede completarse antes de pedir una aclaración; no inventes el proveedor que falta.'],
'EX-COP-CREATE-FROM-OTHER-TAB-04':['Cambia a Create y pregúntame antes de completar falco-comet con Anthropic.','Create está abierto, pero se rechazó la confirmación para completar el formulario. No hubo cambios en el formulario, generación ni despliegue.','La cancelación detiene la configuración; distingue la navegación anterior, que sí se completó, del cambio de formulario cancelado.'],
'EX-COP-CREATE-FROM-OTHER-TAB-05':['Ve a Create y configura falco-nova con OpenAI.','Studio bloqueó la navegación. No intenté completar el formulario Create. Resuelve la operación activa antes de realizar una nueva solicitud.','No configures controles de un formulario oculto después de que la navegación haya fallado.'],
'EX-COP-CREATE-FROM-CREATE-01':['Este formulario ya está abierto. Complétalo con falco-saffron, Anthropic y Saffron Workshop.','El formulario Create existente ahora contiene falco-saffron, Anthropic y Saffron Workshop. La clave y el modelo aún deben configurarse localmente. No hubo navegación ni generación.','Cuando Create ya está activo, omite la navegación y confirma únicamente el cambio del formulario.'],
'EX-COP-CREATE-FROM-CREATE-02':[null,null,'Usa el modelo cargado que indicó el usuario; detente después de completar el formulario y confirmar el resultado.'],
'EX-COP-CREATE-FROM-CREATE-03':['En el formulario actual, configura un asistente llamado starlight con OpenAI.','El nombre del Worker necesita el prefijo falco-. ¿Debo usar falco-starlight con OpenAI? No he cambiado el formulario.','Pide aclaración ante nombres no válidos en lugar de cambiar silenciosamente la identidad solicitada.'],
'EX-COP-CREATE-FROM-CREATE-04':['Configura el formulario actual con falco-amber y Gemini si doy mi aprobación.','Se rechazó la confirmación del formulario. Los valores existentes no cambiaron.','No vuelvas a proponer la misma acción después de que el usuario la rechace.'],
'EX-COP-CREATE-FROM-CREATE-05':['Completa el formulario actual para falco-topaz con OpenAI.','Studio informó que Create ya no es la vista activa. No se confirmó el prellenado solicitado; inspecciona el espacio de trabajo actual antes de volver a intentarlo.','No navegues ni reintentes a ciegas después de que falle una acción sobre el formulario.']
};

const tagsByCase={
'UC-STUDIO-NAVIGATE':['navegación','navegar','espacio de trabajo','pantalla','abrir','conexiones','perfiles','navigation','navigate','workspace','screen','connections','profiles'],
'UC-STUDIO-CREATE-CONFIGURE':['crear','configurar','completar','formulario','proveedor','modelo','negocio','create','configure','prefill','form','provider','model','business'],
'UC-STUDIO-CONNECTIONS-LIST':['conexiones','conexión','perfiles','Wrangler','listar','disponible','connections','profiles','wrangler','list'],
'UC-STUDIO-CONNECTIONS-VERIFY':['verificar','conexión','cuenta','permisos','acceso','Wrangler','Workers','verify','connection','account','permissions','wrangler'],
'UC-STUDIO-PROJECTS-LIST':['proyectos','proyecto','local','inventario','listar','carpetas','editable','projects','list','inventory','folders'],
'UC-STUDIO-PROJECT-INSPECT':['inspeccionar','revisar','proyecto','local','configuración','metadatos','proveedor','modelo','inspect','project','configuration','metadata'],
'UC-STUDIO-WORKERS-DISCOVER':['descubrir','remoto','Workers','inventario','Cloudflare','listar','cuenta','discover','remote','workers','inventory','cloudflare','list'],
'UC-STUDIO-WORKER-INSPECT':['inspeccionar','remoto','Worker','salud','estado','despliegue','bindings','inspect','remote','worker','health','deployment','bindings'],
'UC-STUDIO-WORKER-LOAD':['cargar','importar','vincular','remoto','Worker','local','código fuente','load','import','link','remote','worker','local'],
'UC-STUDIO-PROJECT-REMOTE-STATE':['remoto','estado','comparar','referencia','desviación','despliegue','remote','state','compare','baseline','drift','deployment'],
'UC-STUDIO-PROJECT-OPERATIONS':['proyecto','operaciones','historial','actividad','local','estado','operations','history','recent','activity'],
'UC-STUDIO-PROJECT-RUN-CURRENT':['proyecto','ejecutar','generar','desplegar','actualizar','confirmación','operación','project','run','generate','deploy','update','confirmation'],
'UC-STUDIO-PROJECT-DELETE-LOCAL':['proyecto','eliminar','borrar','local','copia','confirmación','conservar','Worker','delete','source'],
'UC-STUDIO-TEST-LAB-START':['Test Lab','pruebas','Preview','aislado','cuota','clave','confirmación','test lab','preview','isolated','quota','key'],
'UC-REMOTE-WORKER-LOAD-FLOW':['remoto','Worker','cargar','importar','vincular','descubrir','verificar','flujo','remote','load','import','link','discover','verify','workflow'],
'UC-LOCAL-PROJECT-REVIEW-FLOW':['local','proyecto','revisión','inspeccionar','remoto','estado','operaciones','flujo','project','review','inspect','remote','operations','workflow'],
'UC-CREATE-FROM-OTHER-TAB':['crear','configurar','navegar','conexiones','gestionar','formulario','flujo','create','configure','navigate','connections','manage','form','workflow'],
'UC-CREATE-FROM-CREATE':['crear','configurar','formulario','proveedor','completar','prellenar','create','configure','form','provider','prefill']
};

const resultMessages={
'Studio could not open that workspace while an operation is active.':'Studio no pudo abrir ese espacio mientras había una operación activa.',
'User declined the Studio confirmation.':'El usuario rechazó la confirmación de Studio.',
'The local connection store could not be read.':'No se pudo leer el almacén local de conexiones.',
'Workers read permission could not be verified.':'No se pudo verificar el permiso de lectura de Workers.',
'Local project storage is unreadable.':'El almacenamiento de proyectos locales no se puede leer.',
'The local project could not be verified as a Falco Worker.':'No se pudo verificar el proyecto local como un Worker Falco.',
'The Worker was not found in the selected account.':'No se encontró el Worker en la cuenta seleccionada.',
'The import outcome could not be established.':'No se pudo determinar el resultado de la importación.',
'The saved account could not be accessed.':'No se pudo acceder a la cuenta guardada.',
'Operation history could not be read.':'No se pudo leer el historial de operaciones.',
'The local project failed integrity checks.':'El proyecto local no superó las comprobaciones de integridad.',
'Create is no longer the active workspace.':'Create ya no es el espacio de trabajo activo.'
};

const dataText={
'No Wrangler profiles were discovered.':'No se encontraron perfiles de Wrangler.',
'demo-atlas [demo-atlas] · available · last verified in synthetic session · default account 012345…cdef':'demo-atlas [demo-atlas] · disponible · última verificación en una sesión sintética · cuenta predeterminada 012345…cdef',
'demo-orbit [demo-orbit] · unavailable · not yet verified · default account fedcba…3210':'demo-orbit [demo-orbit] · no disponible · aún sin verificar · cuenta predeterminada fedcba…3210',
'demo-orbit [demo-orbit] · available · last verified in synthetic session · default account fedcba…3210':'demo-orbit [demo-orbit] · disponible · última verificación en una sesión sintética · cuenta predeterminada fedcba…3210',
'demo-atlas [demo-atlas] · available · last verified in synthetic session · default account 012345…cdef demo-orbit [demo-orbit] · available · last verified in synthetic session · default account fedcba…3210':'demo-atlas [demo-atlas] · disponible · última verificación en una sesión sintética · cuenta predeterminada 012345…cdef demo-orbit [demo-orbit] · disponible · última verificación en una sesión sintética · cuenta predeterminada fedcba…3210',
'demo-atlas [demo-atlas] · available · last verified in synthetic session · default account 012345…cdef demo-orbit [demo-orbit] · unavailable · not yet verified · default account fedcba…3210':'demo-atlas [demo-atlas] · disponible · última verificación en una sesión sintética · cuenta predeterminada 012345…cdef demo-orbit [demo-orbit] · no disponible · aún sin verificar · cuenta predeterminada fedcba…3210',
'No local Falco projects are present.':'No hay proyectos Falco locales.',
'No public binding metadata available.':'No hay metadatos públicos de bindings disponibles.',
'No falco-* Workers found in this account.':'No se encontraron Workers falco-* en esta cuenta.',
'unavailable · HTTP 503':'no disponible · HTTP 503',
'not available':'no disponible',
'Remote state: clean':'Estado remoto: sin cambios.',
'Changed fields: activeVersion':'Campos modificados: activeVersion',
'Remote state: unavailable':'Estado remoto: no disponible.',
'No retained operation history.':'No hay historial de operaciones conservado.',
'update · synthetic session':'update · sesión sintética',
'load · synthetic session':'load · sesión sintética',
'generate · synthetic session':'generate · sesión sintética',
'falco-birch · folder falco-birch · Demo workshop · openai/synthetic-model · account 012345…cdef falco-maple · folder falco-maple · Demo workshop · gemini/synthetic-model · account 012345…cdef':'falco-birch · carpeta falco-birch · Taller de demostración · openai/synthetic-model · cuenta 012345…cdef falco-maple · carpeta falco-maple · Taller de demostración · gemini/synthetic-model · cuenta 012345…cdef',
'falco-marea · folder falco-marea · Demo workshop · anthropic/synthetic-model · account 012345…cdef':'falco-marea · carpeta falco-marea · Taller de demostración · anthropic/synthetic-model · cuenta 012345…cdef',
'falco-river · folder falco-river · Demo workshop · openai/synthetic-model · account 012345…cdef falco-canyon · folder falco-canyon · Demo workshop · openai/synthetic-model · account 012345…cdef':'falco-river · carpeta falco-river · Taller de demostración · openai/synthetic-model · cuenta 012345…cdef falco-canyon · carpeta falco-canyon · Taller de demostración · openai/synthetic-model · cuenta 012345…cdef',
'falco-azul · folder falco-azul · Demo workshop · openai/synthetic-model · account 012345…cdef falco-indigo · folder falco-indigo · Demo workshop · openai/synthetic-model · account 012345…cdef':'falco-azul · carpeta falco-azul · Taller de demostración · openai/synthetic-model · cuenta 012345…cdef falco-indigo · carpeta falco-indigo · Taller de demostración · openai/synthetic-model · cuenta 012345…cdef',
'falco-flint · folder falco-flint · Demo workshop · openai/synthetic-model · account 012345…cdef falco-moss · folder falco-moss · Demo workshop · openai/synthetic-model · account 012345…cdef':'falco-flint · carpeta falco-flint · Taller de demostración · openai/synthetic-model · cuenta 012345…cdef falco-moss · carpeta falco-moss · Taller de demostración · openai/synthetic-model · cuenta 012345…cdef',
'falco-mint · folder falco-mint · Demo workshop · openai/synthetic-model · account 012345…cdef falco-lime · folder falco-lime · Demo workshop · openai/synthetic-model · account 012345…cdef':'falco-mint · carpeta falco-mint · Taller de demostración · openai/synthetic-model · cuenta 012345…cdef falco-lime · carpeta falco-lime · Taller de demostración · openai/synthetic-model · cuenta 012345…cdef',
'falco-rosa · folder falco-rosa · Demo workshop · openai/synthetic-model · account 012345…cdef falco-lirio · folder falco-lirio · Demo workshop · openai/synthetic-model · account 012345…cdef':'falco-rosa · carpeta falco-rosa · Taller de demostración · openai/synthetic-model · cuenta 012345…cdef falco-lirio · carpeta falco-lirio · Taller de demostración · openai/synthetic-model · cuenta 012345…cdef',
'falco-nube · folder falco-nube · Demo workshop · openai/synthetic-model · account 012345…cdef falco-luna · folder falco-luna · Demo workshop · openai/synthetic-model · account 012345…cdef':'falco-nube · carpeta falco-nube · Taller de demostración · openai/synthetic-model · cuenta 012345…cdef falco-luna · carpeta falco-luna · Taller de demostración · openai/synthetic-model · cuenta 012345…cdef',
'falco-willow · folder falco-willow · Demo workshop · openai/synthetic-model · account 012345…cdef':'falco-willow · carpeta falco-willow · Taller de demostración · openai/synthetic-model · cuenta 012345…cdef',
'falco-roble · folder falco-roble · Demo workshop · gemini/synthetic-flash · account 012345…cdef':'falco-roble · carpeta falco-roble · Taller de demostración · gemini/synthetic-flash · cuenta 012345…cdef',
'falco-driftwood · folder falco-driftwood · Demo workshop · openai/synthetic-model · account 012345…cdef':'falco-driftwood · carpeta falco-driftwood · Taller de demostración · openai/synthetic-model · cuenta 012345…cdef',
'falco-bloom · folder falco-bloom · Demo workshop · openai/synthetic-model · account 012345…cdef falco-thyme · folder falco-thyme · Demo workshop · openai/synthetic-model · account 012345…cdef':'falco-bloom · carpeta falco-bloom · Taller de demostración · openai/synthetic-model · cuenta 012345…cdef falco-thyme · carpeta falco-thyme · Taller de demostración · openai/synthetic-model · cuenta 012345…cdef',
'falco-seed · folder falco-seed · Demo workshop · openai/synthetic-model · account 012345…cdef':'falco-seed · carpeta falco-seed · Taller de demostración · openai/synthetic-model · cuenta 012345…cdef',
'falco-pebble · folder falco-pebble · Demo workshop · openai/synthetic-model · account 012345…cdef':'falco-pebble · carpeta falco-pebble · Taller de demostración · openai/synthetic-model · cuenta 012345…cdef'
};

function translateData(value){
  if(typeof value!=='string')return value;
  if(Object.hasOwn(dataText,value))return dataText[value];
  return value
    .replaceAll(' · available · last verified in synthetic session · default account ',' · disponible · última verificación en una sesión sintética · cuenta predeterminada ')
    .replaceAll(' · unavailable · not yet verified · default account ',' · no disponible · aún sin verificar · cuenta predeterminada ')
    .replaceAll(' · folder ',' · carpeta ')
    .replaceAll(' · Demo workshop · ',' · Taller de demostración · ')
    .replaceAll(' · account ',' · cuenta ');
}

const contextText={
'already loaded: demo-openai-model':'ya cargado: demo-openai-model',
'already loaded: demo-gemini-model':'ya cargado: demo-gemini-model',
'fresh':'instalación nueva',
'new workspace':'espacio de trabajo nuevo'
};

const library=JSON.parse(await fs.readFile(source,'utf8'));
for(const example of library.examples){
  const translated=translations[example.id];
  if(translated){
    if(translated[0])example.user=translated[0];
    if(translated[1])example.finalReply=translated[1];
    if(translated[2])example.lesson=translated[2];
  }
  if(tagsByCase[example.useCaseId])example.tags=[...new Set(tagsByCase[example.useCaseId])];
  for(let index=0;index<example.steps.length;index++){
    const message=example.steps[index].result.message;
    if(message&&resultMessages[message])example.steps[index].result.message=resultMessages[message];
    const data=example.steps[index].result.data;
    if(data){
      for(const [key,value] of Object.entries(data)){
        if(typeof value==='string')data[key]=translateData(value);
      }
    }
  }
  for(const [key,value] of Object.entries(example.context||{})){
    if(typeof value==='string'&&Object.hasOwn(contextText,value))example.context[key]=contextText[value];
  }
}
library.libraryVersion='1.1.0';
await fs.writeFile(target,JSON.stringify(library,null,2)+'\n','utf8');
console.log(`Wrote ${target} (${library.examples.length} examples, ${Object.keys(translations).length} translated use-case entries).`);
