# Margarita 2.1

Margarita es una aplicación web para que equipos operen WhatsApp Business Cloud API. El panel operativo principal está construido en Angular; Express/TypeScript aplica autenticación, permisos, reglas de negocio e integración con Meta. Los negocios entran por el portal compartido `app.margaritaapp.org`; no se les asigna un dominio separado. El código de `main` incluye una base para varios negocios (`Workspace`) en una instalación compartida, alta mediante rutas internas y resolución de webhooks por WABA. Es una capacidad de plataforma operada por el equipo, no un alta pública de clientes: requiere completar la aceptación y configuración de cada tenant; Embedded Signup sigue pendiente.

## Producción verificada

Revisión del 9 de diciembre de 2026: la instalación de Palencia está publicada en [`https://app.margaritaapp.org`](https://app.margaritaapp.org). Railway reporta el despliegue activo como exitoso; `/health` respondió 200, la raíz redirige al inicio de sesión, las 68 migraciones están aplicadas y los workers de webhooks y campañas iniciaron. El filtro de logs HTTP para errores 4xx/5xx no encontró entradas en la consulta realizada. La URL nueva de webhook de Meta aceptó el desafío de verificación; el dominio `palencia.margaritaapp.org` se retiró después de la transición. Esta comprobación es una fotografía del entorno en esa fecha, no una garantía de disponibilidad continua.

## Qué problema resuelve

Centraliza conversaciones que antes se atendían desde teléfonos o cuentas individuales: permite asignarlas, conservar contexto, responder con plantillas y revisar la actividad del equipo. Automatizaciones e IA pueden apoyar procesos repetitivos, pero no sustituyen las decisiones del negocio ni al equipo humano.

## Funciones actuales

La presentación pública de Margarita 2.1 y la página [`/novedades`](https://margaritaapp.org/novedades) resumen capacidades actuales; su fuente es `src/content/releases.ts`. La versión y el commit que aparecen en el panel provienen del servidor de la instalación, por lo que pueden diferir entre despliegues.

- Bandeja compartida, asignación, historial, notas internas, etiquetas y acciones masivas.
- Contactos, consentimiento declarado, bajas y bloqueos operativos.
- Mensajes de texto y medios, plantillas aprobadas por Meta, respuestas rápidas, botones y listas.
- Adjuntos multimedia recibidos por WhatsApp y archivos multimedia que el equipo adjunta a conversaciones pasan por ClamAV antes de estar disponibles o enviarse. Si el escáner no está configurado o no responde, el archivo queda bloqueado; los mensajes de texto siguen funcionando.
- El compositor inserta emojis en el punto del cursor, envía stickers estáticos WebP y permite reutilizar stickers recientes de la conversación; la recepción y vista previa también están disponibles.
- Al escoger una plantilla en una conversación, el formulario muestra solo las variables de cuerpo, encabezado y enlace que esa plantilla requiere; la validación final sigue en el servidor.
- Gestión administrativa de respuestas rápidas: crear, editar, activar, desactivar y eliminar con confirmación; eliminar una respuesta no altera los mensajes ya enviados.
- Respuestas rápidas con alcance por WABA o compartidas explícitamente; en cada conversación solo aparecen las compartidas y las de la cuenta asociada a su número.
- Campañas con plantillas, cola, pausa y reintentos sujetos a las reglas de Meta.
- Paneles de administración y agente, equipo, sesiones, reportes, bitácora y respaldos. Las pantallas Angular se cargan por ruta para reducir el peso inicial sin cambiar sus URLs.
- El panel Angular mantiene contexto explícito del número activo y navegación responsive. WhatsApp separa resumen, números, Flows y cuenta; Sistema separa resumen, configuración, seguridad y actividad. La reorganización conserva las mismas rutas, formularios y acciones.
- La bandeja prioriza lectura de contactos, no leídos y ventana de 24 horas; la conversación usa más alto disponible y controles de escritura/medios más legibles. Leads abre primero la tabla y conserva la configuración y alta en secciones plegables. La administración de WhatsApp agrupa navegación y selectores por WABA/número.
- Preferencia de tamaño de letra Normal, Grande y Muy grande con escalado perceptible del texto operativo (incluidos mensajes y compositor) sin ampliar imágenes ni medios. El hilo de conversación aprovecha más altura disponible y los controles para grabar/enviar audio ocupan menos espacio; la vista previa permanece anclada al viewport aunque la bandeja esté desplazada.
- Respuesta automática configurable cuando no hay personal disponible para el número, con activación manual para ausencias planificadas; es independiente del horario y tiene mensaje e intervalo propios.
- Selector de número por WABA con confirmación explícita; el panel verifica la línea activa con el servidor y vuelve al resumen del número seleccionado. Muestra contadores de mensajes sin leer por línea; los avisos en pantalla y push identifican el número que recibió el mensaje.
- Bandeja y exportación de leads limitadas al número activo; los leads históricos sin número identificable permanecen disponibles en una vista separada.
- El acceso de cada agente puede limitarse a números permitidos. El servidor vuelve a comprobar número y asignación al reclamar/editar conversaciones y al consultar llamadas o archivos.
- Indicadores de conversaciones sin asignar y métricas de dashboard por número activo; los avisos en vivo conservan contadores por línea.
- Leads incluye un resumen de adquisición por número activo (primer contacto, mensajes entrantes, palabra inicial y atribución disponible de Meta) con filtro de hasta 90 días. El origen de anuncio solo se atribuye si Meta lo incluye en el primer mensaje; las métricas no reemplazan la captura de leads con correo/Flow.
- Notificaciones en vivo y push separadas por usuario y rol: administradores reciben enlaces de administración; agentes, solo avisos de conversaciones asignadas y accesibles.
- Bandejas de admin y agente con selección múltiple, filtro de ventana de 24 horas y envío de respuestas rápidas a las conversaciones elegibles; las que requieren plantilla se identifican y se omiten del envío libre.
- Coexistence: el panel muestra los valores booleanos `is_on_biz_app` y `platform_type` que devuelve Meta, y señala los bloqueos de envío reportados por salud de la WABA. Cuando Meta entrega `smb_message_echoes`, Margarita registra los mensajes nuevos enviados desde WhatsApp Business App como salientes, sin activar IA ni automatizaciones. El alta por Embedded Signup y la importación de historial/contactos todavía requieren trabajo y elegibilidad/configuración de Meta.
- Flujos guiados y módulos de IA configurables: conocimiento, personalidad acotada por instrucciones, sugerencias y respuestas automáticas con límites/handoff. Una bienvenida exacta puede combinar texto y un WhatsApp Flow por número; tiene un interruptor propio, independiente de la IA y de los flujos por palabra clave. La pausa de IA por conversación no apaga esa bienvenida configurada; se mantienen las reglas de baja, bloqueo, horario y ventana de atención. Una FAQ asociada explícitamente a Flow puede ofrecer texto de IA + CTA, siempre validando la WABA. En modo Sugerencias, el envío compuesto requiere aprobación humana.
- Reglas de entrada por palabra/frase, número y WABA: cada campaña puede responder con su propio texto y Flow publicado. Se evalúan en el primer mensaje y antes de la bienvenida general; gana la frase coincidente más específica.
- Solicitudes de cita desde una página web de varios pasos: se configura por número en Leads y se asocia a una regla por palabra. Margarita añade al mensaje un enlace opaco, temporal y ligado a la conversación; la solicitud se guarda como lead de ese número. No consulta disponibilidad ni reserva citas: el equipo confirma por WhatsApp. Requiere aplicar `20261211100000_lead_capture_pages`.
- Desde una conversación de administración se puede reiniciar la prueba de reglas por palabra/frase para ese chat y su número. El siguiente mensaje entrante puede activar una regla coincidente. Se pide confirmación, se limpia el avance temporal de un flujo guiado si existe y se conservan mensajes/leads; la bienvenida no se modifica. Requiere la migración `20261207190000_keyword_flow_conversation_reset`.
- Administración de WhatsApp Flows de Meta: sección dedicada para diseñar pantallas visualmente con encabezados, texto explicativo, notas, formato básico y campos ordenables, recibir una propuesta editable con IA, consultar validaciones y gestionar una biblioteca con búsqueda y filtros. La vista previa permite recorrer pantallas y validar campos obligatorios con respuestas locales de prueba; no envía datos a Meta. La cuenta WABA seleccionada se conserva al consultar y operar Flows y catálogos. Los borradores compatibles se pueden editar o eliminar; los publicados se pueden clonar como nueva versión o retirar. El envío de Flows compatibles desde conversaciones abiertas y la recepción de respuestas estructuradas en el historial cifrado del mensaje están disponibles.
- Las respuestas rápidas pueden guardar un Flow publicado con texto y botón para reutilizarlo desde una conversación individual; su referencia se verifica al guardar y se vuelve a validar al enviar.
- Llamadas entrantes y salientes de WhatsApp cuando se configura el Call Service, Meta Calling y Cloudflare TURN. El audio viaja por WebRTC/SRTP entre navegador y Meta; TURN solo retransmite cuando hace falta.
- Analítica Meta agregada de mensajes enviados/entregados por WABA, junto con costos y llamadas. Se consulta manualmente y muestra fallos de cada fuente por separado; no sustituye estados individuales ni facturación.
- El panel de llamadas se muestra en las conversaciones de administradores y agentes: aviso entrante, controles de audio/colgado y ventana minimizable durante la llamada.
- El administrador del negocio ve plan, vigencia y uso desde Resumen, con el detalle en Estado del sistema; el control comercial queda fuera del panel del cliente.

Las llamadas requieren que la PWA esté abierta, el agente disponible y la conversación accesible. No hay grabación ni transcripción.

## Funciones en desarrollo y límites

- **Varias WABA en un workspace:** el panel organiza cuentas con nombre descriptivo, teléfonos, recursos y operaciones por WABA. Las respuestas rápidas pueden limitarse a una WABA o compartirse; Flows, plantillas y envíos se validan contra la cuenta del número activo.
- **Plataforma multi-tenant (base local):** varios workspaces pueden vivir en la misma base y despliegue. El webhook central valida la firma de la app, resuelve cada `entry.id` y sus `phone_number_id` contra WABAs/números activos, encola cada entrada por separado y vuelve a validarla antes de procesarla. Margarita Ops, que se mantiene fuera de este repositorio, puede dar de alta un workspace/admin, listar tenants y consultar o reconciliar la suscripción de cada WABA a la app central. Hoy la persona administradora del negocio ingresa en el panel el WABA ID y su token de integración; Margarita los guarda cifrados. No debe enviar tokens ni contraseñas a soporte por correo o mensajería. Embedded Signup, que permitiría autorizar los activos desde Meta sin copiar el token, sigue pendiente. El modo compartido no se debe ampliar a clientes reales hasta completar las verificaciones de aceptación y respaldo descritas en [`docs/operacion-multitenant.md`](docs/operacion-multitenant.md).
- **RAG:** recuperación documental opt-in por número, con carga de TXT/Markdown y búsqueda híbrida con la base manual; requiere flags y proveedor de embeddings configurados. Sigue apagado por defecto y no se asocia automáticamente con acciones de WhatsApp Flow. Las migraciones de bienvenida y asociaciones FAQ→Flow están aplicadas en la producción de Palencia; otras instalaciones deben aplicar las migraciones pendientes con el predeploy antes de habilitar esa función. Valida WABA y Flow con un número de prueba. Consulta la [simulación de bienvenida e IA + Flow](docs/simulacion-ia-bienvenida-flow.md).
- La previsualización genérica de plantillas vía `message_template_previews` no está implementada: la referencia actual de Meta no expone una operación soportada para este uso. El envío de la plantilla sigue el flujo actual y Meta conserva la aprobación.
- Embedded Signup, registro de teléfonos por API y Flows con endpoint de intercambio cifrado están pendientes; requieren elegibilidad, configuración y validación con una WABA de pruebas.
- Los stickers enviados deben ser WebP estáticos de máximo 100 KB y solo se envían dentro de la ventana de 24 horas. Se pueden reutilizar los stickers recientes de cada conversación; no hay una biblioteca compartida entre conversaciones ni envío de stickers animados.
- Un borrador de WhatsApp Flow no se envía: primero debe pasar la validación de Meta y publicarse. Después se envía desde una conversación abierta dentro de la ventana de atención de 24 horas. Fuera de esa ventana se necesita una plantilla aprobada con botón Flow, cuyo envío aún no está disponible en Margarita. Flows que necesitan un endpoint de intercambio de datos no son compatibles todavía; las respuestas recibidas se muestran en el mensaje y no se convierten automáticamente en campos del contacto o leads. Los flujos guiados del módulo de IA son una función distinta.
- El editor visual existente admite solo su conjunto de componentes. Si un borrador contiene componentes no compatibles, no se debe reemplazar mediante el editor: se conserva en Meta y se informa que requiere una herramienta compatible. Una versión de un Flow publicado se crea como borrador separado; no se modifica el publicado en sitio.
- Las respuestas rápidas tipo Flow requieren que el Flow continúe publicado y sólo se envían en una conversación elegible dentro de la ventana de 24 horas. No están disponibles para envíos masivos ni para la vista EJS antigua. Fuera de la ventana se necesita una plantilla Meta aprobada con botón Flow, cuyo envío aún no está disponible. Se guarda una referencia al Flow, no una copia de su JSON.
- El envío masivo de respuestas rápidas aplica las mismas reglas existentes de permisos, contacto y ventana; fuera de las 24 horas se requiere una plantilla aprobada.
- Las llamadas dependen de configuración externa, permisos Meta, micrófono, conectividad y servicio Calls. No se contestan con la PWA cerrada; no se graban ni transcriben.
- Meta factura por separado mensajes y llamadas. Cloudflare TURN e IA pueden generar cargos por uso; no se promete consumo ilimitado.
- Margarita no es un CRM/ERP, pasarela de pagos, servicio de reservas ni herramienta de envío sin consentimiento. No crea ni aprueba las plantillas de Meta.
- El flujo de Stripe Billing está implementado en el código: checkout de prueba de 14 días con tarjeta, conversión mensual y Customer Portal limitado a tarjeta/cancelación. Requiere configurar Stripe; no está activo en la producción de Palencia y no hay alta pública. El aviso de fin de prueba/renovación aparece en el panel seis días antes; Margarita no envía correos. Ops provisiona el workspace y su administrador antes de habilitar una cuenta. Los límites técnicos se aplican por workspace y los comparten administradores y agentes: 300/2,000/8,000 respuestas IA; 200/1,000/5,000 envíos individuales de plantillas; 0/1,000/5,000 destinatarios de campañas; 0/100/500 minutos de llamadas; 2/6/16 usuarios y 1/1/5 números para Autoservicio/Negocio/Pro. Una baja antes del vencimiento se programa al siguiente periodo y exige reducir usuarios/números al máximo del nuevo plan. RAG está fuera de todos los planes. Antes de cobrar en vivo, configura precios en MXN más IVA y Stripe Tax, y valida checkout, webhook, renovación, cancelación, devoluciones y fallos de tarjeta en modo de prueba.
- Los roles operan dentro del espacio/instalación y los agentes pueden tener una lista de números permitidos. Esto no equivale a una matriz independiente de permisos por acción.
- Las preferencias de sonido y avisos del navegador son generales por usuario. Los avisos siguen llegando para todos los números que le corresponden; el selector los distingue por número y contador, pero todavía no permite silenciar cada número por separado.

## Arquitectura

```text
WhatsApp del cliente ↔ Meta Cloud API ↔ Express / Prisma ↔ PostgreSQL
                                          ↕ Socket.IO
                                  Panel Angular (frontend/)

Navegador ↔ WSS/WebRTC ↔ services/calls ↔ Meta Calling API
                                  ↕
                           Cloudflare TURN
```

- **Panel operativo:** Angular 21 en `frontend/`, servido por Express bajo `/panel`.
- **Servidor:** Node.js, TypeScript y Express en `src/`; sesiones, permisos, validación, negocio y APIs.
- **Persistencia:** PostgreSQL con Prisma y migraciones en `prisma/`.
- **Llamadas:** servicio Node independiente en `services/calls/`; mantiene señalización/estado efímero y no escribe directamente en tablas cifradas.
- **Vistas EJS:** EJS sigue activo para el asistente `/setup`, algunas páginas públicas/acceso y compatibilidad. Las plantillas EJS retiradas sin referencias se eliminaron tras revisión; las vistas activas restantes no se consideran código muerto por no aparecer en Angular.
- **Landing:** sitio estático separado en `landing/`, generado desde EJS y fuentes compartidas.

La arquitectura permite una plataforma compartida con varios workspaces, además del modelo de despliegues separados. La operación multi-tenant actual es una base operada por el equipo: Ops crea tenants y cada negocio conecta manualmente su WABA desde el panel. El código incluye Stripe Billing, pero el checkout y sus webhooks solo operan cuando se configuran y validan las variables correspondientes; Stripe no está activo en la producción de Palencia y allí los planes se gestionan manualmente. El alta pública y Embedded Signup siguen pendientes. No hay dominios personalizados por tenant ni membresía de un usuario en varios workspaces. Consulta [`docs/operacion-multitenant.md`](docs/operacion-multitenant.md) y la [simulación técnica](docs/simulacion-multitenant-meta-cli.md).

## Requisitos

- Node.js indicado en `.nvmrc` y npm compatible con el lockfile.
- PostgreSQL accesible desde la aplicación.
- Para integrar WhatsApp: cuenta Meta Business/WABA, número, app, credenciales y webhook HTTPS.
- Para llamadas: `services/calls` desplegado con HTTPS/WSS, configuración Calling de Meta, permisos del usuario y Cloudflare TURN.

## Instalación local

```bash
npm ci
cp .env.example .env
```

Configura como mínimo `DATABASE_URL`, los secretos de autenticación/cifrado y `APP_URL`. Para Meta, completa la configuración requerida en `.env.example`. Prepara PostgreSQL de desarrollo y aplica el flujo de migraciones documentado antes de iniciar.

```bash
npm run dev
```

El asistente inicial está en `/setup`. No uses credenciales, datos, tokens ni respaldos de producción en desarrollo.

## Variables de entorno

- La lista y comentarios vigentes están en [`.env.example`](.env.example) y `src/config/app.config.ts`.
- Las variables opcionales de IA, medios, push y almacenamiento están en `.env.example`. Para abrir o enviar adjuntos también es obligatorio un ClamAV privado (`CLAMAV_HOST`, `CLAMAV_PORT`); sin él se falla de forma segura.
- La guía de puesta en marcha del antivirus, estados de archivo y límites operativos está en [`docs/seguridad-archivos.md`](docs/seguridad-archivos.md).
- Las variables de Calls para Margarita y para el servicio independiente se describen en [`services/calls/README.md`](services/calls/README.md). `CLOUDFLARE_TURN_API_TOKEN` solo vive en el servidor Calls; no se expone al navegador.
- No guardes valores de secretos en documentación, capturas, issues ni commits.

## Comandos

| Comando | Uso |
| --- | --- |
| `npm run dev` | Express en desarrollo |
| `npm test` | Pruebas unitarias del servidor |
| `npx tsc --noEmit` | Verificación de tipos del servidor |
| `npm run build` | Prisma, CSS, Angular, servidor y copia de recursos |
| `npm --prefix frontend test -- --watch=false` | Pruebas Angular |
| `npm run landing:build` | Genera el sitio estático en `landing/` |
| `npm run test:integration` | Pruebas con PostgreSQL desechable y secretos de prueba |

## Pruebas

Para cambios de servidor ejecuta pruebas unitarias y typecheck; para Angular, build y tests del frontend; para landing/documentación, `npm run landing:build`. Las pruebas de integración deben usar una base desechable. El comando `npm run build` incluye compilación de Prisma, CSS y Angular; verifica su efecto en archivos generados antes de preparar el commit.

## Despliegue

El servicio principal se configura para Railway mediante `railway.json`; revisa variables, healthcheck, predeploy de migraciones y volumen persistente antes de cada publicación. `services/calls/` tiene Dockerfile y despliegue independiente. `landing/` se publica por separado como sitio estático; véase [`landing/README.md`](landing/README.md). Este repositorio no implica que un entorno concreto esté desplegado o correctamente configurado.

Se pueden operar clientes en instalaciones Railway separadas o en una plataforma compartida con workspaces; el modo compartido requiere completar la aceptación de [`docs/operacion-multitenant.md`](docs/operacion-multitenant.md). El panel del negocio muestra plan, vigencia y consumo en modo de solo lectura, avisa cuando el vencimiento está a siete días o menos y enseña el uso de llamadas configurado. Una bolsa mensual positiva se aplica a llamadas; el valor `0` deja el uso sin tope automático. Reportes de servicio y de uso de IA requieren la opción Pro de reportes avanzados. La gracia y suspensión se administran desde la herramienta interna; el panel no procesa pagos. Consulta la [configuración por negocio](docs/configuracion-por-negocio.md).

## Seguridad

- Usa HTTPS y valida la firma del webhook de Meta.
- Conserva `ENCRYPTION_KEY` y secretos fuera de Git; limita acceso al volumen, base y cuenta de Meta.
- Mantén ClamAV en red privada, con firmas actualizadas y `CLAMAV_TIMEOUT_MS` acotado. El servidor solo entrega archivos con estado `CLEAN`; `PENDING`, `ERROR` y `BLOCKED` no se sirven.
- El análisis antivirus reduce riesgo, pero no garantiza detectar todos los archivos maliciosos. Los archivos conservan autorización por sesión, workspace y conversación.
- Revisa migraciones, permisos y restauración de backups antes de publicar.
- Las revocaciones administrativas de sesión se restringen a usuarios del mismo workspace.
- Las exportaciones CSV neutralizan valores que podrían ejecutarse como fórmulas al abrirlos en una hoja de cálculo.
- Mantén separadas las credenciales de Margarita y Calls. No registres tokens, SDP, claves TURN ni contenido sensible.
- Las campañas manuales, programadas, importadas y reintentadas solo incluyen contactos activos con `optInAt` registrado, sin baja ni pausa. Los archivos Excel/CSV deben corresponder a contactos ya guardados con consentimiento; las filas inelegibles se omiten y se cuentan. El negocio sigue siendo responsable de conservar evidencia real del permiso.

## Configuración por negocio

Usa el [checklist de alta por negocio](docs/configuracion-por-negocio.md) para Meta, llamadas, IA, operación, infraestructura y asuntos legales. Cada instalación debe tener responsables y evidencia de sus bloqueantes.

La herramienta interna también permite borrar el historial operativo de un workspace conservando su plan, usuarios y configuración. Esa operación es destructiva para chats y adjuntos, requiere respaldo y confirmación exacta; consulta el [procedimiento de mantenimiento](docs/operacion-multitenant.md#limpieza-de-datos-operativos).

## Precios

Los planes, límites y costos externos aprobados se mantienen en [`docs/precios.md`](docs/precios.md). Meta cobra aparte mensajes/llamadas; TURN e IA pueden generar consumo adicional. No ofrezcas RAG, grabación, transcripción, 24/7 o consumo ilimitado como funciones disponibles.

## Documentación

El índice y estado de la documentación están en [`docs/README.md`](docs/README.md). Referencias principales:

- [`docs/alcance-produccion.md`](docs/alcance-produccion.md): estado funcional, arquitectura, límites y operación.
- [`docs/guia-automatizaciones.md`](docs/guia-automatizaciones.md): cómo elegir entre IA, flujos locales y WhatsApp Flows de Meta.
- [`docs/simulacion-ia-bienvenida-flow.md`](docs/simulacion-ia-bienvenida-flow.md): simulación de personalidad, bienvenida con Flow y respuesta IA + Flow.
- [`docs/configuracion-por-negocio.md`](docs/configuracion-por-negocio.md): checklist de alta.
- [`docs/precios.md`](docs/precios.md): fuente de verdad comercial.
- [`docs/simulacion-lanzamiento-margarita-2.md`](docs/simulacion-lanzamiento-margarita-2.md): recorrido simulado y límites de comunicación de Margarita 2.0.
- [`docs/simulacion-multi-tenant.md`](docs/simulacion-multi-tenant.md): arquitectura propuesta, simulación, riesgos y fases para alojar varios negocios.
- [`docs/simulacion-endpoints-meta.md`](docs/simulacion-endpoints-meta.md): inventario de integraciones Meta, mejoras candidatas y una siguiente entrega de bajo riesgo.
- [`docs/auditoria-panel.md`](docs/auditoria-panel.md): hallazgos y cobertura de la revisión funcional y de interfaz del panel.
- [`docs/simulacion-paneles-pendientes.md`](docs/simulacion-paneles-pendientes.md): recorridos simulados por ruta y pendientes de validación visual.
- [`docs/simulacion-flows-ia-rag.md`](docs/simulacion-flows-ia-rag.md): simulación, alcance y gates pendientes de Flows con IA y RAG.
- [`docs/simulacion-panel-automatizacion-ia.md`](docs/simulacion-panel-automatizacion-ia.md): recorrido simulado del panel de Automatización, decisión de cuándo aporta RAG y una propuesta única de organización.
- [`services/calls/README.md`](services/calls/README.md): arquitectura y configuración de llamadas.
- [`frontend/README.md`](frontend/README.md): aplicación Angular.

## Límites conocidos

La disponibilidad depende de Meta y de la infraestructura/configuración de cada instalación. El estado reportado por Meta no garantiza entrega al usuario final. La búsqueda de algunos datos cifrados es exacta, no parcial. La recepción entrante usa una sesión global del panel para agentes y administradores autorizados; Web Push es un aviso complementario y no garantiza atender con la PWA cerrada. Los adjuntos requieren un daemon ClamAV configurado y accesible por red privada: si no está disponible, no se muestran ni se envían hasta reintentar. La protección antivirus no es garantía absoluta y las importaciones CSV/XLSX todavía no pasan por ese escáner. Una WABA se puede desactivar, pero todavía no existe una acción de desvinculación; borrarla físicamente puede afectar números, campañas e historial. RAG requiere flags, modelo/clave de embeddings y validación en staging; la asistencia para flows/documentos PDF aún no está disponible. El perfil comercial debe estar disponible para cargar el panel; si la lectura falla, la aplicación muestra un error en lugar de activar el perfil de cobranza por defecto. El Call Service mantiene SDP solo en memoria; al reiniciar intenta cerrar llamadas persistidas en Meta y marca la sesión como fallida, pero el audio no se reanuda. Para ese mecanismo se admite una sola réplica del servicio. No hay grabación ni transcripción. Antes de vender/activar una instalación, sigue [`docs/aceptacion-primer-lanzamiento.md`](docs/aceptacion-primer-lanzamiento.md) y acuerda privacidad, retención y facturación con cada negocio.
