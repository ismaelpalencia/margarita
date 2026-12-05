# Simulación de paneles pendientes

**Estado:** simulación estática por rutas completada; inspección visual real pendiente  
**Fecha:** 2026-12-05  
**Base revisada:** `main`, posterior al cambio para refrescar el resumen al cambiar de número  
**Alcance:** panel Angular de administración y agente. No se enviaron mensajes, no se probaron credenciales ni se modificaron datos.

Este documento completa [`simulacion-inspeccion-paneles-admin.md`](simulacion-inspeccion-paneles-admin.md): amplía los flujos de cada pantalla administrativa y agrega los recorridos del agente, las rutas de alta/edición, Mi cuenta y los estados compartidos. “Simulación” significa recorrer la tarea y sus estados posibles leyendo rutas y componentes; no equivale a una prueba visual en un navegador.

## Criterio de revisión

Para cada recorrido se comprobó qué pantalla abre, qué tarea intenta completar la persona, a dónde continúa y qué pasa ante vacío, error o cancelación. La navegación por número/WABA se trata como contexto de datos: cambiarlo debe actualizar el resumen y toda vista dependiente antes de operar. No se propone cambiar reglas de negocio, permisos ni endpoints.

## Recorridos por panel

| Panel y rutas | Simulación de uso y estados que deben quedar claros | Hueco visual o de orientación por validar |
| --- | --- | --- |
| Inicio de sesión — `/panel/login` | Ingresar credenciales; ver carga; si la cuenta exige segundo factor, completar el paso y llegar al panel; si falla, corregir sin perder el contexto. | Verificar jerarquía de error, foco al cambiar a 2FA, teclado móvil y retorno del foco. |
| Resumen admin/agente — `/panel/admin/dashboard`, `/panel/agent/dashboard` | Entrar con un número activo, entender actividad y abrir una tarea. Cambiar de número y comprobar que cifras, accesos y rótulo de contexto cambian juntos. | Confirmar que todas las tarjetas indican alcance y periodo; estado vacío y carga lenta no deben parecer datos cero definitivos. |
| Bandeja admin/agente — `/panel/admin/conversations`, `/panel/agent/conversations` | Buscar, filtrar por estado/asignación/etiqueta/ventana de 24 h, abrir chat y regresar conservando el filtro. Admin selecciona varias filas y usa acciones masivas; agente trabaja su cola permitida. | Probar filtros combinados, sin resultados, selección al cambiar número y el marcador compacto de ventana cerrada. En móvil revisar que filtros/acciones no oculten la lista. |
| Conversación — `/panel/admin/conversations/:id`, `/panel/agent/conversations/:id` | Abrir desde bandeja; leer historial; responder texto, nota rápida, Flow o plantilla cuando aplique; adjuntar/grabar audio; usar vista previa/galería; etiquetas; llamada y cierre; volver al mismo contexto. | Es la pantalla de mayor densidad. Revisar tamaño efectivo del composer y controles de audio, reproducción de notas de voz, agrupación de mensajes, estado de llamada entrante/activa/fallida, carga del historial y regreso a la bandeja. Confirmar que un error no borre el borrador. |
| Contactos — `/panel/admin/contacts`, `/panel/admin/contacts/new`, `/panel/admin/contacts/:id` | Buscar contacto, crear uno, abrir detalle e iniciar conversación. Ante duplicado o validación, corregir datos y conservar lo capturado. | Aclarar cuándo el contacto es compartido por números y desde qué número se abrirá la conversación. Revisar vacío, duplicados y retorno después de guardar. |
| Leads — `/panel/admin/leads` | Seleccionar contexto de número, filtrar, configurar columnas, exportar y revisar detalle/acciones; comparar al cambiar número. | Confirmar visiblemente el número aplicado a lista y exportación. Revisar exportación vacía/en progreso/error, configuración plegada y que el cambio de número no deje resultados anteriores. |
| Etiquetas — `/panel/admin/tags` | Crear, renombrar y eliminar una etiqueta; cancelar eliminación; volver a la bandeja para aplicarla. | Revisar confirmación contextual, nombres largos, color más texto/estado y lista vacía. |
| Respuestas rápidas — `/panel/admin/quick-replies` | Crear respuesta de texto o vinculada a Flow; editar y comprobar desplazamiento al editor; probar, guardar y borrar una respuesta antigua. | Revisar que texto y Flow se distingan sin cargar el formulario; vacío y borrado deben dar una salida clara. La disponibilidad del Flow debe explicar si falta o pertenece a otra cuenta. |
| Plantillas — `/panel/admin/templates` | Sincronizar desde Meta, inspeccionar idioma/categoría/estado/variables, crear si está permitido y usar desde una conversación con ventana cerrada. | Distinguir pendiente, aprobada, rechazada y error de sincronización con texto además de color. Revisar variables sin ejemplo, lista vacía y carga lenta. |
| Campañas — `/panel/admin/campaigns`, `/panel/admin/campaigns/create`, `/panel/admin/campaigns/:id` | Elegir audiencia y plantilla, revisar destinatarios/variables, crear o editar, consultar progreso y volver a la lista. Cancelar antes de un envío. | Mantener el número/WABA elegido visible durante todo el workflow. Simular audiencia vacía, plantilla no válida, error Meta, salida del formulario y evitar doble envío. |
| Reportes — `/panel/admin/reports` | Elegir periodo y consultar resultados, luego volver a la operación desde una métrica. | Mostrar periodo y alcance de número; separar “sin actividad” de “no se pudieron cargar datos”. Revisar tablas/gráficas en móvil y sin datos. |
| Métricas de servicio/IA — `/panel/admin/service-metrics`, `/panel/admin/service-metrics/ai-usage` | Consultar salud/consumo, identificar proveedor y ventana de uso, volver al panel de IA o sistema. | Confirmar que cifras no se confundan entre números/proveedor; aclarar actualización y estados no disponibles. |
| IA — `/panel/admin/ai`, `/knowledge`, `/settings`, `/test`, `/automations` | Ir entre Resumen, Conocimiento, Comportamiento, Pruebas y Automatizaciones. Cada sección tiene una tarea; solo Comportamiento guarda su configuración y Conocimiento mantiene CRUD. | Revisar tabs en ancho móvil, ruta activa, formularios largos y resultado del guardado. Asegurar que el resumen no duplique formularios y que el error de prueba sea distinguible de una respuesta vacía. |
| Conocimiento IA — `/panel/admin/ai/knowledge/:id`, `/panel/admin/ai/import`, `/panel/admin/ai/import/:id`, `/panel/admin/ai/import/:id/edit` | Crear/editar una entrada o revisar/importar un paquete; volver a Conocimiento y comprobar estado. Cancelar una importación inválida. | Revisar pasos, progreso, validación y errores recuperables. Confirmar que el enlace antiguo siga llegando a la sección correcta. |
| Flujos IA — `/panel/admin/ai/package`, `/panel/admin/ai/flows/:id`, `/panel/admin/ai/guided-flows`, `/new`, `/:id` | Abrir biblioteca, crear/editar/duplicar, usar ayuda visual/JSON opcional, validar y publicar; volver al listado y localizar el Flow. | Probar estados de borrador/publicación, errores Meta junto al campo que los causa, navegación atrás con cambios sin guardar y ancho móvil del diseñador. JSON es apoyo, no paso obligatorio. |
| WhatsApp/WABA — `/panel/admin/whatsapp` | Seleccionar una cuenta por nombre, revisar resumen, cambiar entre WABA incluyendo la principal, administrar números y abrir Flows. Confirmar cada selección antes de operar. | Evitar mostrar IDs técnicos como etiqueta primaria; mantener el contexto elegido en tabs/Flows. Revisar lista vacía, WABA sin números, error de Meta y selección repetida sin quedar en una cuenta anterior. |
| Usuarios/equipo — `/panel/admin/users`, `/new`, `/:id` | Consultar equipo, crear/editar, asignar rol/números, cambiar estado y confirmar acciones sensibles. | Hacer explícitos rol y números asignados antes de guardar. Revisar permisos del admin final, errores de validación y desactivación con sesión activa. |
| Reglas automáticas y respuestas — `/panel/admin/replies` | Consultar reglas, crear/editar, activar/desactivar y verificar el orden en que aplica una regla. | Si reglas se solapan, mostrar prioridad/conflicto entendible; validar vacío, desactivación y errores sin perder la edición. |
| Horarios y ausencia — `/panel/admin/hours` | Definir horarios, respuesta fuera de horario y ausencia manual; guardar y comprobar el estado vigente. | Diferenciar visualmente “fuera de horario” de “ausencia manual”, explicar cuál está activo y revisar zona horaria, guardado parcial y regreso a disponibilidad. |
| Sesiones — `/panel/admin/sessions`, `/panel/agent/sessions` | Ver sesiones y cerrar una o varias; reconocer sesión actual y reautenticarse si la sesión vence. | Confirmar diferencia entre cerrar esta sesión y las demás; probar lista vacía y actualización tras revocar. |
| Mi cuenta — `/panel/admin/account/:section`, `/panel/agent/account/:section` | Cambiar nombre visible, perfil, notificaciones/sonido, apariencia/tamaño de texto y seguridad; guardar y verificar preferencia. | Comprobar mismo diseño en ambos roles, feedback de guardado, valores conservados al cambiar sección y lectura en tamaño Grande/Muy grande. |
| Respaldos — `/panel/admin/backup` | Crear/verificar/exportar respaldo y localizar la zona de acciones destructivas. Cancelar purga. | Mantener resultado y fecha junto a cada respaldo; explicar cuando falte almacenamiento. Confirmar diálogo, foco y recuperación de error antes de purgar. |
| Sistema — `/panel/admin/system` | Revisar Resumen, Configuración, Seguridad y Actividad; editar una opción y regresar a la misma tab tras éxito/error. | Validar restauración de tab, foco y errores; distinguir salud degradada de falla total. La inspección visual en los tamaños soportados sigue pendiente. |
| Logs y webhooks — `/panel/admin/logs`, `/panel/admin/logs/webhooks` | Filtrar un evento, inspeccionar detalle y volver sin perder filtros. | Datos técnicos largos deben poder leerse/copiarse sin ensanchar la página; estados HTTP y fecha visibles; no mostrar secretos ni tokens. |
| Guía — `/panel/admin/guide` | Encontrar el paso de configuración necesario y navegar a la pantalla correspondiente. | Revisar enlaces internos desactualizados, orden de inicio y lectura en móvil; diferenciar instrucciones de funciones disponibles. |
| Navegación compartida | Abrir navegación lateral o “Más” en móvil; recorrer accesos; cambiar número/WABA, cuenta, tema y salir. Volver con atrás del navegador. | Probar que todos los paneles sean alcanzables, indicador activo correcto, hoja “Más” con scroll, safe-area, teclado y contenido detrás no desplazable. El cambio de número debe refrescar panel y listas dependientes. |
| Estados compartidos | Abrir/cerrar confirmaciones con Escape y backdrop; pausar toast al hover; esperar skeleton; abrir empty state; llegar a error de red; invocar llamada placeholder/real según estado. | Validar foco inicial/retorno y lectura de lector de pantalla, contraste oscuro/claro, nombres accesibles de botones solo-icono y que una falla del servicio de llamadas no bloquee el chat. |
| Ruta desconocida — `**` | Abrir un enlace vencido y regresar al inicio o a una ruta válida. | El mensaje debe explicar cómo volver; no dejar navegación sin salida. |

