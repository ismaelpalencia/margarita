# Implementación multi-WABA

## Alcance de la primera entrega

Permitir varias cuentas de WhatsApp Business (WABA) dentro de un mismo workspace de Margarita. Se asume que las cuentas pertenecen al mismo negocio y comparten contactos, IA, horarios y operación. Para negocios independientes se mantienen workspaces separados.

La bandeja sigue seleccionando un número. El número seleccionado determina de forma inequívoca su WABA y sus credenciales. Las funciones administrativas de cuenta seleccionan una WABA explícitamente.

## Modelo de contexto

- `workspaceId`: límite de autorización y organización de Margarita.
- `whatsappAccountId`: identidad de WABA y recursos de cuenta (plantillas, Flows, catálogos y salud).
- `whatsappNumberId`: identidad de línea para conversaciones, mensajes, llamadas, leads, métricas y permisos.
- Ningún identificador de cuenta recibido del navegador puede sobrescribir la WABA derivada de una conversación o número.
- No se usa otra WABA como fallback ante credenciales inválidas o recursos inexistentes.

## Invariantes de seguridad y consistencia

1. Toda consulta de WABA, número, plantilla o Flow queda limitada al workspace autenticado.
2. Para enviar una plantilla, el `whatsappAccountId` de la plantilla debe ser el mismo que el de la línea de la conversación.
3. Para enviar un Flow, el Flow debe pertenecer a la WABA de la línea destino.
4. Campaña, plantilla y número destino deben pertenecer a la misma WABA; se valida al guardar y al ejecutar envíos programados.
5. El webhook valida firma con el App Secret común, resuelve el número por `phone_number_id` y comprueba que `entry.id` corresponda a la WABA propietaria del número cuando el evento lo incluya.
6. El `verify_token` de la verificación del callback es configuración de la app/webhook, no una selección arbitraria de la primera WABA. El runtime usa `META_VERIFY_TOKEN`; sin la variable, acepta solo valores legados coincidentes.
7. Desconectar una WABA no elimina cuentas, números ni historial. Se bloquean nuevas operaciones y se preservan referencias históricas.
8. Los registros existentes conservan la asociación actual al migrar; no se reasignan mensajes ni conversaciones.

## Secuencia de implementación

### 1. Resolver primero el contrato compartido del webhook — listo

- Añadir `META_VERIFY_TOKEN` a `appConfig` y usarlo para el handshake del callback.
- Compatibilidad temporal: si la variable no está configurada, permitir el verify token almacenado solo cuando todas las WABA activas del workspace coincidan; rechazar configuraciones ambiguas, sin elegir la primera fila.
- Mantener validación de `X-Hub-Signature-256` con el App Secret existente.
- Añadir pruebas para app token configurado, instalación anterior con una WABA y varias WABA con tokens incompatibles.
- Implementado en `appConfig.metaVerifyToken` y `WebhookService`; la suite focalizada cubre prioridad global, compatibilidad y rechazo de ambigüedad.

### 2. Modelo y migración compatible — implementado; pendiente ensayo con copia de datos

- Quitar la unicidad de `WhatsAppAccount.workspaceId`; agregar unicidad de negocio por workspace y WABA.
- Añadir estado de conexión/desactivación sin borrar las cuentas desconectadas.
- Asociar `Template` a `WhatsAppAccount` y cambiar su unicidad a WABA + nombre + idioma.
- Migrar plantillas existentes a la única WABA que hoy posee cada workspace.
- Añadir índices/relaciones necesarios y preservar las FK/historial de campañas.
- Antes de alterar datos, la migración aborta con un mensaje claro si encuentra plantillas cuyo workspace no tiene WABA; después las vincula a la cuenta existente.
- La relación de plantilla permite `NULL` solo para preservar la exportación/borrado en cascada del workspace si se purga una cuenta; las escrituras y listados operativos actuales siempre exigen la WABA activa.
- La WABA se identifica de forma única por su Business Account ID; los Flows guardados en respuestas rápidas y las plantillas conservan su vínculo a la WABA.
- El diff Prisma contra `origin/main` coincide con los cambios estructurales. La cadena completa y la migración nueva pasaron en PostgreSQL 18.7 temporal. En una copia con los 56 pasos anteriores y registros fixture, la migración vinculó una plantilla y una respuesta rápida Flow a la WABA existente; después se agregó una segunda WABA con una plantilla homónima.
- No se aplicó la migración a datos de cliente ni a producción. La prueba fixture es controlada y no sustituye un ensayo con un respaldo real sanitizado.

### 3. Resolución central del contexto

Crear un servicio de contexto WhatsApp con resolutores explícitos:

- por número autorizado y workspace;
- por conversación autorizada y su número;
- por WABA explícita y workspace para operaciones administrativas;
- por `phone_number_id` para webhook.

El contexto resuelto entrega cuenta, número cuando aplique, credenciales descifradas en memoria y versión Graph. Los tokens nunca se devuelven al cliente ni se registran.

