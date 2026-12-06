# Simulación de implementación: mejoras de operaciones Meta

**Fecha:** 6 de diciembre de 2026
**Base:** revisión estática de `feat/meta-ops-enhancements` sobre `main` (`03a951e`). No se contactó una WABA real ni se usaron credenciales de producción.

## Solución única

Ampliar el portal de WhatsApp con una estrategia aditiva: mantener la conexión manual y los caminos actuales; sumar analítica de entrega y vista previa de plantillas como herramientas de lectura; y poner las operaciones de conexión/registro y Flows con endpoint detrás de capacidades explícitas que se habilitan solo cuando Meta y el despliegue estén configurados. Cada operación queda ligada a la WABA o al número activo que la originó. No cambiar el envío de mensajes, llamadas ni el almacenamiento de conversaciones.

## Simulación de uso y huecos detectados

### 1. Analítica de mensajes enviados y entregados

1. Un administrador cambia a una WABA y solicita un rango de fechas desde «Analítica Meta».
2. El servidor consulta la analítica WABA de forma independiente de precios y llamadas y devuelve las series separadas por teléfono.
3. La interfaz descarta la respuesta si, mientras cargaba, el administrador cambió de WABA; un error de permisos conserva los otros paneles.

Huecos: Meta puede no ofrecer el dato para una cuenta; los periodos y granularidad pueden variar; combinar varias WABAs daría totales engañosos.
Solución: sin persistencia ni suma entre WABAs, mostrar serie por número, tasa solo cuando enviados > 0, error parcial con reintento y estado vacío explícito.

### 2. Plantillas y previsualización

1. La persona selecciona idioma/categoría y completa cuerpo, variables y componentes.
2. Solicita una vista previa de Meta; se conserva el formulario si la API no puede representar un componente.
3. Solo después decide enviar la plantilla a revisión, usando el flujo actual.

Hueco: la referencia actual de Meta indica que `message_template_previews` no soporta operaciones de lectura, creación, actualización o borrado y describe el recurso como vista previa de plantillas de autenticación. No existe base para agregar una vista previa genérica desde Margarita.
Solución: no añadir una simulación local que parezca una vista oficial. Mantener el creador actual y descartar el endpoint como candidato hasta que Meta publique una operación usable para las categorías que Margarita crea. La aprobación se mantiene en Meta.

### 3. Flows con endpoint de datos

1. Un Flow publicado pide intercambio de datos; Meta envía un sobre cifrado al endpoint HTTPS.
2. El endpoint descifra AES key mediante RSA-OAEP-SHA256, descifra el sobre AES-128-GCM, valida acción/pantalla/datos y construye respuesta cifrada con el IV invertido, según la versión de Data API.
3. El ping/health check responde el estado requerido; eventos de error se reconocen sin guardar datos sensibles.
4. La respuesta final normal continúa llegando como `nfm_reply`; la persistencia sigue el pipeline de mensajes ya existente.

Huecos: clave privada mal configurada, algoritmo/versiones mezcladas, payloads/replay abusivos, timeout y datos sensibles en logs. El editor actual rechaza expresamente los Flows `data_exchange`.
Solución: endpoint separado con feature flag apagado por defecto, límites de tamaño/tiempo, validación estricta, respuestas sin acceso a Prisma/Meta tokens, logs solo con tipo/resultado, configuración de clave y versión documentada. Al no existir aún un editor visual para construir reglas de negocio dinámicas, la primera versión responde solo health check y un contrato de intercambio acotado; no inventa mapeos de leads ni ejecuta acciones de negocio.

### 4. Conexión de una WABA con Embedded Signup

1. El administrador inicia Embedded Signup en una ventana Meta con `state` aleatorio y configuración de Meta.
2. Meta devuelve el código OAuth y los IDs del negocio/WABA/números; el navegador remite el código al servidor.
3. El servidor comprueba `state`, intercambia el código usando secretos solo del servidor, valida acceso a WABA/números, cifra el token mediante la infraestructura de cuentas ya existente y crea la cuenta/números.
4. Si alguna verificación falla, no se crea un registro parcial y sigue disponible el alta manual actual.

Huecos: la integración requiere elegibilidad/Advanced Access, configuración vigente del Login for Business, dominios y callbacks; el protocolo ha evolucionado. Los IDs reportados por navegador no son prueba de acceso.
Solución: feature apagado si faltan configuración y permisos; intercambio exclusivamente backend, `state` de un solo uso, validar IDs con Graph usando el token intercambiado, transacción y claves únicas existentes. Sin credenciales/config Meta no se puede certificar la conexión real.

### 5. Verificación y registro de número

1. Administrador elige un número de la cuenta activa y solicita código por SMS o llamada.
2. Introduce el código recibido; se verifica. El registro final exige confirmar el PIN de dos pasos por separado.
3. Se vuelve a consultar salud del número y se conserva el alta manual como salida de recuperación.

Huecos: intentos repetidos pueden bloquear temporalmente el registro; un PIN equivocado o un número/coexistencia incompatible puede afectar el servicio; Meta no ofrece rollback automático garantizado.
Solución: operaciones de escritura apagadas por defecto, rol administrador, número explícito, confirmación y límites locales, PIN nunca persistido/logueado y pasos explícitos con advertencia. No automatizar ni ejecutar el registro durante pruebas.

## Cruces del sistema simulados

- **Cambio de WABA/número durante solicitudes:** etiquetar cada solicitud con ID de cuenta/número y descartar respuesta fuera de contexto.
- **Agente vs administrador:** onboarding, preview, salud y registro solo en admin; el panel operativo de agente no obtiene nuevos permisos.
- **Plantillas y Flows:** todo lookup se realiza contra la WABA activa; no mezclar IDs ni sugerir que un preview aprueba contenido.
- **Llamadas y envío existente:** ningún endpoint nuevo comparte la señalización de llamadas o modifica `messages`.
- **Webhooks y datos de Flow:** se conserva el webhook normal de Margarita; el endpoint cifrado de Flow es ruta independiente, no altera eventos entrantes.
- **PWA/móvil:** controles de administración adaptables y con errores/estados de carga; no lanzar acciones de escritura al cambiar de pestaña.
- **Instalación single-tenant:** configuración avanzada usa secretos de entorno en esta etapa. No se asume que esto resuelva multi-tenant ni se guarda un secreto global por cliente.

## Secuencia y límites de la entrega

1. Implementar y verificar analítica de entrega sin tocar envíos; no agregar el endpoint de preview no soportado.
2. Preparar operaciones de registro y Embedded Signup con validación, controles y feature flags; activar solo con configuración real.
3. Añadir endpoint cifrado de Flow aislado y apagado por defecto; probar con vectores oficiales/sandbox antes de habilitarlo para un Flow publicado.
4. Actualizar README y alcance de producción con requisitos, estado y pasos de configuración.

La simulación no prueba permisos de la app Meta, calidad real de una WABA, recepción de SMS/llamadas de verificación ni el intercambio real de Flow. Esos puntos requieren la app Meta del titular y una cuenta de prueba antes de encender cada flag.

## Fuentes

- [WABA Analytics](https://developers.facebook.com/docs/graph-api/reference/waba-analytics/)
- [WABA Graph API](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/)
- [Flows changelog y Data API](https://developers.facebook.com/documentation/business-messaging/whatsapp/flows/changelog)
- [Embedded Signup](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/)
- [Registro de número](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account-to-number-current-status/register/)
- [Versiones de Graph API](https://developers.facebook.com/docs/graph-api/changelog/versions/)
