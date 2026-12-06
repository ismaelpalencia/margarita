# Simulación: próximos endpoints de Meta para Margarita

**Fecha:** 6 de diciembre de 2026
**Base:** `main` en `03a951e`; inspección estática del código y revisión de documentación oficial de Meta. No se hicieron llamadas a una cuenta real. La analítica de entrega descrita abajo se implementó en la rama de trabajo; véase [`simulacion-implementacion-mejoras-meta.md`](simulacion-implementacion-mejoras-meta.md).

## Resultado corto

Margarita ya integra mensajes y estados, medios, reacciones, lectura, indicadores de escritura, plantillas, Flows, llamadas, perfil, catálogo, bloqueo, salud de WABA/número, suscripciones de webhook y analítica de costo de mensajes/llamadas. Agregar endpoints por cantidad duplicaría funciones y sumaría permisos y puntos de falla.

La oportunidad más segura para la siguiente mejora es completar la analítica existente con mensajes **enviados y entregados por Meta, desglosados por número y periodo**. Es una consulta de lectura y complementa los costos y llamadas que ya aparecen en «Analítica Meta».

La mayor oportunidad de producto a mediano plazo es el endpoint de intercambio de datos para WhatsApp Flows, que hoy Margarita rechaza explícitamente. Esa capacidad permite validar respuestas y devolver datos/pantallas dinámicas, pero requiere una fase de seguridad y cifrado; no se debe mezclar con una mejora pequeña del panel.

## Inventario de lo que ya existe

Revisado en `src/services/whatsapp-cloud-operations.service.ts`, `src/services/template.service.ts`, `src/services/meta-webhook-handler.service.ts` y los controladores/paneles correspondientes:

- `/{PHONE_NUMBER_ID}/messages`: enviar, marcar leído, indicador de escritura, reacción, recibir estados por webhook.
- `/{PHONE_NUMBER_ID}/media` y recurso de medios: cargar, recuperar, descargar localmente y eliminar medios remotos.
- `/{WABA_ID}/message_templates`: crear, listar/sincronizar y eliminar plantillas. El webhook `message_template_status_update` actualiza el estado local.
- `/{WABA_ID}/flows` y operaciones sobre Flow: listar, crear, editar borrador, publicar, clonar, retirar; la respuesta de Flow se conserva en la conversación.
- `/{WABA_ID}/product_catalogs` y `/products`: listar catálogo y productos.
- `/{WABA_ID}/subscribed_apps`, detalle de WABA y `/{WABA_ID}/phone_numbers`: salud, apps suscritas, números y límites.
- `/{PHONE_NUMBER_ID}/whatsapp_business_profile`: consultar/actualizar perfil; leer estado/calidad del número.
- Webhooks `messages`, estados, llamadas, cambios de estado de plantilla y calidad de número.
- `/{WABA_ID}/pricing_analytics` y `/{WABA_ID}/call_analytics`: importes/volumen y métricas agregadas de llamadas; ya se muestran desde el panel cuando el administrador las consulta.

El borde `analytics` de WABA no se encontraba conectado y se implementó como fuente parcial de analítica. `message_template_previews` no soporta operaciones según su referencia actual y no se integra. El Flow Data Endpoint tampoco está implementado: el controlador rechaza Flow JSON con `data_exchange`/`endpoint_uri` y el listado excluye Flows que lo usan.

## Recorrido simulado

1. El administrador abre WhatsApp, elige WABA y revisa salud; ya ve estado, verificación, calidad del número y apps suscritas.
2. Selecciona analítica para 7, 30 o 90 días; hoy recibe volumen/costo de mensajes y cantidad/costo de llamadas. La persona pregunta cuántos mensajes Meta marca como enviados y entregados, y no obtiene esa comparación en la misma vista.
3. Se consulta el borde de analítica de la WABA por el periodo elegido; Meta devuelve datos agregados por tiempo y teléfono. La app debe mostrar sent/delivered y tasa de entrega, sin confundirlos con costos ni con el estado individual almacenado por Margarita.
4. Si Meta no habilita métricas para una cuenta o falla solo esa consulta, costos y llamadas deben seguir visibles; se indica qué bloque falló, su hora y un botón para reintentar.
5. El usuario prepara un Flow con una pregunta que depende de una respuesta anterior. Hoy el editor no puede ejecutar consulta/validación externa y lo rechaza. El endpoint de datos sería la fase posterior: recibe el intercambio cifrado, valida y responde al teléfono antes de continuar.
6. La creación de plantillas mantiene el formulario existente. La referencia de `message_template_previews` no permite operaciones utilizables desde Margarita, así que no se agrega una preview que pueda confundirse con la de Meta.
7. En alta de número, integrar registro/verificación por API podría reducir pasos, pero un error de PIN o registro puede dejar el número sin servicio. Se conserva el alta actual guiada hasta tener un asistente transaccional y recuperación ensayada.

## Candidatos ordenados

