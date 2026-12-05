# Simulación integral de uso del panel

**Estado:** simulación estática completada; primera pasada visual implementada; validación visual pendiente  
**Fecha:** 2026-12-05  
**Base revisada:** `feat/multi-waba` en `752e3cd`  
**Alcance:** recorridos del administrador y del agente en Angular, con foco en bandeja, conversaciones, canales WhatsApp, WABA y número activo.

## Qué se simuló

Se recorrieron en papel las tareas de operación desde el inicio de sesión hasta el cierre: selección de número, navegación, atención, envío de mensajes, campañas, Flows, llamadas, administración y recuperación ante errores. La simulación usa la estructura y reglas visibles en el código y la documentación actual.

No se inició sesión en producción, no se modificó ninguna cuenta Meta y no se enviaron mensajes. El navegador de prueba no estuvo disponible; por eso esta pasada no sustituye la inspección visual ni una prueba con cuentas reales. Se distingue abajo lo confirmado por código de lo que requiere esa validación.

## Modelo de contexto que la interfaz debe explicar

Margarita tiene varios alcances simultáneos. La persona que usa el panel necesita saber cuál está activo antes de leer datos o realizar una acción.

| Alcance | Lo determina | Funciones principales | Señal que necesita ver la persona |
|---|---|---|---|
| Espacio de trabajo | La instalación y su workspace | Equipo, permisos, contactos compartidos, etiquetas, ajustes de IA, horarios y reglas | «Todo el negocio» |
| Cuenta WABA | La WABA seleccionada en Administración → WhatsApp, o la WABA propietaria del número | Credenciales, plantillas, Flows, catálogos, salud y analítica de Meta | Nombre interno de WABA y su identificador |
| Número operativo | Selector global del shell; cada persona ve solo líneas permitidas | Bandeja, conversaciones, mensajes, campañas, leads, métricas y llamadas asociadas al teléfono | Nombre de línea y teléfono completo |
| Conversación | El número al que pertenece el hilo, su contacto, estado y asignación | Responder, nota, etiquetas, archivo/cierre, llamada e historial | Contacto, estado y línea de origen juntos |

**Regla de producto:** cambiar la WABA desde la página de administración no cambia por sí mismo el número operativo global. El selector de WABA administra recursos de Meta; el selector global define desde qué línea se trabaja. La interfaz debe mostrar explícitamente esa diferencia.

## Recorrido A — Administrador atiende dos WABA y tres números

Escenario: WABA «Ventas MX» tiene líneas A1 y A2; WABA «Soporte» tiene B1. El administrador abre el panel con A1 como número activo.

