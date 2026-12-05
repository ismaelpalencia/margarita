# Simulación de uso e inspección de paneles de administración

**Estado:** simulación estática completada; primera reorganización visual implementada; revisión visual en navegador pendiente  
**Fecha:** 2026-12-05  
**Base:** `feat/multi-waba` en `47bb0e7`  
**Alcance:** rutas Angular del administrador. Se revisaron estructura de rutas, encabezados, formularios, listas, acordeones, acciones y estilos. No se ejecutaron acciones en Meta ni se cambiaron datos.

## Método

Se simularon las tareas desde la navegación hasta su siguiente paso: revisar operación, atender un chat, buscar/crear un contacto, iniciar un envío, administrar WhatsApp/WABA/Flows, configurar IA y equipo, y revisar salud/seguridad. La decisión de rediseño se basa en la cantidad y mezcla de tareas visibles en cada ruta; una compilación por sí sola no sustituye la revisión visual en navegador.

## Inventario de decisión

| Panel o grupo | Recorrido simulado y densidad | Decisión | Motivo |
| --- | --- | --- | --- |
| Resumen | Abrir el panel, entender carga y pasar a una tarea. Cuatro métricas y dos tarjetas de apoyo. | Mantener una sola vista; conservar la mejora visual existente. | La tarea principal se identifica rápido y no hay formularios mezclados. |
| Conversaciones | Buscar, aplicar estado/asignación/etiqueta/ventana, seleccionar y actuar. Muchos controles, pero todos resuelven atención inmediata. | No dividir en pestañas; conservar filtros y acciones masivas en el contexto de la bandeja. | Una navegación extra interrumpiría encontrar y atender conversaciones. |
| Contactos | Buscar/listar, crear en ruta propia y abrir detalle separado. | Mantener estructura actual. | Lista, alta y detalle ya corresponden a tareas distintas. |
| Leads | Revisar tabla, filtrar estado, crear, configurar columnas, exportar y borrar. Varias opciones secundarias ya están en `<details>`. | Mantener una ruta y los controles avanzados plegados; reforzar el orden visual si hace falta. | La tabla es la tarea central y los controles secundarios ya son progresivos. |
| Etiquetas | Crear/editar y consultar la lista en una pantalla de CRUD corta. | Mantener. | Solo hay un flujo de trabajo. |
| Respuestas rápidas | Crear/editar, configurar texto o Flow y consultar elementos guardados. | Mantener en una pantalla; el editor ya se desplaza a su ubicación al editar. | El editor y el catálogo forman una tarea corta y relacionada. |
| Plantillas | Consultar plantillas sincronizadas y desplegar el formulario de alta. | Mantener lista con alta plegable. | La lista sigue siendo el punto de referencia; el formulario no necesita duplicarse. |
| Campañas | Consultar campañas y entrar a un flujo separado para crear/editar. | Mantener. | La ruta de creación ya separa el proceso más largo. |
| Reportes y métricas | Revisar métricas por periodo y secciones analíticas. | Mantener como paneles de lectura. | Son vistas de análisis; no combinan edición de canal con acciones de riesgo. |
| IA / Automatización | Resumen, conocimiento, ajustes, pruebas y automatizaciones en rutas/tabs. | Mantener como patrón de referencia. | Ya separa formularios y propósito por sección. |
| WhatsApp | Elegir WABA, ver estado/analítica, administrar números, diseñar/buscar/publicar Flows y cambiar credenciales/webhook. La ruta agrupa varias áreas; el submenú actual ocupa una columna en escritorio y el diseñador comparte scroll con la biblioteca. | Reorganizar dentro de la misma ruta: navegación horizontal como IA; accesos del resumen como tarjetas de acción; subpestañas «Diseñador» y «Biblioteca» en Flows. | Reduce el scroll y distingue administrar números, construir y mantener Flows, sin mover formularios ni cambiar endpoints. |
| Equipo | Lista y editor están en rutas distintas; el editor incluye permisos de número y varias acciones de seguridad. | Mantener separación lista/editor; dar prioridad visual al formulario y agrupar las acciones de seguridad en su bloque actual. | La edición y la seguridad afectan a una persona concreta; no deben mezclarse con la lista general. |
| Horarios | Un formulario largo, distribuido por tarjetas: horario, fuera de horario y ausencia manual. | Mantener una sola forma de guardar; reforzar encabezados de sección y jerarquía. | Son políticas relacionadas y el formulario comparte una acción de guardado. |
| Reglas de respuestas | Lista de reglas y formulario de alta/edición en una pantalla. | Mantener. | Es una función acotada y no justifica subnavegación. |
| Respaldos | Crear/verificar/exportar y una zona peligrosa separada para purga. | Mantener; preservar separación de la zona peligrosa. | La estructura ya distingue continuidad operativa de borrado irreversible. |
| Logs | Webhooks y logs del sistema se distinguen por ruta/filtros. | Mantener. | Los filtros responden a diagnóstico; no hay formularios operativos mezclados. |
| Sistema | Estado, ajustes de instalación, salud/cifrado, webhook, almacenamiento, seguridad, logs y errores en una página extensa. | Reorganizar en pestañas «Resumen», «Configuración», «Seguridad» y «Actividad». | Es la segunda pantalla con mezcla más marcada de tareas; los usuarios llegan por motivos diferentes y deben poder ir directo al bloque pertinente. |
| Guía | Contenido de consulta, pasos, límites y enlaces. | Mantener como guía lineal por secciones. | Es documentación, no una consola de operación. |
| Sesiones | Consultar y cerrar sesiones activas. | Mantener. | Una sola tarea, con baja densidad. |
| Mi cuenta | Secciones de perfil, apariencia, contraseña y seguridad con navegación propia. | Mantener. | Ya cuenta con navegación para separar preferencias personales. |

