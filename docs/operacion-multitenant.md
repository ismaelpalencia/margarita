# Operación multi-tenant inicial

**Revisión:** 9 de diciembre de 2026. Esta guía describe la base implementada en la rama `feat/multitenant-platform`; no certifica ni activa un despliegue compartido.

## Qué está implementado

- Un proceso de Margarita y una base PostgreSQL pueden contener varios workspaces; cada usuario pertenece a uno.
- Margarita Ops, guardado localmente fuera del repositorio, puede crear un workspace y su primer administrador, listar tenants, revisar sus WABA y pedir/confirmar la suscripción de la app central a una WABA.
- Cada entrega del webhook, después de validar la firma de la app Meta central, se separa por `entry`, valida `entry.id` junto con los números y se inserta individualmente en `WebhookEvent`. El worker valida otra vez la relación antes de procesarla. La clave de idempotencia ignora los cambios `calls`, que siguen su canal de llamadas existente.
- Las credenciales de Meta permanecen cifradas en Margarita. Ops no recibe tokens Meta, SDP ni mensajes.
- No se implementan Embedded Signup, dominios por negocio, usuario con acceso a varios workspaces ni aislamiento físico de base de datos. Stripe Billing cubre trial/cobro recurrente para workspaces provisionados; el alta pública sigue pendiente.

## Requisitos de plataforma

1. Usar un entorno aislado de staging con PostgreSQL desechable y una app Meta de prueba; no ensayar altas o webhooks sintéticos en la base de producción.
2. Configurar un único callback HTTPS de Margarita y validar firma con `META_APP_SECRET`. Configurar `META_VERIFY_TOKEN` como valor común del callback.
3. Configurar `META_APP_ID` en el servidor. La app central debe tener producto Webhooks/WhatsApp y permisos aprobados que permitan consultar y suscribir cada WABA.
4. Definir `PLATFORM_OPS_TOKEN` con un secreto aleatorio de al menos 32 caracteres. `OPS_API_TOKEN` se admite temporalmente por compatibilidad, pero la instancia compartida debe usar la variable específica de plataforma. No colocar el token en Angular, HTML, logs ni el repositorio.
5. Aplicar migraciones con `npx prisma migrate deploy` y luego construir el servidor. Hacer respaldo previo y comprobar restauración en staging.
6. Mantener `WEBHOOK_QUEUE_ENABLED=true` para procesar por la cola durable y supervisar sus eventos pendientes/fallidos.

Variables nuevas para esta capacidad:

```dotenv
META_APP_ID=<id de la aplicación central de Meta>
PLATFORM_OPS_TOKEN=<secreto aleatorio largo>
```

`PLATFORM_OPS_TOKEN` protege todos los endpoints bajo `/internal/ops/*`; las operaciones que cambian pago/estado siguen requiriendo confirmación en la consola local y quedan auditadas. El token no se comparte con administradores de negocio.

## Alta y conexión de un negocio

1. Abrir Margarita Ops en la computadora del operador. Registrar primero la URL HTTPS de la plataforma compartida como conexión de operaciones usando el token de plataforma; el token se guarda en el llavero del sistema.
2. Usar **T. Crear negocio en una plataforma compartida**. Capturar nombre, slug, perfil, primer administrador, contraseña temporal y operador. La contraseña se introduce oculta, se envía por HTTPS, se guarda como hash y se exige cambiar al primer acceso.
3. Confirmar que el tenant aparece en la lista con suscripción `PENDING_PAYMENT`. La creación no registra un WABA ni activa un plan.
4. Entregar acceso al administrador por un canal seguro. El administrador inicia sesión, cambia su contraseña y conecta la WABA desde el panel. La app Meta debe autorizar los permisos requeridos; después se sincronizan los números desde esa WABA.
5. En Margarita Ops, abrir la conexión de la plataforma, seleccionar el tenant y usar **7. Revisar suscripción de webhooks Meta**. Comparar nombre e ID de WABA. Solo si el estado indica pendiente, confirmar escribiendo `SUSCRIBIR <nombre>`; el servidor llama a Graph API y luego consulta `subscribed_apps` para verificar que la aplicación central aparezca.
6. En staging, recibir un mensaje de prueba por cada número y verificar que la conversación, el evento y la notificación pertenezcan al tenant correcto. El negocio puede conectar su número mientras está en `PENDING_PAYMENT`; no puede enviar salientes hasta iniciar el trial o tener un plan vigente. Cuando haya al menos un número activo, el administrador selecciona plan en Estado del sistema y abre Stripe Checkout.