| Paso | Acción simulada | Qué ocurre hoy según el código | Hueco o control que aparece |
|---|---|---|---|
| 1 | Inicia sesión y ve el resumen | El shell presenta un selector con teléfono, nombre, WABA, ID y no leídos. El dashboard consulta el número activo. | El selector combina demasiados datos en cada opción. Hace falta una identidad breve y repetida del contexto actual. |
| 2 | Cambia de A1 a B1 desde otra pantalla | El formulario guarda la línea activa y redirige al dashboard. No conserva la pantalla anterior. | La protección evita seguir dentro de un chat de otra línea, pero corta la tarea sin indicar el cambio ni ofrecer una acción siguiente. |
| 3 | Entra a Conversaciones | La bandeja recibe búsqueda, estado, asignación, etiqueta, ventana de 24 h, no leídas y archivadas. Las filas indican «24 h libre» o «Plantilla». | El usuario tiene que entender varios filtros antes de encontrar la conversación. La diferencia de ventana está codificada, pero no organiza la primera decisión del trabajo. |
| 4 | Selecciona varios hilos y abre Acciones | Puede actualizar etiquetas, enviar plantilla, respuesta rápida, asignar, cambiar estado o agregar nota. Las respuestas rápidas omiten hilos fuera de ventana e informan cuántos. | Las acciones de operación y envío se mezclan. El envío masivo necesita confirmar línea, cantidad elegible y omisiones en el mismo lugar. |
| 5 | Abre vista previa | La vista previa permite revisar y luego abrir el hilo completo. | Debe conservar el contexto de línea y llevar el hilo al mismo punto de lectura, sin salto al inicio del panel. Ya hay antecedentes de este problema. |
| 6 | Abre un chat | En el encabezado aparecen contacto, estado, línea, handoff y botón de llamada. El historial de llamadas está plegado. | El texto operativo, metadatos y acciones no tienen la misma jerarquía. El CSS del hilo usa tamaños muy pequeños para etiquetas, fechas y controles; requiere revisión visual a 390 px y con fuente aumentada. |
| 7 | El cliente escribió hace menos de 24 h | Se puede usar texto libre, archivos, respuestas rápidas y Flows si están disponibles. | La ventana debe explicar claramente qué se puede mandar y cuándo vence; no depender solo de una etiqueta corta. |
| 8 | La ventana está cerrada | El equipo debe usar una plantilla aprobada. Las opciones de plantilla se derivan de la línea y su WABA. | La selección debe decir «Se enviará desde [línea]» y mostrar la categoría/idioma y estado aprobado antes de confirmar. |
| 9 | Envía una respuesta rápida de tipo Flow | La respuesta Flow está vinculada a una WABA; el servidor comprueba que corresponda a la línea del hilo. | Si no está disponible, explicar «este Flow pertenece a otra cuenta» o «no está publicado», con acceso a la gestión; no mostrar un error genérico. |
| 10 | Regresa a la bandeja y archiva | Hay acciones en fila, vista previa y masivas. | El mismo concepto tiene varias ubicaciones y controles. La jerarquía debe distinguir acción frecuente, acción secundaria y acción peligrosa. |

### Hallazgo confirmado en esta ruta

El resumen del administrador filtra los conteos por `req.activeNumber`, pero la tarjeta «Conversaciones abiertas» dice «En todos los números activos». El texto contradice el dato y puede hacer que el administrador crea que el número no se aplicó. Debe decir que corresponde a la línea seleccionada, o la métrica debe agregarse realmente a todos los números; la solución propuesta aquí es mantener el filtrado por número y corregir/superponer el alcance visible.

## Recorrido B — Agente recibe, responde y cambia de línea

Escenario: el agente tiene permiso para A1 y B1, pero otro agente solo puede usar A1.

1. El agente entra a su resumen. Ve disponibilidad, carga asignada y mensajes recientes.
2. Abre Conversaciones. Debe distinguir su trabajo asignado de los hilos sin asignar y usar el estado del agente para ponerse disponible.
3. Reclama un hilo sin asignar. El backend vuelve a comprobar workspace, asignación y permiso de número; la interfaz debe comunicar si otro agente lo reclamó antes.
4. Responde al cliente y usa una nota interna. La nota no debe parecer un mensaje enviado al cliente.
5. Si hay handoff de IA, la causa y el siguiente paso deben quedar visibles sin abrir otro panel de configuración.
6. Recibe una llamada. La recepción se administra desde el control del shell; al aceptar, la llamada tiene que identificar el número y el contacto. Al colgar o rechazar debe quedar el resultado correcto en el historial y en la conversación.
7. Cambia de A1 a B1. El panel vuelve al resumen para evitar mantener abierto un hilo de A1 con B1 activo.
8. Regresa a Conversaciones y espera ver solo B1. El otro agente no debe obtener conversaciones, badges, enlaces ni notificaciones de B1.

**Hueco:** la redirección al resumen es segura, pero no cierra el ciclo de trabajo. Hace falta una confirmación discreta «Ahora operas desde B1 · WABA Soporte» y un botón primario «Ir a conversaciones de B1».

**Hueco de contexto de llamadas:** recepción y llamada se ven en el encabezado global, pero la interfaz debe precisar si el control es global, por agente, por horario o por número. No debe dejar que el agente suponga que está atendiendo una línea distinta a la que originó la llamada.

## Recorrido C — Alta de contacto e inicio de conversación