## Simulación de WhatsApp

1. La persona entra a **WhatsApp** y verifica que administra la WABA correcta. El selector local de cuenta debe seguir distinguiéndose del número operativo global del shell.
2. En **Resumen**, comprueba nombre/ID, números, salud y analítica. Las tarjetas «Administrar números» y «Abrir Flows» activan navegación interna, pero hoy el CSS solo posiciona esos botones; no les aplica tratamiento de CTA. El CSS general sí se carga: falta una regla visual específica.
3. En **Números**, elige teléfono y revisa estado, calidad, funciones y consumo. Las acciones principales están en cada tarjeta; perfil, bloqueo y edición permanecen en acordeones. Se conserva este orden para no ocultar controles frecuentes.
4. En **Flows**, necesita entender dos tareas: diseñar/editar y consultar/publicar versiones existentes. Hoy diseñador, instrucciones, errores y biblioteca se recorren en el mismo panel. Se separan en subtabs internos. Editar o clonar desde biblioteca cambia al diseñador y enfoca el editor; al guardar se conserva el diseñador abierto.
5. En **Cuenta y webhook**, administra los datos de la cuenta seleccionada. No se mezcla esa credencial con configuración de teléfono ni con la línea global.

## Simulación de Sistema

1. El administrador abre **Sistema** para contestar una pregunta concreta: ¿todo está bien?, ¿qué ajuste debe cambiar?, ¿hay un problema de seguridad? o ¿qué pasó recientemente?
2. Hoy debe recorrer estado, formularios, salud, webhooks y registros en un único documento vertical. Los tres formularios redirigen a la misma página; una selección de pestaña debe restaurarse después de guardar o mostrar error mediante los parámetros de resultado existentes.
3. Se agrupa la misma información en cuatro pestañas. Los endpoints, campos, métodos y mensajes permanecen iguales. «Resumen» concentra estado y accesos; «Configuración» contiene giro, listas y handoff; «Seguridad» contiene cifrado, almacenamiento, copias y protecciones; «Actividad» contiene logs y errores.

## Decisión de implementación

Se usará navegación interna por pestañas, como en IA, solo en WhatsApp y Sistema. No se cambian rutas ni contratos. Los formularios existentes no se duplican ni se reemplazan. En las pantallas restantes se conserva el diseño de tarea única, la lista/edición separada y los acordeones ya presentes. Se mantendrán el tema oscuro, el tamaño de letra, teclado, foco visible y navegación móvil horizontal; el cambio de pestaña respetará `prefers-reduced-motion`.

## Implementación y validación pendiente

Se reorganizaron WhatsApp y Sistema siguiendo esta decisión. Las pestañas no cambian rutas ni endpoints; los formularios existentes se conservan montados cuando cambiar de sección puede descartar el estado local. La compilación Angular y la verificación de tipos ya pasaron. Falta inspección en navegador con datos reales/sanitizados.

- Probar el orden de las pestañas, navegación por teclado y restauración de la pestaña de Sistema tras respuestas de éxito/error.
- Revisar WhatsApp y Sistema en 390, 768 y 1440 px; modo claro/oscuro y tamaños Grande/Muy grande.
- Confirmar que no hay desbordamiento horizontal y que Flows conserva edición, clonado, publicación, retiro, actualización y borrado de borradores.
- Ejecutar pruebas y compilaciones después de implementar.
