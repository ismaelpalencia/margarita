# Simulación multi-tenant: onboarding Meta, webhooks y Ops CLI

**Fecha:** 9 de diciembre de 2026  
**Estado:** simulación inicial y decisión de arquitectura. Después se implementó una base local en `feat/multitenant-platform`; no se usaron credenciales de Meta ni se contactó Railway/producción.  
**Base revisada:** `docs/simulacion-multi-tenant.md`, `docs/multi-waba-implementation.md`, configuración del webhook, modelos `Workspace`/`WhatsAppAccount`/`WhatsAppNumber`/`WebhookEvent`, cola actual y herramienta local `~/Desktop/margarita-ops`.

**Seguimiento:** la rama local ya incluye aislamiento de entradas de webhook por WABA/teléfono, alta de workspace/admin por rutas internas, CLI local para gestión de tenants y revisión/suscripción Meta, y auditoría de la aceptación pendiente. El alta no es autoservicio: Embedded Signup, tenant routing por subdominio y la aceptación real en staging siguen pendientes.

## Decisión recomendada

Para dejar de desplegar una copia por cliente, Margarita debe convertirse en una plataforma compartida: un backend, una base con aislamiento estricto por `workspaceId`, una aplicación Meta de Margarita y un callback central de webhooks. Cada empresa mantiene la propiedad de su portafolio/WABA y completa el onboarding para dar acceso a Margarita. No se debe pedir que cada negocio cree su propia app de Meta para el primer SaaS.

La URL única de recepción podría ser:

```text
https://api.margaritaapp.org/webhooks/meta/whatsapp
```