1. El cliente no ha escrito antes; el administrador crea o localiza el contacto.
2. Inicia el hilo desde la línea operativa activa.
3. Como no hay ventana de 24 h, el primer contacto necesita plantilla aprobada; no puede presentarse el compositor de texto libre como si estuviera disponible.
4. Selecciona plantilla de la WABA asociada al número, completa variables y revisa una vista previa con teléfono, WABA y destinatario.
5. Si se envía, la conversación queda asociada a esa línea. Si falla la plantilla o su aprobación, se conserva el contacto y se explica cómo corregirlo.

**Hueco:** el panel debe guiar desde «contacto» hasta «iniciar conversación» y hacer explícita la restricción de plantilla. La persona no debería tener que descubrirla después de llenar un formulario o entrar a un chat vacío.

## Recorrido D — Contactos, leads y exportación

- Contactos y etiquetas son recursos compartidos del workspace; el mismo cliente puede tener actividad en más de una línea.
- Leads y su exportación se filtran por el número activo. Esta diferencia es intencional y debe mostrarse antes de exportar.
- Si se cambia de número, el usuario debe distinguir «todos los contactos» de «leads capturados por esta línea».
- Un lead sin asociación inequívoca con una línea necesita una categoría «sin asignar» o una explicación; no debe mezclarse silenciosamente con el CSV de otra línea.
- El formulario para personalizar datos capturados automáticamente está fuera de este rediseño; no se propone cambiar el modelo de captura en esta etapa.

**Hueco:** los nombres de las pantallas no expresan su alcance. La propuesta es poner una etiqueta de alcance bajo el título: «Contactos · compartidos en el espacio» o «Leads · línea B1». Para CSV, repetir el alcance en la pantalla de confirmación y en el nombre sugerido del archivo.

## Recorrido E — Campaña, plantilla y respuesta rápida

1. El administrador selecciona el número operativo.
2. Crea una campaña, elige una plantilla aprobada de la WABA de ese número y carga destinatarios.
3. Revisa opt-out, consentimiento, variables y recuento antes de programar/enviar.
4. Pausa, reanuda o cancela y revisa destinatarios fallidos.
5. En atención diaria, el agente usa respuestas rápidas. Una respuesta Flow debe pertenecer a la WABA de la línea del hilo; una respuesta de texto puede ser compartida.

**Hueco:** campaña y envío masivo tienen alto impacto operativo, pero compiten visualmente con ajustes y administración. El resumen final debe mantener la misma línea y destinatarios elegidos; si cambia la WABA o el número, invalidar la selección y explicar por qué.

## Recorrido F — Crear y mantener un Flow

1. El administrador entra a WhatsApp y elige la WABA que administra.
2. Abre Flows, crea o edita una versión, compone pantallas con contenido y preguntas, y consulta JSON solo como herramienta secundaria.
3. Guarda borrador, sincroniza con Meta, valida errores, publica y, si procede, retira una versión.
4. Crea/usa una respuesta rápida que referencia ese Flow.
5. En un chat, solo aparece cuando el Flow es compatible con la WABA del número de la conversación.

**Huecos:** los Flows viven dentro de «WhatsApp», pero se comportan como automatizaciones y se envían desde Conversaciones. El usuario puede perder el hilo mental entre crear, publicar, asociar una respuesta rápida y enviar. La futura navegación debe enlazar estos pasos y mostrar el estado de publicación y la cuenta propietaria en cada uno.

## Recorrido G — IA y handoff

1. El administrador ve salud del proveedor, modo global, consumo, presupuesto, respuestas usadas y errores.
2. Configura conocimiento, comportamiento, prueba y automatizaciones desde secciones distintas.
3. Deja la IA inicialmente en sugerencias, prueba preguntas reales y revisa confianza/handoff.
4. Un hilo que requiere persona entra a Conversaciones con marca de handoff y agente responsable.

