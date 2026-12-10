# Índice de documentación

Este índice se revisó el **9 de diciembre de 2026** para ubicar fuentes vigentes, materiales históricos y documentos protegidos. La fecha en la tabla indica cuándo se comprobó su ubicación/estado; salvo que se indique “contenido revisado”, no es una certificación técnica línea por línea.

Usa `alcance-produccion.md` para el estado funcional, `precios.md` para oferta comercial y `configuracion-por-negocio.md` para cada alta. Los documentos legales y de seguridad deben conservarse y consultarse con su responsable.

| Documento | Para qué sirve | Estado | Última revisión |
| --- | --- | --- | --- |
| [`alcance-produccion.md`](alcance-produccion.md) | Estado funcional, límites, arquitectura, seguridad, planes y operación | vigente | 2026-12-09, trial y Stripe Billing documentados |
| [`aceptacion-primer-lanzamiento.md`](aceptacion-primer-lanzamiento.md) | Checklist de staging para automatizaciones, ClamAV, respaldos, llamadas y operación | operativo | 2026-12-09, pendiente ejecutar por instalación |
| [`auditoria-panel.md`](auditoria-panel.md) | Hallazgos técnicos de navegación, permisos, estilos y pruebas del panel | operativo | 2026-12-05, primera reorganización visual implementada |
| [`aviso-privacidad.md`](aviso-privacidad.md) | Aviso para tratamiento de datos personales | legal | Clasificación 2026-11-25; revisión legal según versión |
| [`catalogo-producto.md`](catalogo-producto.md) | Catálogo por pantallas y capacidades | vigente | 2026-11-25, referencia de precios añadida |
| [`cloudflare.md`](cloudflare.md) | Configuración/operación Cloudflare y almacenamiento | operativo | Clasificación 2026-11-25; revisar cambios del proveedor |
| [`configuracion-por-negocio.md`](configuracion-por-negocio.md) | Checklist de alta del workspace, tareas del negocio y verificación central de la plataforma | vigente | 2026-12-09, alineado al modelo compartido |
| [`simulacion-alta-cliente.md`](simulacion-alta-cliente.md) | Simulación del recorrido comercial y de alta multi-tenant, con fricciones y puertas de validación | operativo | 2026-12-09, narrativa ajustada localmente; staging pendiente |
| [`contrato-servicio.md`](contrato-servicio.md) | Borrador contractual sujeto a revisión legal | legal | No actualizado en este bloque; requiere revisión antes de usar |
| [`decision-runtime.md`](decision-runtime.md) | Decisión histórica sobre runtimes y servicios | histórico | Clasificación 2026-11-25 |
| [`archive/demanda-workana.md`](archive/demanda-workana.md) | Investigación comercial histórica sobre solicitudes de Workana | histórico | Archivado 2026-11-26 por precios/alcance supersedidos |
| [`demo-comercio.md`](demo-comercio.md) | Preparación de workspace/datos de demostración | operativo | Clasificación 2026-11-25; confirmar configuración antes de usar |
| [`demo-por-cliente.md`](demo-por-cliente.md) | Límites y recomendaciones para demos por prospecto | operativo | Clasificación 2026-11-25; revisar aislamiento vigente |
| [`demo-video.md`](demo-video.md) | Guion de video de demostración | comercial | Clasificación 2026-11-25; verificar capturas antes de publicar |
| [`deploy-railway.md`](deploy-railway.md) | Procedimiento de despliegue en Railway | operativo | Clasificación 2026-11-25; confirmar contra consola antes de operar |
| [`dolores-y-posts.md`](dolores-y-posts.md) | Mensajes y publicaciones comerciales | comercial | Clasificación 2026-11-25 |
| [`dominios.md`](dominios.md) | Dominios y enrutamiento del producto | operativo | Clasificación 2026-11-25; verificar DNS actual por entorno |
| [`facturacion.md`](facturacion.md) | Cobro, facturación y registro de pagos | operativo | 2026-11-25, alineado con precios; contrato gobierna términos |
| [`guia-meta.md`](guia-meta.md) | Requisitos y pasos de Meta/WhatsApp, incluido diagnóstico de Coexistence | operativo | 2026-12-09, estado Embedded Signup y webhooks Coexistence aclarados |
| [`guia-automatizaciones.md`](guia-automatizaciones.md) | Cómo elegir entre IA, flujos locales y WhatsApp Flows de Meta | vigente | 2026-12-06, incluye reglas de campaña por palabra/frase y prioridad de ejecución |
| [`simulacion-ia-bienvenida-flow.md`](simulacion-ia-bienvenida-flow.md) | Simulación y decisión de implementación para bienvenida, personalidad y respuesta IA + Flow | operativo | 2026-12-06, simulación estática y revisión de logs de producción; prueba manual real pendiente |
| [`guia-plantillas.md`](guia-plantillas.md) | Guía operativa de plantillas | vigente | Clasificación 2026-11-25 |
| [`guia-uso.md`](guia-uso.md) | Guía publicada para usuarios del panel | vigente | Clasificación 2026-11-25 |
| [`ia-respuestas.md`](ia-respuestas.md) | Diseño técnico y operación de IA | operativo | Clasificación 2026-11-25; no implica disponibilidad de RAG |
| [`leads-google-sheets.md`](leads-google-sheets.md) | Integración opcional de leads con Sheets | operativo | Clasificación 2026-11-25; habilitar solo si aplica |
| [`marca-colores.md`](marca-colores.md) | Reglas gráficas y mensajes de marca | comercial | 2026-11-25, precio remitido a fuente oficial |
| [`simulacion-lanzamiento-margarita-2.md`](simulacion-lanzamiento-margarita-2.md) | Simulación del recorrido de landing, novedades y versión del panel | operativo | 2026-12-06, antes de implementación |
| [`simulacion-multi-tenant.md`](simulacion-multi-tenant.md) | Simulación de aislamiento y arquitectura para alojar varios negocios en un despliegue | operativo | 2026-12-06, propuesta no implementada |
| [`simulacion-multitenant-meta-cli.md`](simulacion-multitenant-meta-cli.md) | Simulación Meta de Embedded Signup, callback compartido, partición de webhooks por WABA y evolución de Ops CLI para tenants | operativo | 2026-12-09, simulación base y referencia histórica de decisión |
| [`simulacion-endpoints-meta.md`](simulacion-endpoints-meta.md) | Inventario de endpoints Meta y simulación de mejoras seguras al panel | operativo | 2026-12-06, analítica de entrega implementada en rama de trabajo |
| [`simulacion-implementacion-mejoras-meta.md`](simulacion-implementacion-mejoras-meta.md) | Simulación de analítica, Flows, Embedded Signup y alta de números con huecos y solución única | operativo | 2026-12-06, analítica implementada; funciones sensibles pendientes |
| [`marca.md`](marca.md) | Sistema de marca | vigente | Clasificación 2026-11-25 |
| [`modelo-comercial.md`](modelo-comercial.md) | Modelo de instalación, venta y alta | comercial | 2026-11-25, precios y onboarding actualizados |
| [`multinumero.md`](multinumero.md) | Alcance de varios números en una instalación | operativo | Clasificación 2026-11-25 |
| [`multi-waba-implementation.md`](multi-waba-implementation.md) | Contexto, aislamiento y verificación del soporte multi-WABA | operativo | Clasificación 2026-11-25; revisar tras pruebas reales |
| [`operacion/runbook.md`](operacion/runbook.md) | Procedimientos de operación y respuesta | operativo | Clasificación 2026-11-25; seguir versión aprobada |
| [`operacion-multitenant.md`](operacion-multitenant.md) | Provisionamiento de tenants, WABA, webhook central, Stripe Billing, Ops CLI y aceptación | operativo | 2026-12-09, configuración de Stripe añadida; staging pendiente |
| [`plantilla-railway.md`](plantilla-railway.md) | Plantilla de despliegue de cliente | operativo | Clasificación 2026-11-25; validar variables actuales |
| [`precios.md`](precios.md) | Fuente de verdad de precios, cuotas, prueba y exclusiones | comercial | 2026-12-09, trial de Stripe y cuotas documentados |
| [`propuesta-comercial.md`](propuesta-comercial.md) | Plantilla para presentar alcance e inversión | comercial | 2026-11-25, alineada con precios; personalizar términos por contrato |
| [`pruebas-meta.md`](pruebas-meta.md) | Pruebas manuales con Meta/WhatsApp | operativo | Clasificación 2026-11-25; usar credenciales de prueba |
| [`pruebas/README.md`](pruebas/README.md) | Convenciones para evidencia/fixtures de pruebas | operativo | Clasificación 2026-11-25 |
| [`pwa-push.md`](pwa-push.md) | Configuración y límites de push/PWA | operativo | Clasificación 2026-11-25 |
| [`ramas-y-despliegue.md`](ramas-y-despliegue.md) | Flujo de ramas y publicación | operativo | Clasificación 2026-11-25 |
| [`reportes-cobranza.md`](reportes-cobranza.md) | Reportes de un vertical/función heredada | histórico | Clasificación 2026-11-25; validar flag y cliente antes de uso |
| [`roadmap-v2.md`](roadmap-v2.md) | Bitácora/plan histórico de evolución V2 | histórico | Clasificación 2026-11-25; no es roadmap vigente |
| [`seguridad/revision-externa.md`](seguridad/revision-externa.md) | Evidencia/revisión de seguridad | legal | Clasificación 2026-11-25; proteger evidencia y datos |
| [`seguridad-archivos.md`](seguridad-archivos.md) | Configuración de ClamAV, estados de adjuntos y política de archivos bloqueados | operativo | 2026-12-08, creado junto con el gate antivirus |
| [`simulacion-desvincular-waba.md`](simulacion-desvincular-waba.md) | Escenarios y solución segura para quitar una WABA sin perder historial | operativo | 2026-12-08, simulación estática |
| [`simulacion-integral-uso-panel.md`](simulacion-integral-uso-panel.md) | Simulación de punta a punta y propuesta única para ordenar el panel | operativo | 2026-12-05, simulación estática |
| [`simulacion-inspeccion-paneles-admin.md`](simulacion-inspeccion-paneles-admin.md) | Inspección simulada de todas las pantallas de administración y decisiones de reorganización | operativo | 2026-12-05, reorganización implementada; revisión visual pendiente |
| [`simulacion-paneles-pendientes.md`](simulacion-paneles-pendientes.md) | Simulación ampliada por ruta y seguimiento de la primera pasada visual | operativo | 2026-12-05, código compilado; navegador pendiente |
| [`simulacion-panel-automatizacion-ia.md`](simulacion-panel-automatizacion-ia.md) | Simulación del panel de Automatización/IA, alcance de RAG y propuesta única de navegación | operativo | 2026-12-06, propuesta implementada localmente; validación visual pendiente |
| [`simulacion-flows-ia-rag.md`](simulacion-flows-ia-rag.md) | Simulación de los dos tipos de Flow con IA y propuesta de recuperación RAG con alcance por número | operativo | 2026-12-06, fundación implementada localmente; validación de staging pendiente |
| [`venta/kit-comercial.md`](venta/kit-comercial.md) | Guion y proceso de calificación comercial | comercial | 2026-11-25, frase de precio actualizada |
| [`venta/propuesta-workana.md`](venta/propuesta-workana.md) | Texto comercial para Workana | comercial | 2026-11-25, precio y alcance actualizados |
| [`archive/README.md`](archive/README.md) | Criterios y lista de material archivado | histórico | 2026-11-25, creado |
| [`archive/MArgarita.md`](archive/MArgarita.md) | Diseño inicial de producto Margarita V1 | histórico | Archivado 2026-11-25 |
| [`archive/Reglas_margarita.md`](archive/Reglas_margarita.md) | Reglas del MVP inicial | histórico | Archivado 2026-11-25 |
| [`archive/base-datos.md`](archive/base-datos.md) | Diseño conceptual de datos del MVP | histórico | Archivado 2026-11-25 |
| [`archive/nuevo_roadmap.md`](archive/nuevo_roadmap.md) | Roadmap de botones/interacciones ya supersedido | histórico | Archivado 2026-11-25 |
| [`archive/plan-interactivos.md`](archive/plan-interactivos.md) | Plan de sprints cerrado | histórico | Archivado 2026-11-25 |
| [`archive/bitacora-batches.md`](archive/bitacora-batches.md) | Bitácora de batches ya integrados | histórico | Archivado 2026-11-25 |
| [`code-cleanup-report.md`](code-cleanup-report.md) | Inventario de candidatos a limpieza y decisiones | operativo | 2026-11-25, creado |

## Criterios de estado

- **vigente:** referencia mantenida para el uso actual.
- **histórico:** conserva contexto; no gobierna el estado o precio actual.
- **archivar:** decisión pendiente de mover a `archive/` tras revisar enlaces y uso.
- **eliminar:** solo si no hay referencias, no es legal/operativo y el reemplazo está documentado. No hay documentos eliminados en esta pasada.
- **legal:** aviso, contrato o material de privacidad; no modificar sin responsable legal.
- **comercial:** mensajes, precios o propuestas; confirmar la fuente de precios antes de enviar.
- **operativo:** procedimiento para alta, despliegue, pruebas, soporte o continuidad.

La carpeta [`archive/`](archive/README.md) conserva documentos desplazados. En esta pasada se movieron documentos históricos, no se borró su contenido. `docs/bitacora-batches.md` no existía; la bitácora localizada en la raíz fue archivada.