## Huecos que faltan cerrar

La simulación no encontró motivo para dividir todas las pantallas en más pestañas. Conviene conservar pantallas enfocadas (contactos, etiquetas, sesiones) y las rutas separadas para alta/edición. La mejora visual debería priorizar consistencia, contexto y densidad, no otra reorganización general.

1. **Validación visual real:** comprobar 390, 768 y 1440 px, tema claro/oscuro y tamaños normal, Grande y Muy grande. Revisar desbordamiento horizontal y altura del viewport en móvil.
2. **Conversación y medios:** revisar composer, reproducción de audio entrante, grabación/salida, vista previa, galería y panel de llamada con contenido real sanitizado.
3. **Contexto multi-WABA/número:** verificar etiqueta de cuenta y número en dashboard, bandeja, campañas, leads, reportes, WhatsApp y conversaciones. Probar cambio repetido entre principal y secundaria.
4. **Estados y accesibilidad:** foco de diálogos, Escape, retorno del foco, filtros por teclado, `aria-live`, botones con iconos, reduced motion y mensajes de error visibles.
5. **Operación lenta/fallida:** validar skeleton, reintentos, guardado, exportación, sincronización de Meta y Call Service caído sin que parezcan acciones congeladas.

## Orden recomendado para la siguiente ronda visual