| Prioridad | Endpoint/capacidad | Beneficio | Esfuerzo y riesgo |
| --- | --- | --- | --- |
| 1 | `GET /{WABA_ID}?fields=analytics.start(...).end(...).granularity(DAY)` | Muestra enviados/entregados agregados por teléfono y periodo; completa «Analítica Meta». | Bajo–medio; solo lectura, requiere comprobar permisos y disponibilidad por WABA. |
| — | `message_template_previews` | Descartado: la referencia actual no expone operaciones de lectura/escritura y limita el recurso a previews de autenticación. | No se implementa hasta que Meta publique una operación soportada para el caso de uso. |
| 3 | WhatsApp Flows Data Endpoint | Habilita `data_exchange`, validación de entradas y respuesta dinámica del servidor; puede alimentar leads estructurados con consentimiento y mapeo explícito. | Alto; clave privada por app/Flow, cifrado/descifrado, firmas, disponibilidad, latencia, compatibilidad de versiones, privacidad, reintentos e idempotencia. Hoy no está soportado. |
| 4 | Embedded Signup / alta Meta dentro de Margarita | Reduce captura manual de WABA, números y permisos. Meta lo ofrece como flujo de onboarding desde el producto. | Alto y externo al CRUD de Graph; requiere elegibilidad como Tech Provider, permisos/acceso de Meta, callbacks, intercambio/rotación de tokens y soporte de errores. |
| 5 | Registro/verificación de número (`request_code`, `verify_code`, `register`) | Completa el alta desde el panel. | Medio–alto y afecta servicio real; conservar deshabilitado hasta tener comprobaciones y rollback manuales. |

No priorizaría ahora Groups API, Marketing Messages Lite ni pagos de WhatsApp: son líneas de producto distintas, pueden exigir elegibilidad/configuración comercial adicional y no resuelven la principal fricción observada en el panel actual.

## Solución implementada en esta entrega

**Completar «Analítica Meta» con el borde WABA `analytics` de enviados/entregados.** Se agrega a la petición existente de analítica como resultado parcial independiente y se representa por número, fecha y tasa de entrega. Se mantiene el rango actual de 7/30/90 días y los bloques existentes de costos y llamadas.

### Reglas para no romper lo que ya funciona

- Solo lectura; no cambia mensajes, campañas, plantillas, permisos ni endpoints internos actuales.
- La consulta se dispara al pulsar el control de analítica; no en cada carga del panel ni en un temporizador.
- Si se conserva caché, clave por WABA, rango y versión de Graph; vencimiento corto. Un error de esta métrica no borra resultados parciales existentes.
- Mostrar que son agregados de Meta y que no sustituyen el estado por mensaje ni constituyen facturación final.
- No sumar métricas entre WABAs ni presentar como un único teléfono datos de varias cuentas.
- No persistir datos de Meta a largo plazo en la primera versión.

### Criterios de aceptación simulados

- WABA con dos números: el panel presenta series separadas y un total que coincide con la suma, sin cruzar otra cuenta.
- Cero mensajes: se muestran ceros y no una división inválida para la tasa.
- Falta permiso/no disponible: quedan visibles costos y llamadas, con error independiente en «entrega».
- Un administrador cambia la WABA mientras la petición está activa: la respuesta de la cuenta anterior no se mezcla con la seleccionada.
- Repetir consulta dentro de la caché no aumenta llamadas innecesarias; un usuario puede reintentar después de expirar.
- Los números y periodos de Meta no se presentan como datos por conversación o como factura.

## Revisión de versión de Graph

La versión por cuenta predeterminada del repositorio y `.env.example` es `v23.0`. La documentación oficial consultada indica que la versión más reciente es `v27.0`; la tabla de versiones marca el vencimiento de `v23.0` para el **8 de octubre de 2027**. Esto no requiere actualizar a ciegas ahora, pero sí ensayar compatibilidad y planear migración antes de esa fecha. No se debe adoptar un endpoint nuevo sin probarlo contra la versión guardada en cada cuenta.

## Pendientes que la simulación no resuelve

- El Flow Data Endpoint necesita diseño propio: almacenamiento de claves y rotación, protocolo de cifrado de Meta, validación de firma, campos sensibles, timeout, replay/idempotencia, audit log sin payloads sensibles y manejo de indisponibilidad. Debe mantenerse fuera del objetivo de la analítica.
- Embedded Signup cambia el flujo y el rol formal de Margarita frente a Meta; primero confirmar la situación de Tech Provider/Advanced Access con Meta.
- El valor de `analytics` debe compararse contra datos de prueba de una WABA elegible y permisos reales; la compilación no asegura que Meta lo habilite para todas las cuentas.

## Fuentes oficiales consultadas

- [WhatsApp Business Account Analytics](https://developers.facebook.com/docs/graph-api/reference/waba-analytics/): borde `analytics`, datos agregados como enviados/entregados y requisitos de permisos.
- [WhatsApp Business Account](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/): lista de bordes disponibles, incluidos los bordes de pricing, llamadas y el descriptor de `message_template_previews`; este último no expone una operación aprovechable.
- [WhatsApp Flows changelog](https://developers.facebook.com/documentation/business-messaging/whatsapp/flows/changelog): novedades de Flow endpoints y mejoras de seguridad Data API 4.0.
- [WhatsApp Business Platform](https://developers.facebook.com/documentation/business-messaging/whatsapp/overview/): Embedded Signup y onboarding de clientes.
- [Graph API versions](https://developers.facebook.com/docs/graph-api/changelog/versions/): versiones y fechas de vencimiento.