**Hueco de modelo:** IA, conocimiento, horarios, contactos y algunas reglas son compartidos en el workspace, mientras que envío y llamada dependen del número. En el panel debe decir «Configuración del espacio» para que no se interprete que cambiar de teléfono cambia el prompt o la base de conocimiento.

## Recorrido H — Equipo, horarios, ausencia, sesiones y notificaciones

- El administrador crea usuarios y limita números permitidos.
- El agente define disponibilidad; el administrador revisa quién está conectado y qué sesiones están activas.
- Horario de negocio y ausencia manual son controles diferentes. La ausencia temporal debe estar a mano, con alcance y estado visibles.
- Preferencias de sonido, push y dispositivo se configuran por cuenta; los eventos deben identificar línea y destinatario de forma consistente.
- En móvil el agente usa Inicio, Bandeja, Sesiones y Más; el administrador ve Inicio, Bandeja, Contactos, Leads y Más. «Más» repite el menú completo.

**Huecos:** separar ajustes de cuenta personal de operación del equipo; explicar si ausencia afecta IA, llamadas o mensajes; en avisos incluir el nombre corto de la línea, no solo el contacto.

## Recorrido I — Operación, salud y fallos

Se simularon estos cortes sin ejecutar operaciones reales:

| Situación | Respuesta esperada de producto |
|---|---|
| No hay número activo o la persona no tiene permiso sobre él | Bloquear el envío y mostrar qué selector o administrador puede resolverlo. |
| Token de una WABA inválido | Marcar esa WABA como problema; no usar credenciales de otra cuenta como fallback. |
| Servicio de llamadas caído | Mantener el resto del panel disponible; desactivar llamada y mostrar estado. |
| Llamada entrante sin agente elegible | Registrar como perdida/rechazada según política, y añadir una nota visible en la conversación. |
| Plantilla sin aprobar o Flow sin publicar | No ofrecer el envío; explicar el estado y enlazar a la cuenta WABA correcta. |
| En selección masiva hay ventanas abiertas y cerradas | Mostrar cuántos reciben respuesta rápida, cuántos requieren plantilla y cuáles se omiten antes del envío. |
| Sesión vencida durante un formulario | Conservar los datos que se puedan conservar y enviar a iniciar sesión con un aviso; no simular éxito. |
| La persona cambia número con un chat abierto | Cerrar el contexto del chat anterior, informar el número nuevo y evitar enviar desde una línea distinta por accidente. |
| Meta responde con límite, pago o permiso faltante | Traducir el error a un siguiente paso y mostrar qué WABA/número lo reportó. |

## Hallazgos priorizados

