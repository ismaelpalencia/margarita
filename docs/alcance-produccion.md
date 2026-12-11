# Margarita: alcance de producto y producción

**Revisión:** 9 de diciembre de 2026. Este documento describe el código y registra una verificación puntual de la producción de Palencia realizada en esa fecha. La disponibilidad continua de WhatsApp, llamadas, IA y almacenamiento depende de las cuentas y servicios configurados.

Margarita 2.1 reúne mejoras de operación multi-WABA, respuestas rápidas con alcance por cuenta y herramientas de conversación para emojis y stickers. La analítica de mensajes enviados/entregados de WABA es una consulta agregada e independiente; no sustituye los estados individuales. Embedded Signup, registro de número y Flow Data Endpoint siguen pendientes y no deben anunciarse como terminados. La simulación de sus escenarios y riesgos está en [`simulacion-implementacion-mejoras-meta.md`](simulacion-implementacion-mejoras-meta.md). La previsualización genérica de plantillas queda descartada hasta que Meta ofrezca un contrato soportado.

La landing pública muestra Margarita 2.1, con respuestas rápidas ligadas a WABA, operación multi-WABA/número, Flows, emojis/stickers y llamadas condicionadas a la configuración. La página viva `/novedades` coincide con `src/content/releases.ts`. El acceso ya usa el portal compartido `app.margaritaapp.org`; se quitó la narrativa de un dominio por negocio. El alta sigue siendo asistida: no presenta registro público multi-tenant ni trial automático, porque esas funciones no están disponibles al público.

## Producción verificada el 9 de diciembre de 2026