| Prioridad | Paneles | Ajuste a validar primero |
| --- | --- | --- |
| 1 | Conversación y bandeja | Espacio del composer/medios, jerarquía del historial, filtros y estados de ventana de 24 h. |
| 2 | WhatsApp/WABA y Flows | Nombre legible de cuenta, contexto persistente, tabs y diseñador móvil. |
| 3 | Leads y campañas | Alcance de número visible y flujo de exportación/envío sin sorpresas. |
| 4 | Dashboard, reportes y métricas | Jerarquía de datos, periodo, número y estados de carga/vacío. |
| 5 | Cuenta, usuarios, horarios y sesiones | Formularios largos, guardado y claridad de estados personales/operativos. |
| 6 | Sistema, respaldos, logs y guía | Densidad de información, legibilidad técnica y acciones de riesgo. |

## Primera pasada aplicada

- Conversación: más altura disponible, compositor más cómodo, metadatos legibles y tarjeta de audio con controles mejor agrupados.
- Bandeja: filtros y estados mejor jerarquizados, lectura del punto de no leído y selección múltiple más visible.
- Leads: tabla como foco de la ruta; configuración y alta en secciones plegables. Las eliminaciones usan el diálogo compartido y nombran el alcance activo.
- WhatsApp: navegación por secciones y selectores de WABA/teléfono con contexto más claro y mejor reflujo móvil.

Se conservan rutas, endpoints, permisos y reglas. `npx tsc --noEmit` y `npm --prefix frontend run build` pasan. Falta recorrer la UI en un navegador real con datos sanitizados para confirmar composición, temas, escalas y overflow.

## Limitación de esta simulación

La automatización del navegador no estuvo disponible en esta sesión. No se tomaron capturas y no se afirma que la UI haya sido inspeccionada visualmente en un teléfono o navegador. La lista anterior es una simulación basada en las rutas y los flujos de producto existentes; la siguiente fase de cambios visuales debe comenzar con una inspección real y evidencia por tamaño/tema.