| Prioridad | Hallazgo | Evidencia | Decisión de diseño propuesta |
|---|---|---|---|
| P0 | No siempre es obvio si un dato es del workspace, la WABA, el número o el chat. | Selector global por número; selector local WABA en Admin → WhatsApp; secciones con scopes distintos. | Un único indicador persistente de contexto operativo y una etiqueta de alcance bajo cada título. La WABA administrada queda marcada como selección local. |
| P0 | El dashboard dice «En todos los números activos» aunque sus métricas usan el número activo. | `admin-dashboard.controller.ts` filtra por `req.activeNumber`; `dashboard.page.ts` muestra texto agregado. | Mantener la métrica por número y decir «En [línea activa]». Agregar métricas de todas las líneas solo en una vista de consolidado explícita. |
| P1 | Cambiar número redirige siempre al resumen sin un paso siguiente. | `App.switchNumber()` pone dashboard como `redirectTo`. | Conservar esa protección ante hilos cruzados; después del cambio mostrar confirmación de contexto y acceso directo a la bandeja del número elegido. |
| P1 | El menú de administrador presenta muchas rutas al mismo nivel. | Shell enumera bandeja, contactos, tags, respuestas, reglas, plantillas, campañas, reportes, leads, WhatsApp, IA y operaciones. | Reagrupar por trabajo con secciones plegables y nombres orientados a tareas. Mantener el menú reducido del agente. |
| P1 | La bandeja concentra filtros, chips, acciones por fila y operaciones masivas. | Filtros de estado, asignación, etiqueta, ventana, no leídas y archivo; menú masivo con envíos y acciones administrativas. | Mostrar 3–4 filtros frecuentes; mover el resto a filtros avanzados. Separar «Atender» de «Acciones de lote» y mostrar elegibilidad por ventana antes de confirmar. |
| P1 | Los Flows están separados entre configuración de WhatsApp y respuestas rápidas/conversaciones. | Creador dentro de `admin-whatsapp.page.ts`; envío desde `agent-conversation.page.ts`. | Una sección «Mensajes y Flows» con pasos vinculados: diseñar → publicar → asociar → enviar. No duplicar formularios ni lógica. |
| P1 | El hilo de conversación muestra demasiado dato pequeño en una pantalla operativa crítica. | `agent-conversation.page.css` usa tokens 7–11 para etiquetas, fecha, estado y controles del chat. | Jerarquía legible: cuerpo del mensaje 14–16 px, metadatos 11–12 px y acciones de alto contraste; validar con Grande/Muy grande. |
| P1 | El estado de envío depende de ventana, opt-out, asignación, WABA y número. | Compositor, filtros de 24 h y validaciones de Flow/plantilla. | Un panel de estado del destinatario y del canal junto al compositor; la acción primaria cambia según la condición y explica el motivo. |
| P2 | Contactos y leads tienen alcances distintos y el cambio de línea altera el CSV. | Contacto es recurso compartido; endpoints de leads filtran por `req.activeNumber`. | Poner el alcance en título, filtros, exportación y archivo CSV. |
| P2 | Ajustes personales, disponibilidad del equipo, horario y ausencia se perciben como un mismo «estado». | Cuenta, Equipo, Horarios y control de llamadas/ausencia están en lugares distintos. | Separar «Mi cuenta», «Disponibilidad del equipo» y «Horario/ausencia», mostrando efectos de cada estado. |
| P2 | Los controles operativos críticos no siempre identifican el número. | Recepción de llamadas está en la topbar; selector de número es global. | Mostrar la línea que origina una llamada o política de recepción; confirmar la línea antes de acciones salientes. |
| P2 | No hay prueba E2E que recorra los pasos por rol, dispositivo y escala tipográfica. | `docs/auditoria-panel.md` señala ausencia de runner E2E y de inspección visual reciente. | Agregar una matriz de verificación después de aprobar el diseño: roles, WABAs/números, 390/768/1440 px, temas y fuente. |

## Única propuesta de rediseño

Mantener Angular y las rutas, pero organizar el shell por tareas y dar al contexto de canal una presencia fija.

### 1. Shell y contexto

- Encabezado persistente: **Trabajando en** `WABA · línea · teléfono`, con selector compacto y buscable cuando haya varias opciones.
- Al seleccionar una línea, conservar la regla segura de ir al resumen; mostrar «Cambiaste a [línea]» y un botón «Abrir conversaciones».
- En cada módulo, una etiqueta breve declara alcance: «Espacio», «WABA [nombre]» o «Línea [nombre/teléfono]».
- Dentro de una conversación, la línea de origen permanece al lado del nombre del contacto.
- En administración de WhatsApp, separar visualmente «Cuenta que estoy administrando» de «Número operativo global»; aclarar que el selector local no cambia el global.

### 2. Navegación por intención

**Administrador**

1. **Atender:** Resumen, Conversaciones, Sin asignar.
2. **Clientes:** Contactos, Leads.
3. **Mensajes:** Respuestas rápidas, Plantillas, Campañas, Flows.
4. **Automatización:** IA, Reglas de respuestas, Horarios y ausencia.
5. **Canales y equipo:** WhatsApp/WABA, Equipo, Sesiones.
6. **Sistema:** Reportes, Servicio, Bitácora, Respaldos.

**Agente**

1. **Mi trabajo:** Resumen, Conversaciones, Sin asignar, Sesiones.
2. **Mi cuenta:** Perfil, notificaciones, apariencia, seguridad.

En móvil, conservar cuatro accesos directos y «Más», pero presentar el resto agrupado por estas mismas secciones, no como una lista larga plana.