- La app de Palencia está en [`https://app.margaritaapp.org`](https://app.margaritaapp.org); `/health` respondió 200 y la raíz redirigió a `/auth/login`.
- Railway reportó el despliegue activo como exitoso, con el commit `c5e49e5`. Las 68 migraciones estaban aplicadas y no había migraciones pendientes; los workers de webhooks y campañas iniciaron.
- El filtro de logs HTTP para respuestas 4xx/5xx no encontró entradas en la consulta revisada. Los logs recientes muestran un aviso informativo de una solicitud sin `Origin`; no apareció como error HTTP.
- El endpoint nuevo de Meta respondió 200 al desafío de verificación con el token configurado. El dominio anterior `palencia.margaritaapp.org` fue retirado de Railway.
- La prueba de R2 desde el contenedor de producción completó subida, lectura y borrado de un objeto temporal. Esta prueba no sustituye la monitorización continua ni confirma la disponibilidad de todos los objetos del cliente.
- Se verificó el estado del plan PRO del workspace Palencia. Stripe no está habilitado en esa producción: el checkout de prueba existe en el código, pero no se encontraron variables de Stripe configuradas allí.

Estas comprobaciones describen el estado observado en ese momento; no equivalen a una prueba completa de envío/recepción con cada WABA ni de llamadas reales.

Los precios y límites comerciales se mantienen en [`precios.md`](precios.md). Para dar de alta un negocio usa [`configuracion-por-negocio.md`](configuracion-por-negocio.md).

El control de planes está modelado por workspace. La instalación existente se inicializa como Pro y los workspaces creados por Ops pueden quedar pendientes de pago. El código contempla iniciar un trial de 14 días con tarjeta por Stripe Checkout, administrar tarjeta/cancelación por Customer Portal y sincronizar eventos mediante webhook firmado; estas funciones requieren configurar Stripe y no están habilitadas en la producción de Palencia. Los avisos de término de prueba y renovación aparecen en el panel seis días antes; Margarita no envía correos. Ops debe provisionar primero workspace y administrador; no existe alta pública. El administrador ve plan, vigencia y uso desde Resumen, con detalle en Estado del sistema; el panel del negocio no tiene controles comerciales. Los límites mensuales compartidos por usuarios de un workspace son: 300/2,000/8,000 respuestas de IA; 200/1,000/5,000 envíos individuales de plantillas; 0/1,000/5,000 destinatarios de campañas; y 0/100/500 minutos de llamadas para Autoservicio/Negocio/Pro. El presupuesto de IA inicial es 10 % del precio mensual antes de IVA y se compara con el consumo real mediante `AI_USD_TO_MXN_RATE` (por defecto 20). Usuarios activos tienen topes 2/6/16 y números activos 1/1/5. Los WABA no tienen cuota separada: se cuentan sus números activos. RAG permanece fuera de todos los planes hasta terminarse. Una baja manual solicitada antes del vencimiento se programa al siguiente periodo y exige reducir usuarios/números a los máximos del plan. El Customer Portal solo admite actualizar método de pago y cancelar; Ops cambia precios en Stripe para mantener cobro y límites sincronizados. Los reportes de servicio y uso de IA requieren `advancedReportsEnabled` (Pro). El vencimiento detiene envíos salientes, campañas, llamadas y respuestas de IA, pero conserva consulta de historial y recepción de datos; no borra datos. En `PENDING_PAYMENT` se permite conectar/sincronizar un número para habilitar un trial futuro, pero no enviar mensajes.

Las capacidades Meta actuales y la simulación de próximos endpoints están en [`simulacion-endpoints-meta.md`](simulacion-endpoints-meta.md). El reporte enumera las funciones existentes, la analítica agregada y las capacidades de Flows/Embedded Signup que siguen pendientes.

## Estado real del producto

Margarita es una aplicación web para operar WhatsApp Business Cloud API con un equipo. Puede desplegarse como instalación individual o como una plataforma compartida con varios workspaces. El panel operativo actual es Angular; Express/TypeScript controla rutas, sesión, permisos, lógica e integraciones.

La aplicación puede recibir mensajes y estados desde el webhook firmado de Meta, mostrar conversaciones y contactos, asignar hilos, responder con mensajes/medios/plantillas y registrar seguimiento. Campañas, IA, llamadas, notificaciones y almacenamiento externo requieren sus respectivas configuraciones y aceptación del cliente.

El código permite varias WABA por workspace, nombre descriptivo por cuenta, selección administrativa e identificación de la WABA junto a cada teléfono. El selector de operación cambia y verifica el número activo antes de abrir su resumen. Las respuestas rápidas pueden limitarse a una WABA o compartirse; Flows, plantillas y operaciones asociadas validan la cuenta del número. El aislamiento por WABA incluye webhooks de mensajes y llamadas. En esta revisión se verificó el webhook de Meta de Palencia, no la conexión de todas las WABA que pudiera registrar un futuro cliente.

**Multi-tenant está en etapa operativa inicial, no de autoservicio.** La base permite varios workspaces; el login carga el workspace del usuario y las operaciones de negocio se limitan a ese contexto. Un webhook central firmado se separa por WABA, valida los números asociados y encola cada unidad individualmente. El worker vuelve a validar antes de invocar el handler. Las rutas internas de Ops permiten crear un workspace y su administrador, listar clientes, inspeccionar suscripciones Meta y suscribir/revisar cada WABA con la aplicación central. Actualmente Ops provisiona el espacio y la persona administradora del negocio registra en el panel su WABA ID y token de integración; el token se cifra al guardarse, y soporte no debe pedirlo por correo o mensajería. El flujo está en [operacion-multitenant.md](operacion-multitenant.md). No se implementó Embedded Signup, dominios por cliente ni pertenencia de un usuario a varios workspaces; la conexión de WABA sigue siendo manual. El código de Stripe Checkout para prueba de 14 días, webhook y Customer Portal está implementado, pero requiere configuración y validación de Stripe. No está habilitado en la producción de Palencia ni se ofrece como trial público. Ops administra los planes. No considerar habilitado un despliegue compartido para clientes reales hasta ejecutar los controles de aceptación, restauración y seguridad allí descritos.

La landing presenta “Margarita 2.1” como etapa de evolución del producto y publica las capacidades en [`/novedades`](https://margaritaapp.org/novedades) desde `src/content/releases.ts`; la página pública fue comprobada y coincide con esa fuente. El acceso compartido apunta a `app.margaritaapp.org`; no se asignan dominios por cliente. La alta y la conexión de WABA continúan asistidas mientras Embedded Signup y el registro público sigan pendientes. La etiqueta 2.1 no equivale a un número de versión del servidor: el panel muestra la versión y el commit reportados por cada instalación.

## Funcionalidades disponibles en el código

- Bandeja de administración/agente, conversación, asignación, toma/cierre, notas internas y eventos en vivo.
- Contactos, etiquetas, bajas, consentimiento declarado, bloqueo y acciones masivas.
- Mensajes de texto y multimedia, plantillas aprobadas por Meta, botones/listas cuando corresponden, respuestas rápidas y campañas controladas.
- Diagnóstico de Coexistence por teléfono (incluye el valor booleano de `is_on_biz_app`), visualización de bloqueos de envío reportados por la salud de WABA y persistencia de nuevos mensajes enviados desde WhatsApp Business App mediante `smb_message_echoes`. Esto no habilita por sí mismo Coexistence: el número debe completar Embedded Signup de Meta y el webhook debe tener suscritos los campos requeridos. La importación de historial y sincronización inicial de contactos todavía no están implementadas.
- Los adjuntos multimedia recibidos por WhatsApp y los adjuntos multimedia que manda el equipo se analizan con ClamAV antes de mostrarse en el panel o enviarse a Meta. Si el escáner falta o no responde, el archivo se bloquea y el mensaje permanece; la operación de texto sigue disponible.
- El compositor inserta emojis en el mensaje, permite enviar stickers estáticos WebP y reutilizar los stickers recientes de la conversación; los recibidos se guardan y se muestran en la conversación y galería de medios.
- La administración puede desactivar una WABA, pero aún no tiene una acción de desvinculación lógica ni de borrado físico. No se debe borrar manualmente la fila: los números se relacionan con conversaciones, campañas y otros datos históricos.
- Analítica Meta agregada de mensajes enviados y entregados de la WABA activa, consultada junto con costos y llamadas; los errores parciales de Meta se aíslan por fuente.
- En una conversación, la selección de plantilla muestra las variables requeridas por cuerpo, encabezado y botón con enlace. El servidor conserva la validación del envío.
- Las respuestas rápidas se pueden crear, editar, activar, desactivar y eliminar desde administración. El borrado afecta la plantilla guardada del espacio, no mensajes ya enviados.
- Texto, botones y listas de respuesta rápida pueden limitarse a una WABA o marcarse como compartidos; en el chat se combinan los dos alcances disponibles. Las respuestas previas siguen compartidas.
- Usuarios, roles de administrador/agente, sesiones, auditoría, reportes, configuración y respaldos. En Administración, WhatsApp y Sistema agrupan sus tareas en pestañas dentro de la misma ruta; no cambia el contrato de sus formularios ni endpoints.
- Preferencia Normal/Grande/Muy grande con escala más perceptible en mensajes y controles de escritura, sin escalar imágenes. El panel de conversación usa más altura disponible y los controles para grabar/revisar audio se mantienen compactos; las vistas previas usan el alto visible de la pantalla.
- Respuesta automática opcional cuando no hay agentes habilitados para el número en estado disponible/en atención ni administradores con sesión activa, con activación manual para ausencias planificadas. Tiene mensaje y límite de repetición separados del horario comercial; si la regla de fuera de horario ya respondió, se evita duplicar mensajes.
- IA configurable con conocimiento, personalidad/instrucciones acotadas, modos de sugerencia/respuesta, límites, presupuesto y handoff. En esta rama, una bienvenida de saludo exacto puede enviar texto + Flow por número, y una FAQ asociada a una WABA puede producir una respuesta de IA con CTA de Flow. En Sugerencias, la persona aprueba el envío compuesto desde la conversación.
- Desde una conversación de administración se puede reiniciar, con confirmación, la elegibilidad de reglas por palabra/frase para ese chat y número. El siguiente mensaje entrante vuelve a probar las reglas activas; se elimina el avance temporal de un flujo guiado si existe, se conservan mensajes/leads y no se modifica la bienvenida. Requiere aplicar `20261207190000_keyword_flow_conversation_reset`.
- Llamadas entrantes y salientes de WhatsApp, sujetas a activación y configuración de Meta, Margarita, Call Service y TURN.
- El footer común del panel muestra versión y commit del build en ejecución a agentes y administradores. Los datos vienen de `/panel/shell`; no acreditan por sí mismos que Meta o los servicios externos estén disponibles.
- La interfaz de llamada está disponible en el panel de administración y de agente; muestra llamadas entrantes/activas y permite minimizar la ventana sin perder los controles.
- Administración de WhatsApp Flows de Meta: sección dedicada, editor visual de pantallas con encabezados, texto explicativo, notas y campos ordenables; permite formato básico en texto y muestra el orden en la vista previa. El diseñador incluye una simulación local navegable que prueba campos obligatorios y no envía respuestas a Meta. También incluye identificadores compatibles, propuesta editable con IA, consulta de validaciones y biblioteca con búsqueda/filtros. La cuenta WABA seleccionada se mantiene al consultar u operar Flows y catálogos. Los borradores compatibles se editan o eliminan; los publicados se clonan como nueva versión o se retiran. El envío desde las conversaciones y la visualización de respuestas estructuradas dentro del mensaje están disponibles.
- Las respuestas rápidas pueden guardar una referencia a un Flow publicado junto con el texto y el botón que verá el cliente. Administración consulta Flows compatibles; el envío individual vuelve a validar estado, permisos, contacto y ventana de 24 horas.
- El selector de número agrupa teléfonos por WABA, requiere aplicar el cambio, verifica la línea persistida y vuelve al resumen correspondiente. Muestra los mensajes sin leer por número; los avisos en vivo y push identifican el número asociado.
- La bandeja, exportación CSV y borrado masivo de leads se limitan al número activo. Los registros históricos sin número inferible se conservan en una vista separada para no atribuirlos a una línea incorrecta.
- La pantalla de Leads muestra adquisición por número activo y periodo (hasta 90 días): conversaciones de primer contacto, mensajes entrantes, palabra inicial y referencias de anuncio/publicación cuando Meta las entrega. Una conversación existente no vuelve a contar como lead nuevo. Esta métrica no equivale a la lista de leads capturados: esa lista conserva su lógica de captura por datos compartidos, formulario o alta manual. No se estima fuente publicitaria a partir de una palabra como COMPRA ni se calcula ROI sin gasto/ventas.
- Las reglas de campaña pueden añadir un formulario web de solicitud de cita por número. El enlace se emite por conversación con token opaco, expira en siete días, acepta un envío y se asocia al lead y chat de origen; los campos capturados son servicio, fecha y horario preferidos, nombre y comentario opcional. No verifica disponibilidad, no crea una reserva y no confirma la cita: el equipo debe responder por WhatsApp. Requiere aplicar `20261211100000_lead_capture_pages` y probar una regla con un número de prueba.
- Cada agente puede tener números permitidos; el servidor comprueba asignación y permiso vigente al reclamar conversaciones y consultar llamadas o medios. La lista vacía conserva el acceso a todos los números del espacio.
- Los indicadores de «Sin asignar» y los dashboards del agente siguen el número activo; los contadores enviados en vivo se desglosan por línea y respetan los números permitidos al agente.
- El trabajo visual en curso aplica una capa editorial al shell, resumen, bandeja y conversación (contexto de línea, navegación, tipografía y superficies) sin modificar rutas ni reglas operativas; requiere revisión visual en navegadores y tamaños reales antes de considerarse validado en producción.
- Las notificaciones push se envían a suscripciones vinculadas al usuario activo: administradores reciben rutas de administración y agentes reciben mensajes de conversaciones asignadas, respetando sus números permitidos. El historial de la campana del panel queda aislado por usuario y rol; no es un historial compartido en el navegador.
- Las bandejas de admin y agente muestran de forma compacta si sigue abierta la ventana de 24 horas y permiten filtrar por ese estado. La selección múltiple permite enviar respuestas rápidas activas a los chats elegibles; las conversaciones fuera de ventana se omiten y necesitan una plantilla aprobada.

No se incluye grabación ni transcripción. Meta cobra aparte mensajes y llamadas; Cloudflare TURN e IA pueden generar cargos por consumo. No se ofrece soporte 24/7 ni desarrollo a medida en los planes de lista.

## Arquitectura

```text
WhatsApp ↔ Meta Cloud API → webhook firmado → Express/TypeScript → Prisma/PostgreSQL
                                                 ↕ Socket.IO
                                        Panel Angular (`frontend/`)

Navegador ↔ WebRTC/WSS ↔ `services/calls` ↔ Meta Calling API
                                ↕
                        Cloudflare Realtime TURN
```

- `src/`: servidor Express, rutas, middlewares, controladores, servicios, trabajos, validaciones y vistas.
- `frontend/`: panel Angular autenticado. Es el panel operativo principal; las vistas se cargan bajo demanda por ruta para reducir descarga y parseo inicial. Las rutas públicas permanecen iguales.
- `prisma/`: schema y migraciones versionadas.
- `services/calls/`: servicio Node independiente para señalización y ciclo de llamadas. Margarita conserva usuarios, permisos, workspace, conversación, historial y auditoría. Calls no debe escribir directamente en tablas cifradas ni persistir SDP/tokens.
- `landing/`: sitio comercial estático generado por `npm run landing:build`.
- **EJS sigue activo** para `/setup`, determinadas páginas públicas/acceso y compatibilidad. No se debe retirar una vista por no aparecer en Angular; revisa sus rutas y `res.render` antes de proponer limpieza.

### Modelo multi-tenant

La base actual permite alojar varios `Workspace` en una instalación compartida. Sesiones, permisos y consultas operativas se resuelven con el workspace asociado al usuario autenticado. Los webhooks entrantes se verifican con el secreto de la aplicación Meta central; cada entrada se vincula por WABA y por los `phone_number_id` conocidos, se encola por separado y se vuelve a validar en el worker. Un evento que mezcle teléfonos de distintas WABA, use una cuenta/número inactivo o no coincida con el registro se rechaza sin asignarlo a otro negocio. La tabla de cola conserva la relación de tenant y evita reinsertar entregas idénticas.

El operador puede provisionar workspaces y administradores, consultar tenants y reconciliar la suscripción de una WABA a la aplicación central a través de la herramienta local Margarita Ops. Las rutas `/internal/ops/*` requieren `PLATFORM_OPS_TOKEN` (aceptan `OPS_API_TOKEN` por compatibilidad), no son rutas de sesión web y tienen limitación de solicitudes. La herramienta CLI no está en este repositorio.

Esto no es todavía autoservicio comercial: Embedded Signup no está implementado, los WABA se conectan desde el panel de cada workspace y luego el operador confirma la suscripción central; Ops provisiona los tenants y gestiona los planes. Stripe Checkout/Portal están implementados en código, pero no están configurados en la producción revisada. Un usuario pertenece a un solo workspace; no hay dominio personalizado ni aislamiento físico de base por cliente. Antes de compartir una instancia con clientes se requiere ejecutar la aceptación con tenants de prueba, aplicar migraciones, verificar respaldos/restauración, confirmar que los secretos de Ops no llegan al navegador y validar cada WABA real. El flujo operativo está en [`operacion-multitenant.md`](operacion-multitenant.md).

## Funciones de llamadas

La integración del servicio está implementada, pero solo opera cuando se despliega y configura. El webhook público sigue pasando por Margarita y debe tener la suscripción `calls`; Calls recibe eventos internos autenticados. Meta transporta el audio; Cloudflare TURN facilita conectividad cuando la ruta directa falla, no es un SFU.

La recepción entrante usa una sesión global del panel y no requiere tener abierta la conversación. Se prioriza al agente asignado si está disponible; un administrador con acceso al número puede atender como alternativa. Si no hay una sesión web conectada, se intenta Web Push y se mantiene la llamada pendiente brevemente para que el usuario abra la PWA; si nadie la abre dentro de la ventana de Meta, se rechaza y se registra como perdida. Push no garantiza contestar con la PWA cerrada. La llamada saliente requiere permiso de llamadas concedido. Las pruebas con número real, red/TURN y credenciales del negocio son necesarias antes de habilitar producción.

No hay grabación, transcripción ni recepción negociada con PWA cerrada. Revisa [`../services/calls/README.md`](../services/calls/README.md) para variables, endpoints, límites y pruebas manuales.

## IA y RAG

La IA existente permite configurar proveedor/modelo, conocimiento de negocio, instrucciones, límites, presupuesto, confianza, modo y reglas de handoff. Se recomienda iniciar en modo **Sugerencias** y probar casos anonimizados antes de habilitar respuestas automáticas. El coste del proveedor no se debe presentar como ilimitado ni como incluido fuera del límite acordado.

La personalidad cambia el estilo, no la evidencia: la IA sigue limitada al conocimiento disponible y a sus reglas de handoff. La bienvenida se configura por línea, con disparadores de saludo exacto, mensaje y Flow publicado de la WABA asociada; tiene un interruptor propio, independiente del modo IA y de los interruptores de flujos locales. La pausa individual de IA tampoco la detiene: la bienvenida es una acción configurada aparte, aunque sí respeta baja, bloqueo, horario, estado abierto, ventana de 24 horas y validación del Flow. Se envía como máximo una vez por conversación, cuando entra un saludo coincidente y aún no se había enviado bienvenida, también en conversaciones existentes; después de continuar un flujo guiado ya activo. Una asociación FAQ→Flow se guarda por entrada y WABA y solo se considera si la recuperación manual devuelve una única entrada; si RAG está activo para el número, esta acción no toma prioridad. En horario de atención, el orden es: baja, continuación de un flujo guiado activo, regla por palabra/frase, bienvenida, acción FAQ→Flow, nuevo flujo guiado, flujo local legacy, ausencia y respuesta IA ordinaria. Por mensaje entrante puede salir como máximo una respuesta automática. **Fuera de horario, prevalece la respuesta configurada de fuera de horario y no se evalúan reglas por palabra ni bienvenida general.**

Las reglas de campaña agregan una palabra o frase por número, con mensaje y Flow propios, sin reemplazar la bienvenida general. Se evalúan solo sobre el primer mensaje entrante de la conversación, después de continuar cualquier flujo guiado activo y antes del saludo general. La frase debe coincidir como secuencia completa de palabras; si coinciden varias, gana la más específica (más larga). Un disparador de campaña evita que se ejecute otra ruta automática en ese mensaje. El administrador debe verificar el texto, la publicación del Flow y la WABA asignada antes de activarla.

En modo Sugerencias, la tarjeta muestra el Flow asociado y ofrece “Enviar respuesta + Flow” como aprobación explícita; “Usar sugerencia como texto” sigue disponible. En AUTO, el Flow solo se envía si la decisión existente de confianza, límites, presupuesto, contacto y ventana permite responder. Antes de enviar se comprueba otra vez que el Flow siga publicado en la WABA del número. Si el mensaje supera 1024 caracteres, no se envía como Flow. Los resultados `nfm_reply` siguen visibles en el historial; no se convierten en leads/contactos ni se mandan de vuelta a la IA.

La bienvenida/Flows requiere `20261206120000_ai_welcome_and_flow_actions`; las reglas por palabra requieren además `20261206150000_ai_keyword_flows`. Ambas estaban aplicadas en la producción de Palencia en la revisión del 9 de diciembre; otras instalaciones deben aplicar las migraciones pendientes antes de habilitar esas funciones. La conexión con Meta y una campaña real deben probarse con una WABA/número de prueba. RAG no se asocia automáticamente a las reglas de campaña. Consulta [`guia-automatizaciones.md`](guia-automatizaciones.md) para distinguir cada ruta.

**RAG de documentos está implementado en esta rama detrás de opt-in, pero aún no habilitado en producción.** Admite TXT/Markdown, indexación en worker, texto cifrado, `pgvector`, selección compartida o por número, umbral de similitud y recuperación híbrida para sugerencias/respuestas automáticas. Se mantiene la búsqueda léxica cuando RAG está apagado, no hay evidencia suficiente o falla la recuperación. Requiere `AI_RAG_ENABLED=true`, `AI_EMBEDDINGS_ENABLED=true`, un proveedor HTTPS compatible y activar cada número desde IA → Conocimiento. No está integrado con los asistentes de Flows; no admite todavía PDF/DOCX/OCR. Antes de desplegar hay que validar la migración y restauración en una base desechable, probar proveedor/modelo y aislamiento entre números con casos reales anonimizados. No se debe vender como función disponible hasta completar esos gates. La simulación y el detalle están en [`simulacion-flows-ia-rag.md`](simulacion-flows-ia-rag.md). La revisión de navegación del módulo Automatización/IA y el criterio para usar RAG están en [`simulacion-panel-automatizacion-ia.md`](simulacion-panel-automatizacion-ia.md); RAG no es requisito para usar la IA actual. Si la tabla de precios incluye RAG en Pro, aclara esa condición comercial antes de contratar; la fuente de precios es [`precios.md`](precios.md).

## Límites funcionales

- Meta controla aprobación/categoría de plantillas, cuotas, calidad, permisos y cargos del canal; Margarita refleja estados, no garantiza entrega final.
- El indicador de 24 horas se calcula con el último mensaje entrante registrado. Antes de enviar, el servidor vuelve a aplicar los permisos, estado del contacto y ventana de cada conversación; una conversación puede fallar si su estado cambió desde que se cargó la bandeja.
- Los stickers salientes usan `POST /{phone-number-id}/messages` con el tipo `sticker`, después de subir el WebP a Meta. Se permiten stickers WebP estáticos de hasta 100 KB dentro de la ventana de 24 horas; el selector reciente toma stickers de la conversación abierta y no existe una biblioteca compartida ni soporte de stickers animados.
- La app no crea/aprueba plantillas ni sustituye Meta Business Manager.
- Un borrador de WhatsApp Flow no se puede enviar: debe pasar la validación de Meta y publicarse. El envío desde el chat sólo está disponible en conversaciones abiertas dentro de la ventana de 24 horas, para Flows publicados sin endpoint de intercambio de datos. Fuera de esa ventana se requiere una plantilla aprobada con botón Flow, cuyo envío aún no está implementado en Margarita. Meta exige verificar el negocio y mantener buena calidad para publicar y enviar Flows. La respuesta nativa se conserva cifrada en el mensaje y se muestra como campos en la conversación; no se transforma automáticamente en campos del contacto o lead. Los Flows que dependen de endpoints de intercambio de datos no se pueden usar todavía porque Margarita no implementa ese servidor. Los flujos guiados del módulo de IA son una función separada.
- El editor visual no debe guardar un diseño si encuentra componentes que no puede representar; los borradores incompatibles se mantienen en Meta y requieren otro editor. Para actualizar un publicado se crea un borrador separado; borrar es una acción irreversible reservada a borradores, mientras que retirar un publicado desactiva el uso futuro.
- El editor de Flows admite actualmente `TextHeading`, `TextBody` y `TextCaption`, además de campos existentes; conserva y permite reordenar estos bloques al editar borradores compatibles. Mantiene el límite local de 10 campos por pantalla y valida los límites de texto y el máximo de componentes de Meta. No incluye imágenes, contenido condicional, pantallas solo informativas ni edición de otros componentes aún no compatibles; esos borradores deben editarse en WhatsApp Manager para proteger su diseño.
- Las respuestas rápidas tipo Flow no se incluyen en acciones masivas ni en el compositor EJS antiguo. Solo se envían individualmente desde el panel Angular y dentro de la ventana de 24 horas; fuera de ella se requiere una plantilla Meta aprobada con botón Flow, cuyo envío aún no está implementado. Se guarda el ID del Flow, no su JSON; si se retira, el envío falla con un mensaje de estado y la respuesta debe actualizarse.
- No es CRM/ERP, facturación, pasarela de pago, agenda externa ni almacenamiento documental RAG.
- Los roles operan en el espacio; los números permitidos se configuran por agente. No hay una matriz independiente de permisos por acción.
- Las preferencias de sonido y avisos push/navegador son globales por usuario; aún no existe una preferencia para silenciar un número individual sin silenciar los demás.
- Algunos campos cifrados permiten búsqueda exacta, no búsqueda parcial general.
- Campañas requieren base legal/consentimiento, plantillas aprobadas, exclusiones y supervisión humana. La selección, importación manual, programación y envío vuelven a exigir un `optInAt` registrado y vigente, contacto activo y sin baja ni pausa. En Excel/CSV solo se consideran contactos existentes con permiso; no se crean contactos a partir de una lista sin consentimiento. Las filas excluidas quedan contadas en la campaña. El negocio debe conservar la evidencia del permiso; un campo del sistema no lo demuestra por sí solo.
- WhatsApp, proveedor de IA, Meta Calling, Cloudflare TURN, hosting y almacenamiento pueden cambiar sus límites y tarifas.

## Seguridad, datos y continuidad

- El servidor autentica sesiones y aplica roles en las rutas protegidas.
- Las revocaciones de sesiones de un administrador se limitan al workspace de su cuenta.
- Webhook de Meta valida firma cuando la app está configurada; producción requiere el secreto correspondiente.
- Campos sensibles se cifran en reposo; la clave `ENCRYPTION_KEY` y secretos de integración deben custodiase fuera de Git y respaldarse de forma segura.
- Acceso a archivos debe conservar autorización de sesión, workspace y relación con el recurso.
- Si no se puede leer el perfil del workspace, el panel devuelve error temporal y no aplica `COBRANZA` como valor alternativo. Se debe resolver la lectura/configuración antes de operar.
- Si Margarita no puede entregar un webhook de llamadas al Call Service, responde error para que Meta reintente; no persiste SDP en PostgreSQL. El Call Service confirma tras gestionar el evento y sincronizar su resultado con Margarita. Su máquina de estados es en memoria: un reinicio durante una llamada puede interrumpir la sesión y requiere observabilidad/conciliación; no se debe prometer continuidad durante reinicios.
- Si Meta no confirma un colgado en 30 segundos, se libera la sesión local, se muestra error y el historial queda como fallido con el motivo de confirmación ausente. El teléfono remoto podría seguir conectado; el operador debe verificarlo antes de volver a marcar.
- Antes del primer cliente siguen siendo obligatorias las pruebas aisladas de webhook repetido/perdido, reinicio del Call Service, colgado desde ambos lados, actualización de permisos durante llamada, turno de agentes y Call Service inaccesible. Los cambios descritos aquí no sustituyen esa aceptación real.
- Los adjuntos multimedia entrantes y los archivos multimedia que el equipo adjunta a conversaciones solo se sirven/envían tras un resultado `CLEAN` del daemon ClamAV privado. `PENDING`, `ERROR` o `BLOCKED` no permiten acceso. Los registros guardan estado y hash, no contenido ni firmas del antivirus.
- ClamAV debe actualizar firmas, estar limitado a red privada y tener límites compatibles con `MEDIA_MAX_BYTES`. La falta del servicio bloquea archivos, pero no detiene el webhook ni el resto del panel.
- El escaneo no es una garantía absoluta contra malware; se conservan controles de tamaño, autorización, `nosniff` y descarga segura.
- Las exportaciones CSV neutralizan valores de usuario que una hoja de cálculo podría interpretar como fórmula.
- No guardar tokens, SDP, TURN credentials ni credenciales de Meta en logs, capturas o reportes.
- Respaldos requieren volumen persistente, retención acordada, control de acceso y restauración de prueba en entorno desechable.
- El negocio debe definir consentimiento, bajas, finalidad, retención, exportación, borrado, responsable de cuenta y solicitudes de privacidad.

Antes de habilitar clientes, ejecutar el checklist de [`aceptacion-primer-lanzamiento.md`](aceptacion-primer-lanzamiento.md), en particular ClamAV y restauración de respaldo en un entorno desechable. Esta lista describe controles visibles en el código; proxy, secretos de producción, cuentas externas, permisos de proveedor, backups reales y estado del deployment deben verificarse en cada instalación. Para habilitar adjuntos hay que configurar `CLAMAV_HOST`, `CLAMAV_PORT` y `CLAMAV_TIMEOUT_MS` siguiendo [`seguridad-archivos.md`](seguridad-archivos.md).

## Precios y gastos externos

Consulta [`precios.md`](precios.md) para los importes oficiales y límites por plan. Los precios son MXN más IVA. Meta factura mensajes y llamadas por separado; Cloudflare TURN se cobra por consumo; la IA adicional/bolsa puede tener cargos separados. No se promete uso ilimitado, grabación, transcripción ni soporte 24/7.

## Despliegue e infraestructura

La configuración principal de Railway está declarada en `railway.json`; contempla build/start, migraciones predeploy y healthcheck. Cada ambiente necesita PostgreSQL, HTTPS, secretos correctos, almacenamiento persistente para medios/respaldos y supervisión. La landing se publica por separado como estático. Calls tiene Dockerfile y necesita HTTPS/WSS, secretos compartidos y variables TURN; no comparte la base de datos de Margarita.

En la verificación del 9 de diciembre, el dominio de la app fue `app.margaritaapp.org`, el despliegue de Margarita estaba saludable y el dominio anterior se había retirado. La landing pública vive en `margaritaapp.org` y comunicaba Margarita 2.1. El código no demuestra que otras instalaciones tengan sus dominios, variables, cuotas, volúmenes o integraciones bien configurados; compruébalos por ambiente antes de habilitarlo.

## Operación por negocio

Antes de habilitar clientes, completa [`configuracion-por-negocio.md`](configuracion-por-negocio.md): Meta/WABA/número/webhook, plantillas, horario, roles, etiquetas, consentimiento, campañas, IA, llamadas si aplican, volumen, backups, salud y responsable de incidentes. Todo punto bloqueante debe tener responsable y evidencia sin secretos.

## Pendientes conocidos

- Antes de migrar o vaciar un workspace de producción: confirmar el destino, validar y custodiar un respaldo, desplegar las migraciones, pausar la cola durante la operación y verificar los datos conservados. El borrado operativo está documentado en [`operacion-multitenant.md`](operacion-multitenant.md#mantenimiento-de-datos-operativos); el dump de PostgreSQL no incluye medios de R2.

- Validar las operaciones multi-WABA con cada negocio: permisos de sus cuentas Meta, teléfonos elegibles, recursos disponibles y comportamiento de webhooks y llamadas.
- Implementar y validar RAG antes de ofertarlo como función disponible.
- Probar llamadas entrantes/salientes por cada configuración Meta/país elegible, incluyendo TURN, estados de colgado, servicio caído y política cuando PWA/agent no está disponible.
- Definir/pactar límites de IA, llamadas/minutos y política de consumo de cada cuenta.
- Verificar backup/restore y retención en un entorno no productivo de cada cliente.
- Mantener identificadas las rutas EJS aún activas junto con las rutas Angular; no eliminar vistas por no aparecer en el router Angular.
- La pasada visual más reciente prioriza la conversación y bandeja, el contexto de WABA/número y la densidad de Leads. Se amplió el espacio del chat, se hicieron más legibles los metadatos, se plegaron los formularios secundarios de Leads y se reforzó la navegación de WhatsApp; no cambian rutas, endpoints, reglas ni permisos. Falta inspección real en navegador a 390, 768 y 1440 px, ambos temas y tamaños de letra. El inventario está en [`simulacion-paneles-pendientes.md`](simulacion-paneles-pendientes.md) y los hallazgos técnicos en [`auditoria-panel.md`](auditoria-panel.md).

## Criterios para vender

Vender solo si el caso encaja en atención por WhatsApp, el número/cuenta de Meta son elegibles, el cliente acepta los cargos externos y hay responsables para consentimiento, bajas, contenido, credenciales y operación. Confirmar el plan y onboarding en [`precios.md`](precios.md), y completar los puntos bloqueantes del checklist antes del arranque.

## Criterios para no vender o pausar el alta

No vender ni activar si el cliente requiere RAG operativo hoy, grabación/transcripción, soporte 24/7, uso ilimitado, permisos granulares por acción, CRM/ERP/agenda/pasarela no implementados o mensajes sin consentimiento. Pausar si Meta rechaza el número/app, no hay pago/permiso, no se puede validar webhook HTTPS, falta responsable, no existen backups verificables o los costes/proveedores no están aceptados.

## Verificación del repositorio

```bash
npm run landing:build
npm run build
npx tsc --noEmit
npm test
npm --prefix frontend test -- --watch=false
```

Las pruebas de integración requieren PostgreSQL desechable; nunca las apuntes a producción. La prueba manual de llamadas usa el número, permisos y credenciales reales del cliente y debe acordarse previamente.