Meta agrupa eventos bajo `entry.id` de WABA y los eventos de mensajes identifican el número con `metadata.phone_number_id`. La suscripción de cada WABA a la app central se hace con `POST /{WABA-ID}/subscribed_apps` y se comprueba consultando `GET` sobre el mismo recurso. Ver la [referencia de suscripción de Meta](https://www.postman.com/meta/whatsapp-business-platform/request/c1ai24q/subscribe-to-your-waba). La disponibilidad de permisos y de onboarding depende de Meta.


## Stripe Billing y prueba de 14 días

La cuenta del negocio se provisiona primero desde Margarita Ops; no existe registro público. El workspace empieza en `PENDING_PAYMENT`. Conectar/sincronizar un número está permitido para terminar la configuración, pero los envíos salientes, campañas, llamadas y respuestas de IA se mantienen bloqueados hasta que Stripe confirme la prueba o el pago. El administrador selecciona uno de los tres planes en **Panel → Administración → Estado del sistema**, acepta el aviso de cobro y agrega su tarjeta en Stripe Checkout. El trial dura 14 días y se cancela al finalizar si Stripe no tiene un método de pago utilizable.

Antes de habilitar Stripe en producción:

1. Crear Products y Prices recurrentes mensuales en MXN: $499, $1,990 y $4,900, con `tax_behavior=exclusive`.
2. Configurar Stripe Tax, domicilio fiscal y registro aplicable; Checkout solicita dirección y permite capturar RFC. Confirmar con el responsable fiscal cómo se factura antes de cobrar en vivo.
3. En Railway, configurar `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID_AUTOSERVICIO`, `STRIPE_PRICE_ID_NEGOCIO` y `STRIPE_PRICE_ID_PRO`. No poner claves en Angular, la CLI ni documentos públicos.
4. Crear el webhook `https://<dominio>/webhooks/stripe` y suscribirlo a `checkout.session.completed`, `checkout.session.expired`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid` e `invoice.payment_failed`. Copiar su signing secret a `STRIPE_WEBHOOK_SECRET`.
5. Crear una configuración de Customer Portal que permita actualización de método de pago y cancelación al final del periodo. Desactivar cambio de producto/plan; los cambios se hacen desde Stripe por Ops y se sincronizan por webhook. Definir `STRIPE_PORTAL_CONFIGURATION_ID`.
6. En modo test, validar importe base, impuesto, trial, cancelación, tarjeta rechazada, renovación y repetición/desorden de webhooks. Simular que el webhook está caído y comprobar que Stripe reintenta. No activar claves live hasta completar estas pruebas y una validación fiscal.

El aviso de fin de trial/renovación aparece en el panel desde seis días antes y se mantiene visible mientras la fecha está dentro de ese plazo. No se envía correo desde Margarita. Por esta decisión, una cuenta que no vuelva a entrar al panel podría no ver el aviso; el texto del checkout explica el cobro y Stripe envía sus propios avisos según la configuración de la cuenta. La tarjeta no se almacena en Margarita.

## Operación CLI

El CLI sigue viviendo en `~/Desktop/margarita-ops/`, fuera del repositorio de la aplicación. Puede tener una entrada de registro por tenant que apunte a la misma URL de plataforma; no son despliegues separados. Su registro local guarda alias, URL y slug; las credenciales van al llavero del sistema operativo. La opción **L. Listar negocios** permite elegir la conexión/plataforma que se consulta. El menú **7** es una operación de lectura hasta que se confirma expresamente la suscripción a Meta.

La CLI no provisiona Railway, no crea bases, dominios ni recursos Meta, no lee mensajes y no administra secretos de WABA. El usuario de plataforma puede crear tenants, listar, consultar el estado comercial y reconciliar webhooks. Para pagos por transferencia, Ops puede registrar el periodo manual. Una suscripción con `activationSource=STRIPE_BILLING` no admite activación manual para evitar que la cuota y el precio cobrado se desincronicen; los cambios de plan se hacen en Stripe y llegan por webhook. Para suspender/revisar estado, usar las opciones existentes y verificar el resultado consultando de nuevo al servidor.

## Aceptación mínima antes de conectar clientes reales

Usar dos workspaces ficticios A y B en staging y números Meta de prueba distintos. Guardar evidencia sin PII, tokens ni cuerpos de mensajes.

| Escenario | Resultado requerido |
| --- | --- |
| Admin A inicia sesión y consulta conversación/lead de B por ID | 404/403; no se devuelve ni modifica el recurso |
| Agente A intenta abrir un número/conversación de B | Rechazo del servidor, aunque manipule URL o petición |
| Webhook válido de WABA A con número A | Una unidad de cola con workspace A; solo A recibe conversación y avisos |
| Entrada cuyo WABA A declara un `phone_number_id` de B | Entrada rechazada y auditada, sin crear/modificar conversación |
| Entrada con WABA/número inactivo o desconocido | Entrada omitida y error observable, sin tenant predeterminado |
| Lote de Meta con entradas A y B | Dos unidades en cola con dueños independientes; un fallo de A no contamina B |
| Meta reintenta una entrada idéntica | La restricción de `dedupeKey` evita duplicado en cola |
| Webhook con firma inválida o app secret ausente en producción | 401 y cero procesamiento |
| Token de Ops ausente/incorrecto y ráfaga por encima del límite | Sin acceso o rate-limit; no expone datos de cuenta |
| WABA aún no suscrita a la app central | Ops lo marca pendiente; reconciliar requiere confirmación y la verificación posterior debe dar suscrita |
| Tenant suspendido | No permite autenticación/operación; reactivación sigue la política comercial |
| Restaurar respaldo de staging | Se conservan relaciones workspace, WABA, números, cola e índices únicos |

Además de estas pruebas, revisar jobs, Socket.IO, endpoints de exportación, medios/objetos, respaldos y logs con identificadores cruzados. El código mantiene workspace en las rutas principales, pero la aceptación debe cubrir todas las funciones realmente usadas por cada cliente.

## Límites y decisión de salida

El modelo es una base multi-tenant para operación controlada por un operador, no una oferta de alta pública. Requiere una revisión de aislamiento completa en staging, revisión de permisos Meta y prueba de restauración antes de conectarlo a negocios reales. Si se necesita una separación contractual fuerte, una app Meta por cliente, usuarios compartidos entre empresas o dominios propios, esa arquitectura requiere trabajo adicional; no debe improvisarse con las rutas actuales.

La simulación y los detalles de la decisión Meta/CLI están en [`simulacion-multitenant-meta-cli.md`](simulacion-multitenant-meta-cli.md) y [`simulacion-multi-tenant.md`](simulacion-multi-tenant.md).
## Cambio gradual de dominio

Para cambiar el acceso sin cortar el dominio vigente, agrega primero el nuevo dominio personalizado en Railway y su CNAME en DNS. Cuando Railway muestre el certificado activo, configura `APP_URL` con el host nuevo y `APP_URL_ALIASES` con el anterior. Prueba inicio de sesión, acciones con CSRF, sockets y webhooks; luego actualiza el callback de Meta y los enlaces externos. Retira el dominio anterior solo después de comprobar la transición. `APP_URL_ALIASES` admite una lista separada por comas y solo abre el origen a esos hosts exactos.

## Limpieza de datos operativos

Para vaciar el historial de un workspace sin eliminar su configuración, usa el comando de limpieza únicamente después de validar un respaldo y aplicar las migraciones:

```bash
npm run db:clean-workspace-operational:dist -- --workspace-slug=palencia --confirm=CLEAN-palencia-OPERATIONAL-DATA
```

El proceso pausa temporalmente la cola de webhooks y campañas, conserva los WAMID ya procesados y establece una fecha de corte para que Meta no reconstruya mensajes antiguos con reintentos. Elimina contactos, conversaciones, mensajes, llamadas, leads, campañas, eventos de webhook, bitácoras y consumos históricos; intenta borrar los adjuntos asociados de R2 y del disco. Conserva workspace, usuarios, WABAs, números, secretos, preferencias, plantillas, flujos, respuestas rápidas, etiquetas, conocimiento, plan, suscripción y pagos registrados. Reinicia los contadores mensuales de uso. Mantiene solo el hash ciego, fecha y origen del consentimiento/baja, sin conservar teléfono ni perfil, para que una baja anterior siga respetándose si el contacto vuelve a escribir.

El respaldo de PostgreSQL no incluye archivos de medios. Confirma que los adjuntos antiguos pueden perderse antes de ejecutar. Si el comando termina con error, verifica el estado del workspace y los adjuntos antes de reintentar. La fecha de corte se revierte cuando la transacción falla; la pausa se libera al finalizar.

No ejecutar sobre otro workspace por analogía: cambia el slug y la confirmación exacta, y valida primero el alcance de retención requerido por ese negocio.
