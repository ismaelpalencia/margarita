# Simulación: Margarita para varios negocios en una instalación

**Fecha:** 6 de diciembre de 2026
**Base:** `main` en `03a951e`. Revisión estática del código y recorrido simulado; no se ejecutaron escenarios con clientes o credenciales reales.

## Pregunta y decisión propuesta

Sí es viable servir varios negocios desde un despliegue de Margarita. No requiere rehacer el producto desde cero: `Workspace` ya es una entidad central y la mayoría de los datos operativos se guardan con `workspaceId`. El trabajo difícil es convertir la frontera de workspace en una garantía completa en autenticación, dominios, consultas, webhooks, integraciones, trabajos, notificaciones y operación.

**Solución única recomendada para el primer SaaS:** un servicio Angular/Express y PostgreSQL compartidos, con un subdominio por negocio bajo un dominio de Margarita, por ejemplo `acme.panel.margaritaapp.org` y `norte.panel.margaritaapp.org`. El subdominio resuelve a un `Workspace`; el usuario sigue perteneciendo a un solo workspace, como hoy. En esta primera etapa no habrá cambio de workspace dentro de una sesión ni dominios personalizados por cliente.

Así se reutilizan los roles y sesiones actuales y se evita mezclar en una misma cuenta identidades de empresas distintas. Más adelante se puede diseñar membresía multi-workspace/SSO si usuarios necesitan alternar entre negocios.

## Estado encontrado en el repositorio

### Cimientos existentes

- `Workspace` ya tiene estado, slug, perfil y configuración operativa.
- Usuarios, números/WABA, contactos, conversaciones, mensajes, leads, campañas, IA, Flows, llamadas, push y muchos otros modelos están relacionados con workspace.
- El usuario autenticado incluye `workspaceId`; el middleware del número activo lista números de ese workspace.
- Los eventos de Socket.IO usan salas `workspace:<id>` y las llamadas validan workspace en los tokens/contexto.
- Los medios se guardan bajo un prefijo `<workspaceId>/<messageId>`.
- Tokens de acceso y verify tokens de WhatsApp se cifran en Prisma por cuenta WABA.
- Los jobs recorren filas con `workspaceId` o resuelven el workspace desde el evento/número.

### Límites actuales que impiden considerarlo multi-tenant listo

- `User.workspaceId` es una relación directa a un único workspace y `emailHash` es único globalmente. El login actual busca una identidad sin pedir negocio; además, dos negocios no podrían importar usuarios con el mismo correo.
- `APP_URL` alimenta CORS, CSRF, sockets, enlaces absolutos, notificaciones y mensajes del sistema. `PRODUCT_DOMAIN`, `APP_NAME`, `META_APP_SECRET` y `META_VERIFY_TOKEN` también son configuración de instalación, no de tenant.
- La suscripción al webhook de Meta usa una ruta y configuración de firma compartidas. La entrada debe identificar el tenant exclusivamente por `phone_number_id`/WABA mapeado a un número activo. El evento desconocido no puede caer al workspace por defecto.
- La clave `ENCRYPTION_KEY` es única por proceso/base. Una filtración afecta credenciales y campos cifrados de todos los workspaces del despliegue.
- El selector de WABA/teléfono ya separa cuentas dentro del workspace; WABA no sustituye al límite de tenant. Una empresa puede tener varias WABA y teléfonos, pero no ver recursos de otra empresa.
- Los respaldos y restauraciones existentes operan a nivel de instalación/base. Una plataforma debe poder exportar, suspender y borrar un workspace individual sin restaurar o afectar a los demás.
- `Log` y `WebhookEvent` permiten `workspaceId` nulo. Esto puede ser válido para fallos globales/eventos no mapeados, pero no debe usarse para registrar datos operativos sin tenant identificado.

## Recorrido simulado de uso