La misma URL recibe eventos de todas las WABA que hayan suscrito **la app de Margarita**. Meta documenta que se suscribe cada WABA con `POST /{WABA-ID}/subscribed_apps`; si la operación tiene éxito, los eventos de los números de esa WABA se envían al callback configurado para la app. No basta con habilitar el campo `messages` en el producto Webhooks: también hay que suscribir cada WABA a la app. [Meta: suscribir una WABA](https://www.postman.com/meta/whatsapp-business-platform/request/c1ai24q/subscribe-to-your-waba), [Meta: `subscribed_apps`](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/subscribed_apps).

Embedded Signup es el flujo de Meta pensado para que Solution Partners, Tech Providers y Tech Partners incorporen negocios. Es requisito externo de producto: la app y el negocio operador deben tener la elegibilidad, revisión y permisos que Meta exija al lanzar; el código por sí solo no da ese acceso. [Colección oficial de Meta: Embedded Signup](https://www.postman.com/meta/whatsapp-business-platform/collection/du6gzjv/embedded-signup), [resumen oficial de WhatsApp Business Platform](https://www.postman.com/meta/whatsapp-business-platform/overview).

## Cómo se reciben webhooks de distintos negocios

### Configuración única de la app

1. Margarita configura una app Meta de plataforma y agrega el producto Webhooks para WhatsApp Business Account.
2. Una sola vez configura callback HTTPS, verify token y los campos que el producto usa (`messages` y los demás que Margarita realmente procese, como estados/calidad/plantillas y llamadas cuando corresponda).
3. El endpoint responde al `GET` de verificación comparando `hub.verify_token` y devolviendo `hub.challenge`.
4. Para cada WABA conectada, el backend ejecuta `POST https://graph.facebook.com/{version}/{WABA-ID}/subscribed_apps` con el token autorizado para esa WABA; luego consulta el mismo edge con `GET` y confirma que la app figura suscrita.
5. El callback compartido usa el `META_APP_SECRET` de la app de Margarita para validar `X-Hub-Signature-256` sobre los bytes exactos del cuerpo antes de procesar o poner el evento en cola. Meta indica que las notificaciones llevan esa firma HMAC-SHA256 y recomienda validarla. [Meta: verificación, notificaciones y firma](https://developers.facebook.com/docs/graph-api/webhooks/getting-started).

El verify token verifica el endpoint durante su configuración; no identifica a qué cliente pertenece un mensaje. La identidad de empresa llega en el payload. Para WhatsApp, el `entry.id` es el identificador de la WABA y el contenido de mensajes identifica el número mediante `value.metadata.phone_number_id`. Margarita debe validar ambas referencias contra su propio registro, no confiar en el teléfono visible ni en un `workspaceId` enviado por el navegador.

### Flujo del alta del negocio

1. Operaciones crea un workspace `PENDING`, slug/subdominio reservado, plan provisional y primera persona administradora. No se habilita operación todavía.
2. El administrador inicia Embedded Signup de la app Margarita y acepta permisos para su negocio/WABA.
3. El servidor recibe el código OAuth/resultado asociado a un `state` de un solo uso, intercambia el código en backend y consulta a Graph los activos realmente concedidos. No acepta como prueba los IDs que reporte solamente el navegador.
4. En una transacción se guarda el token cifrado en `WhatsAppAccount`, con relación al workspace, `businessAccountId` único global y nombre descriptivo. Se consultan los teléfonos de esa WABA y se guardan con `phoneNumberId` único global.
5. El servidor subscribe la WABA a la app central y valida con `GET /{WABA-ID}/subscribed_apps`; también confirma que la lista de teléfonos coincide con la WABA consultada.
6. El negocio queda `META_PENDING` hasta que permisos, suscripción, número y prueba de webhook estén correctos. Después pasa a `READY` y el operador activa su plan.
7. Si falla una operación de Meta, la conexión queda en estado pendiente/error recuperable; no se crea un tenant parcialmente operativo ni se muestra “conectado” por haber guardado el formulario.

Una empresa podrá conectar varias WABA y cada WABA podrá tener varios números. Los registros deben pertenecer a un solo workspace. La restricción global actual de `businessAccountId` y `phoneNumberId` únicos ayuda a impedir que una WABA/número quede asociado accidentalmente a dos clientes.

## Recorrido simulado de webhooks

Supongamos que los negocios **Palencia** y **Clínica Norte** ya completaron el onboarding, y sus WABA quedaron suscritas a la app central.

1. Meta hace un solo `POST` a `api.margaritaapp.org`.
2. Margarita valida primero la firma con el secreto de la app central. Firma inválida: `401`, no se crea una cola, no se registra el contenido del mensaje.
3. El receptor valida el esquema, limita tamaño y descompone el sobre en unidades de trabajo por `entry`/WABA. No etiqueta un sobre potencialmente mixto con el primer teléfono encontrado.
4. Para cada `entry.id`, resuelve `WhatsAppAccount.businessAccountId` → workspace. Para cada cambio con `metadata.phone_number_id`, resuelve el número y comprueba que cuelgue de esa misma WABA/workspace.
5. Si WABA y teléfono coinciden, inserta una unidad de cola con workspace, WABA y teléfono identificados. Un evento puede contener varios cambios de una WABA; se conserva el orden necesario del proveedor.
6. El worker vuelve a validar las relaciones antes de procesar mensajes, estados, plantillas, calidad o llamadas. La sesión de usuario no participa en el enrutamiento de un webhook.
7. Si una WABA o teléfono es desconocido, no se asigna al workspace “por defecto” ni se procesa con la cuenta seleccionada en el panel. Se pone en cuarentena técnica con metadatos mínimos, causa y vencimiento corto; el contenido se descarta o queda bajo acceso operativo restringido según política.
8. Si la base no puede guardar el evento, se responde `5xx` para permitir el reintento de Meta; si se acepta en cola durable, se responde `200` con rapidez. La tabla tiene que deduplicar los reintentos usando identificadores de evento/mensaje más la identidad de WABA, no basándose solo en la hora.

Meta documenta que `entry` es un arreglo, los cambios se pueden agrupar y una notificación fallida se reintenta por un periodo limitado; por eso se debe poder procesar cada evento y deduplicarlo aun con entregas repetidas. [Meta: estructura, batching y retries](https://developers.facebook.com/docs/graph-api/webhooks/getting-started).

## Hueco detectado en la implementación actual

El controlador actual guarda el payload entero en `WebhookEvent` y `extractPhoneNumberId()` devuelve únicamente el primer `phone_number_id`. El worker resuelve un solo workspace desde ese primer teléfono y después entrega el payload completo al handler, que sí itera todas las entradas. Esto funciona en el caso común de un evento de una WABA, pero en una entrega agrupada puede:

- atribuir el registro de cola/log al primer negocio aunque el sobre contenga otra WABA;
- hacer que el detalle crudo quede visible bajo el workspace equivocado;
- impedir atribuir eventos de WABA que no traen `phone_number_id` (por ejemplo, cambios a nivel de cuenta) usando solo el primer teléfono;
- volver difícil aislar reintentos y fallos por cliente.

La solución única es normalizar y separar la entrega en el receptor, después de validar firma y antes de persistir: crear unidades de cola por `entry.id` de WABA, resolver y guardar el workspace de esa WABA, guardar los teléfonos afectados (uno o varios) y rechazar/quarantinar cualquier discrepancia. El handler existente podrá seguir atendiendo los cambios, pero cada trabajo tendrá un dueño inequívoco. Para proteger contenido, no se debe dejar que los logs administrativos globales expongan payloads completos sin filtro tenant.

La deduplicación y el esquema final deben considerar que la respuesta de Meta puede contener varios `entry` y varios `changes`; no usar `extractPhoneNumberId()` como identidad completa de una unidad. Esta simulación no propone todavía una migración concreta ni altera el handler.

## ¿Y si cada empresa usa su propia app de Meta?

No es la ruta recomendada para la primera versión. Cada app requiere su propia configuración, callback/verificación, App Secret, permisos y ciclos de revisión. El header de firma no trae un identificador confiable de app: el servicio tendría que saber qué secreto usar antes de aceptar el body. Probar todos los secretos de todos los clientes a ciegas aumenta complejidad y superficie de abuso.

Si un contrato exige que el cliente mantenga su propia app, se necesitaría un segundo modo explícito: registro de integración Meta con `appId`, secret cifrado, callback/verificación por integración y ruta pública estable que identifique el registro antes de verificar la firma; después validar WABA y teléfono contra ese mismo registro. Otra opción disponible en Meta es override de callback por WABA, con URL y verify token alternos; Meta explica que se puede configurar al suscribir la WABA y luego verificar el `override_callback_uri`. Esto permitiría enrutar a un callback diferenciado, pero es una excepción por negocio y no el diseño base. [Meta: override de callback](https://www.postman.com/meta/whatsapp-business-platform/request/l6a09ow/override-callback-url).

No se debe asumir que una URL diferenciada reemplaza la firma: cada callback de una app propia sigue validando la firma con el App Secret de esa app. Tampoco se deben mezclar webhook de app propia y credenciales de la app central en un mismo registro sin un `integrationId` que determine secreto y política.

## Cómo cambia Margarita Ops

Hoy Ops administra **instalaciones** separadas: cada una tiene URL, slug y `OPS_API_TOKEN` propio. En un SaaS compartido, eso deja de ser la unidad diaria. Habría una instalación/plataforma central y muchos workspaces dentro de ella.

### Modelo propuesto

- Mantener Railway CLI para preparar una sola plataforma compartida (web, PostgreSQL, workers y servicios auxiliares) y entornos separados para staging/producción.
- Convertir la aplicación Ops local —que permanece fuera del repositorio público— en consola de operador para **tenants**: listar, crear expediente, inspeccionar estado, asignar plan/límites, revisar consumo, suspender/reactivar con motivo y ver salud de Meta/webhooks.
- El CLI llama a rutas administrativas de plataforma, no simula la sesión `ADMIN` del cliente y no lee mensajes/contenido. El servidor registra operador, tenant, acción, motivo, hora y resultado.
- El alta de tenant y la conexión de Meta son etapas distintas: crear workspace no autoriza a mandar mensajes; Meta puede seguir pendiente hasta consentimiento, token, teléfonos, suscripción y prueba.
- Los accesos de soporte se limitan al resumen operativo. Para una excepción que necesite contenido se requiere permiso temporal y auditoría, no acceso general implícito.
- No guardar un `OPS_API_TOKEN` diferente por tenant ni pedir al CLI que conserve los secretos de Graph por cliente. Las credenciales Meta viven cifradas en la base compartida y solo el backend las usa. El CLI local solo conserva credencial de operador en Keychain.

### Comandos conceptuales de Ops

```text
margarita-ops platform status
margarita-ops tenant list
margarita-ops tenant create
margarita-ops tenant show <slug>
margarita-ops tenant plan <slug> --plan PRO --months 1 --reference ...
margarita-ops tenant suspend <slug> --reason ...
margarita-ops tenant health <slug>
margarita-ops meta subscriptions <slug>
margarita-ops meta reconcile <slug> --waba <id>
```

`tenant create` no crearía por sí solo el negocio de Meta; abre un expediente local/servidor con slug, subdominio, admin inicial y checklist. `meta reconcile` verifica el estado contra Graph y repara la suscripción solo con acción confirmada y permiso suficiente. Nunca debe volver a suscribir o crear recursos silenciosamente cuando detecte diferencia. Los planes y pagos siguen registrados en transacciones auditables.

La identidad de operador debe evolucionar desde el token de instalación actual hacia una credencial de plataforma revocable, con MFA, permisos específicos y bitácora. En el MVP interno inicial se puede conservar acceso local a un endpoint interno, pero no exponerlo al navegador, no reutilizar `OPS_API_TOKEN` de cliente y no distribuir el secreto dentro del repo. Rate limits por operador y tenant deben proteger las rutas.

## Simulación de casos de fallo y recuperación

| Caso | Resultado requerido |
| --- | --- |
| Nueva WABA se guarda, pero `subscribed_apps` falla | Estado `META_PENDING`; no anunciar conexión; reintentar desde health/reconcile y verificar después. |
| App suscrita, teléfono aún no sincronizado | Evento desconocido en cuarentena; no cae a otro negocio; completar sync y reprocesar solo tras validar pertenencia. |
| `entry.id` de WABA A y `phone_number_id` de WABA B | Rechazar esa unidad, generar alerta de seguridad sin contenido; no actualizar mensajes ni salud. |
| Meta reintenta el mismo mensaje | La clave de idempotencia evita duplicar conversación/mensaje, respuesta automática, lead o nota de llamada. |
| Una entrega contiene más de un `entry` | Se divide por WABA y cada trabajo recibe su propio workspace antes de procesarse. |
| Una WABA pierde permisos/revoca token | Solo esa integración queda `AUTH_ERROR`; las otras empresas continúan; envíos de esa WABA se bloquean y se solicita reconexión. |
| App Secret central rota | Ventana documentada de rotación; validar firma con el secreto correcto; ningún body se acepta solo porque el verify token coincide. |
| Cola/base caída | No responder éxito si el evento no quedó durable; dejar que Meta reintente y alertar por salud de cola. |
| Tenant suspendido | No crear envíos/campañas ni conectar nuevos números; conservar la política legal de webhooks/datos, responder a Meta y descartar/retener eventos según el contrato sin atenderlos. |
| Un cliente genera una ráfaga | Cuotas y concurrencia por tenant; la cola de otro cliente conserva progreso; medir backlog por workspace. |
| Cliente se desconecta o cancela | Revocar/unsubscribe de su WABA, desactivar credencial, exportar/borrar según retención; no afectar otras WABA ni la app de Margarita. |

## Secuencia de implementación después de aprobar la simulación

1. Acordar el modelo Meta: app central de Margarita y Embedded Signup. Confirmar el estado de Tech Provider, App Review/Advanced Access, uso permitido de la app y condiciones de facturación/soporte con Meta antes de desarrollar el onboarding.
2. Implementar tenant routing por subdominio y login scoped; luego revisar rutas, jobs, sockets, PWA, medios y respaldos para aislamiento completo.
3. Implementar onboarding Embedded Signup y estados de conexión Meta; intercambiar el código solo en backend, validar los activos por Graph, cifrar tokens y automatizar `POST/GET subscribed_apps`.
4. Normalizar webhooks por WABA antes de encolar, agregar identidad e idempotencia y mantener la firma verificada antes de guardar/procesar. Registrar eventos desconocidos sin contenido sensible.
5. Convertir Ops local de gestor de instalaciones a consola de tenant/uso; mantener Railway como alta de la plataforma, no como alta de cada negocio.
6. Probar dos workspaces con dos WABA, dos WABA en el mismo workspace, varios teléfonos por WABA, suscripción que falla, token revocado, firma inválida, evento duplicado, payload con varias entradas, IDs cruzados y suspensión.
7. Piloto limitado; conservar la instalación actual de Palencia sin migrarla ni apagarla hasta pasar exportación/restauración y aislamiento.

## Criterios para decir que hay multi-tenant real

- Dos clientes pueden completar el alta sin intervención en Railway ni compartir sesión, datos, tokens o panel.
- Cada webhook se atribuye con `entry.id` + IDs Meta mapeados y cada WABA tiene una suscripción confirmada.
- Una carga maliciosa de otro workspace falla en todas las rutas, jobs, descargas, sockets, push y acciones de administración.
- El mismo mensaje no crea dos respuestas/lead por reintentos.
- La caída/revocación de una integración no afecta el webhook ni las credenciales de otros clientes.
- Ops puede suspender, reactivar, ver uso y revisar salud de forma trazable sin entrar al contenido de conversaciones.
- Se han probado exportar y borrar un workspace, recuperar un backup y rotar secretos sin impactar otros.

## Conclusión

Sí, se pueden agregar otros negocios al mismo producto sin desplegar una app por negocio, pero la unidad de alta es un `Workspace` y una integración Meta consentida, no simplemente añadir otro teléfono al selector. La ruta correcta para crecer es una app central con Embedded Signup, suscripción individual de cada WABA y callback compartido; los webhooks se separan en backend por WABA/número y tenant. El punto más importante detectado antes del código es corregir la granularidad de la cola: no etiquetar un payload potencialmente agrupado usando únicamente el primer número.

## Fuentes oficiales consultadas

- [Meta: inicio de webhooks, verificación, firma SHA-256, notificaciones agrupadas y retries](https://developers.facebook.com/docs/graph-api/webhooks/getting-started).
- [Meta WhatsApp Cloud API: subscribe a una WABA; todos los números de esa cuenta usan el endpoint Webhooks configurado](https://www.postman.com/meta/whatsapp-business-platform/request/c1ai24q/subscribe-to-your-waba).
- [Meta Graph API: consultar apps suscritas a una WABA](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/subscribed_apps).
- [Meta: Embedded Signup para Solution Partners, Tech Providers y Tech Partners](https://www.postman.com/meta/whatsapp-business-platform/collection/du6gzjv/embedded-signup).
- [Meta: override de callback por WABA](https://www.postman.com/meta/whatsapp-business-platform/request/l6a09ow/override-callback-url).