Avance: `WhatsAppAccountContextService` rechaza operaciones antiguas basadas solo en workspace cuando hay más de una WABA. Envíos, plantillas, campañas, Flows/respuestas rápidas y descarga de medios derivan la cuenta del número/hilo; la administración recibe la WABA del selector y la valida contra el workspace.

### 4. Cuenta y selector de administración — implementado parcialmente

- Permitir listar, agregar, editar y activar/desactivar WABA sin borrar el historial.
- El panel permite elegir una WABA por su nombre descriptivo (con el ID de Meta como referencia) y limita números, consumo, credenciales, Flows, catálogos, salud y analítica a esa selección. En la sección de números se puede filtrar una línea específica o mostrar todas las líneas de la WABA.
- Falta probar el flujo de desconexión/reactivación con números asignados y permisos de agentes.
- Mantener el selector diario por número en el shell operativo. En administración, usar el selector WABA y después el filtro por teléfono, sin añadir un segundo selector de WABA al shell.
- Al agregar una WABA, importar/verificar sus números dentro de esa WABA y comprobar la suscripción del webhook.

### 5. Envíos y recursos de cuenta — implementado; requiere pruebas integrales

- Adaptar plantillas para listar, sincronizar, crear y borrar dentro de una WABA.
- Resolver plantillas permitidas según el número de la conversación y validar de nuevo en backend al enviar.
- Adaptar Flows, catálogos, salud y analítica para recibir y autorizar el contexto WABA.
- Vincular referencias de Flow de respuestas rápidas a su WABA; las respuestas de texto siguen compartidas en el workspace.
- Validar consistencia de campaña/plantilla/número tanto al crear como en el worker de ejecución.
- Descargar medios con la cuenta derivada del mensaje/conversación, nunca por búsqueda de workspace.

### 6. Webhooks y llamadas — aislamiento implementado; falta prueba real con Meta

- Resolver cada evento por número y cotejar el WABA del `entry`; el Call Service rechaza eventos de llamada cuyo `entry.id` no coincide con la WABA dueña del número.
- Manejar eventos de cuenta sin teléfono (plantillas/calidad) con una resolución explícita de WABA.
- Conservar las llamadas enlazadas a la conversación y obtener credenciales de la WABA del número. Falta probar entrantes y salientes en vivo con dos WABA.
- Rechazar eventos ambiguos o inconsistentes; no procesarlos con otra cuenta.

### 7. Interfaz y documentación de producto — parcial

- Añadir gestión/listado de WABA en administración con selector, estado de conexión y números asociados; faltan controles de ciclo de vida para WABA.
- Filtrar plantillas y Flows administrativos por WABA elegida.
- En bandeja y conversación mantener la línea como contexto visible y fuente de selección.
- Mantener README y alcance de producción indicando que el soporte multi-WABA está en desarrollo y aún no está listo para producción.

## Simulaciones de aceptación

1. Mismo contacto escribe a A1 y B1: se mantienen dos conversaciones por número y se usan credenciales distintas.
2. Agente autorizado para A1 pero no B1: no lista ni abre conversaciones de B1 y no puede enviar desde B1.
3. Plantilla de A enviada desde B1: el backend la rechaza antes de llamar a Meta.
4. Campaña B1 + plantilla A: se rechaza al guardar; si el dato se altera tras programarla, se rechaza también al ejecutar.
5. Flow de A usado en respuesta rápida de B1: no se ofrece en UI y el backend lo rechaza.
6. Webhook con número de B y `entry.id` de A: se registra como inconsistente sin crear/actualizar conversación.
7. Token de B inválido: operación de B falla con error claro y nunca intenta el token de A.
8. Desconexión de B: se conserva historial, se impiden envíos nuevos y A sigue operando.
9. Cambio de B1 a A1: resumen, bandeja, insignias y datos se recalculan para A1 sin estado residual de B1.
10. Recursos administrativos: plantillas, Flows, catálogos, salud y calidad consultan la WABA elegida.

## Verificación técnica por etapa

- Migración aplicada a una base temporal con fixture representativo y comprobación de asociaciones; falta repetir con un respaldo sanitizado de producción.
- Unit tests del resolver: workspace cruzado, número inactivo, permisos, conversación y WABA incorrectos.
- Tests de servicios para plantillas, campañas, Flow, media, webhook y llamadas con dos WABA simuladas.
- `npx tsc --noEmit`, `npm test`, `npm run build`, `npm --prefix frontend run build` y `npm --prefix frontend test -- --watch=false`.
- Revisión manual responsive de administración, bandeja y conversación en modo claro/oscuro.
- Prueba manual con dos WABA de prueba en Meta antes de producción; no se consideran suficientes mocks para confirmar suscripciones o permisos reales.

## Fuera de alcance

- Separar IA, contactos, horarios, consentimiento u otros datos por marca/empresa dentro del mismo workspace.
- RAG, embeddings, cambios a endpoints públicos sin necesidad, llamadas nuevas, grabación o transcripción.
- Cambios al backend de Meta o automatización de onboarding que requiera permisos no disponibles.
- Borrado físico de WABA/números con historial.