1. **Alta del negocio.** Operaciones crea un `Workspace` con slug único, estado inicial pendiente, plan, zona horaria y límites. Se reserva `acme.panel.margaritaapp.org`; si el slug ya existe o contiene caracteres inseguros, el alta se rechaza.
2. **Conexión de Meta.** El negocio conecta su WABA a la aplicación Meta común de Margarita. La credencial específica de WABA queda cifrada en `WhatsAppAccount`; los `phone_number_id` son únicos en toda la plataforma. Cada número se vincula a una sola WABA y workspace.
3. **Alta de equipo.** El admin crea usuarios dentro del workspace. El primer piloto conserva usuarios separados por negocio. El mismo correo podrá existir en dos tenants después de cambiar la unicidad a `[workspaceId, emailHash]`; cada cuenta conserva su contraseña, rol, permisos por número y segundo factor.
4. **Inicio de sesión.** El host identifica el workspace antes de mostrar el login. Se valida usuario, workspace activo, sesión y rol dentro de ese tenant. Si el subdominio no existe/suspendió, se muestra una página controlada; nunca se elige silenciosamente el primer workspace.
5. **Operación diaria.** Bandeja, dashboard, leads, reportes, respuestas rápidas, campañas, plantillas, automatizaciones y selector de número quedan limitados por el workspace del usuario. Al cambiar teléfono, la lista solo contiene teléfonos de WABAs de ese mismo workspace.
6. **Mensaje entrante.** Meta envía el webhook común. Margarita verifica firma, identifica el teléfono por su ID global, obtiene cuenta y workspace, y encola el evento con esa identidad. Si no puede resolverla, responde según política segura, registra solo metadatos técnicos y no procesa el payload como mensaje de otro negocio.
7. **Respuesta saliente.** El servidor valida conversación/contacto/número contra el mismo workspace de la sesión. La credencial de la WABA se obtiene del número asociado; el navegador nunca recibe tokens de Meta.
8. **Llamada.** El JWT breve de llamada conserva `workspaceId`, `conversationId` y usuario. Calls valida contexto con Margarita. Las llamadas entrantes se mapean por número/WABA; eventos y errores se asocian al tenant correcto sin incluir SDP/tokens en logs.
9. **Tiempo real y push.** Socket.IO solo incorpora la sesión a la sala del workspace autorizado. Las notificaciones llevan tenant y enlace a su subdominio, sin datos de otros espacios. El push falla cerrado si usuario, sesión o workspace no coinciden.
10. **Fin de contrato.** La suspensión bloquea nuevas sesiones y trabajos/envíos para ese workspace. El borrado/exportación actúa solo en ese tenant; retención legal, respaldos y eliminación de medios se ejecutan con evidencia.

## Huecos simulados y controles necesarios

| Hueco | Qué puede salir mal | Control previsto |
| --- | --- | --- |
| Host/slug no unido a la sesión | Un enlace manipulado abre datos de otro negocio | Resolver host a tenant; autenticar usuario del mismo tenant; guardar `workspaceId` en sesión firmada; comprobarlo en cada request. |
| Consulta por ID sin filtro tenant | Acceso horizontal a conversación, archivo, lead, plantilla o llamada ajena | Revisión sistemática de cada ruta/servicio: consultar por `{ id, workspaceId }` o validar relación completa antes de leer, mutar, descargar o borrar. IDs difíciles de adivinar no sustituyen autorización. |
| Selección de número enviada por el cliente | Usar teléfono de otro negocio para mensajes/plantillas/campañas | Revalidar ownership con joins WABA→workspace en servidor; no confiar en cookies ni campos ocultos. |
| Webhook sin resolución exacta | Evento de un número desconocido contamina otro tenant | Índices globalmente únicos de IDs Meta, mapa inequívoco número→WABA→workspace, idempotencia y cuarentena de desconocidos. Una cuenta por defecto no existe. |
| URL/origen global | CSRF, sockets o push rechazan subdominios legítimos o aceptan orígenes indebidos | Resolver host desde una tabla controlada y validar allowlist exacta; no construir URLs confiando en `Host` sin validar. Cookie segura, host-only; sin `Domain=.margaritaapp.org` en la primera fase. |
| Usuario/correo duplicado | Conflicto de importación o login ambiguo | Unicidad compuesta por workspace y hash de email. Login presentado desde el subdominio; la búsqueda siempre incluye workspace. |
| Trabajo/cola con filtro incompleto | Una campaña o IA procesa registros de otro negocio o consume toda la capacidad | Cada job porta workspaceId; validar ownership al iniciar y dentro del job; cuotas/rate limits por tenant y límites de concurrencia. |
| Notificaciones en dispositivo compartido | Mensajes/títulos de un cliente aparecen dentro de otra sesión | Validar suscripción/usuario/tenant al despachar; usar URLs absolutas del dominio validado del tenant; no incluir texto sensible en push si el usuario no lo habilitó. |
| Backup de base completa | Imposibilidad de restaurar o borrar un único negocio | Diseñar exportación/restauración por workspace, respaldos cifrados y prueba de recuperación antes de ofrecer aislamiento operativo. |
| Clave de cifrado única | Compromiso de la clave expone datos cifrados de todos los clientes | Para MVP, acceso muy restringido, rotación ensayada y backups de clave separados. Antes de escalar, valorar KMS/envelope encryption y claves por tenant; afecta el middleware de Prisma y rotación de datos. |
| Admin de negocio confundido con operador SaaS | Admin de un cliente puede acceder a configuración de plataforma/otros tenants | Mantener `ADMIN` como rol del workspace. Añadir un rol/plano separado para operaciones SaaS, con MFA, acceso temporal, motivo y auditoría; sin reutilizar rutas de admin del cliente. |