### 3. Bandeja y conversación

- Bandeja por defecto: bandejas rápidas **Mías**, **Sin asignar**, **Sin leer** y **Todas permitidas**; filtros avanzados plegables.
- En las filas, mantener sin leer, estado y un chip pequeño pero textual para «24 h»/«Plantilla»; handoff y baja se muestran con etiquetas independientes.
- Acciones de lote aparecen tras seleccionar; envíos quedan separados de cambios de estado/etiquetas y muestran la línea, elegibilidad y omisiones antes de confirmar.
- El hilo prioriza mensajes y compositor; metadatos secundarios y acciones peligrosas quedan en el panel lateral/drawer. Llamadas e historial conservan estados claros y el número de origen.

### 4. Resúmenes por tipo de trabajo

- **Resumen operativo:** datos del número activo y tareas urgentes.
- **Resumen de WABA:** salud, plantillas, Flows y recursos de la cuenta seleccionada.
- **Configuración del espacio:** IA, reglas, contactos, equipo y horarios globales.
- Los títulos y tarjetas declaran su alcance; no se infiere por el último selector tocado.

## Criterios para dar por lista la siguiente fase

La fase de diseño/código debe considerarse completa solo si la simulación se repite sin huecos en estos casos:

1. Admin con dos WABA y tres números cambia de canal y siempre identifica el ámbito antes de operar.
2. Cambiar línea no deja hilos, filtros ni modales del número anterior; permite entrar a la bandeja del nuevo número con un solo paso visible.
3. Agente sin permiso nunca ve ni recibe badges/notificaciones de una línea ajena.
4. Conversación abierta y cerrada llevan al tipo de envío correcto; un Flow/plantilla de otra WABA no se presenta como elegible.
5. Contactos globales y leads/CSV por número quedan claramente diferenciados.
6. En llamadas entrantes/salientes se sabe qué agente, teléfono y WABA participan; la caída de Call Service no bloquea el resto.
7. Móvil 390 px, tablet 768 px y escritorio 1440 px sin scroll horizontal; claro/oscuro y fuente normal/Grande/Muy grande legibles.
8. Foco, teclado, Escape, lectores de pantalla, mensajes de carga/error/vacío y reduced motion tienen un camino equivalente.

## Fuentes revisadas

- `frontend/src/app/app.html`, `app.ts` y `app.css` — shell, selector de número, navegación, móvil, notificaciones y cambio de línea.
- `frontend/src/app/app.routes.ts` — rutas de administrador y agente.
- `frontend/src/app/dashboard.page.ts` y `src/controllers/admin-dashboard.controller.ts` — alcance y copy de métricas.
- `frontend/src/app/admin-inbox.page.ts` y `agent-inbox.page.ts` — filtros, estados y acciones.
- `frontend/src/app/agent-conversation.page.ts` y `agent-conversation.page.css` — envío, llamadas, medios, notas y legibilidad.
- `frontend/src/app/admin-whatsapp.page.ts`, `admin-templates.page.ts`, `admin-quick-replies.page.ts`, `admin-campaigns.page.ts` y `whatsapp-flow-builder.component.ts` — WABA y mensajería.
- `frontend/src/app/admin-ai.page.ts`, `admin-leads.page.ts`, `admin-users.page.ts`, `admin-hours.page.ts`, `account.page.ts`, `sessions.page.ts`, `admin-reports.page.ts`, `admin-logs.page.ts`, `admin-backup.page.ts`, `admin-system.page.ts` — administración y operación.
- `docs/auditoria-panel.md`, `docs/multi-waba-implementation.md`, `docs/multinumero.md` y `docs/guia-uso.md` — decisiones previas y comportamiento esperado.

## Estado de esta fase

Esta entrega documenta la simulación y una única propuesta coherente. **No modifica código ni estilos, no cambia Angular y no despliega nada.** La siguiente fase comienza después de revisar esta propuesta y repetir la validación en navegador con cuentas de prueba.