## Límites de la primera versión propuesta

- Un despliegue web, una base compartida, almacenamiento compartido con prefijos por workspace.
- Subdominio Margarita por tenant; sin dominio propio del cliente.
- Un usuario pertenece a un workspace; sin selector multi-workspace/SSO.
- WABAs y números múltiples dentro de cada tenant, siempre filtrados por workspace.
- Una aplicación Meta central administrada por Margarita para el flujo de conexión. Si cada cliente exige su propio Meta App/secret, se debe ampliar el modelo de credenciales y validación de webhook antes de lanzar.
- Un conjunto de servicios Calls compartido, con autenticación tenant-aware y límites. Proveedor de IA y TURN se comparten a nivel infraestructura; credenciales/cuotas atribuibles por workspace cuando corresponda.
- El sistema no adquiere automáticamente facturación SaaS. Se requiere plan, cupos, estado de pago y proceso de suspensión; los cargos de Meta/TURN/IA deben separarse o medirse por cliente para poder comercializarlo correctamente.

## Orden de implementación recomendado

1. **Inventario de aislamiento y amenazas:** mapa de endpoints, jobs, sockets, descargas, exportaciones, webhooks, llamadas, operaciones de sistema y datos con workspace opcional. Crear pruebas negativas de acceso cruzado.
2. **Resolución de tenant y login:** modelo/índice de host, subdominios, login scoped, cookies, CORS/CSRF, URLs absolutas, PWA y sockets dinámicos; mantener un modo de compatibilidad para el tenant actual.
3. **Integraciones y webhook:** mover configuración de una empresa desde `.env` a registros por WABA/workspace cuando aplique; mantener secretos de plataforma separados; mapear eventos Meta a workspace; asegurar llamadas.
4. **Cierre de consultas y workers:** recorrer todas las rutas y `find*`/mutaciones por ID; adjuntar tenant a jobs, notificaciones, cuotas, logs operativos y llamadas.
5. **Consola SaaS mínima:** crear/suspender tenant, asignar plan/cupos, ver salud y uso agregado sin mostrar contenido de conversaciones; auditoría para soporte privilegiado.
6. **Migración y piloto:** importar una instalación actual como workspace inicial y otra como tenant secundario; validar duplicidad de email, usuarios, IDs de Meta, medios, push y claves; probar backup/export/delete de cada tenant por separado.
7. **Lanzamiento gradual:** solo tras pruebas automatizadas de aislamiento, carga, rate limits, restauración y webhooks reales con cuentas de prueba; mantener rollback al despliegue separado hasta aceptar el piloto.

## Complejidad y estimación

Complejidad **alta, pero abordable**. El modelo `Workspace` y el scoping existente recortan el trabajo. La mayor parte del riesgo está en que algunos límites hoy dependen de “una instalación = un negocio”, no en la pantalla de selector.

Estimación orientativa para una persona senior trabajando en el repositorio, con revisiones y pruebas aisladas: **3–5 semanas para un piloto interno limitado** (una app Meta central, subdominios Margarita, sin SSO ni dominios personalizados) y **6–10 semanas para una salida productiva con endurecimiento, migración, pruebas de aislamiento, exportación y operación SaaS**. No incluye aprobación de Meta, contratos, facturación integrada ni esperas de infraestructura. La cifra debe ajustarse al inventario real de queries y pruebas; no es compromiso de fecha.

## Criterios de no lanzamiento

- Falta una prueba que intente leer, editar, descargar, exportar y recibir en tiempo real recursos de otro workspace y verifique rechazo.
- Una llamada, webhook, notificación o trabajo periódico no puede identificar su workspace inequívocamente.
- No existe forma ensayada de exportar, borrar o restaurar un único tenant sin afectar a otros.
- Los secretos de clientes siguen en variables globales o pueden aparecer en logs.
- Los admins de tenant comparten privilegios con operaciones de plataforma.
- No hay límites por cliente para jobs, IA, almacenamiento, mensajes o concurrencia.

## Conclusión

Se puede dejar de desplegar una copia por negocio, pero no conviene activar múltiples clientes solo porque la base tiene `workspaceId`. La recomendación es desplegar una instancia compartida con subdominios por tenant, login scoped y sin SSO inicial; cerrar primero los límites de seguridad y las configuraciones globales. El principal hito antes de código es completar el inventario de aislamiento endpoint por endpoint y aceptar la política de Meta compartida y el modelo de operación comercial.
