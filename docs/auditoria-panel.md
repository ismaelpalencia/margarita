# Auditoría del panel

**Estado:** simulación estática completada; segunda pasada visual implementada en conversación, bandeja, Leads y WhatsApp; validación visual interactiva pendiente
**Última revisión:** 2026-12-05

La simulación integral de tareas, hallazgos y propuesta está en
[simulacion-integral-uso-panel.md](./simulacion-integral-uso-panel.md). Esta
auditoría conserva los hallazgos técnicos previos; la simulación no implica
validación visual en navegador ni prueba real con varias cuentas Meta.

La inspección de administración por panel y sus decisiones de reorganización está en
[simulacion-inspeccion-paneles-admin.md](./simulacion-inspeccion-paneles-admin.md). La primera reorganización de WhatsApp y Sistema ya está implementada; falta inspección visual interactiva en móvil/escritorio, temas y tamaños de letra.

La simulación ampliada de rutas y recorridos del agente está en
[simulacion-paneles-pendientes.md](./simulacion-paneles-pendientes.md). En la segunda pasada se amplió la conversación, se ajustó la lectura de la bandeja, se plegaron los formularios secundarios de Leads y se reforzó el contexto de cuenta/número en WhatsApp. No se cambió lógica de negocio.

Esta auditoría revisa los recorridos de agentes y administradores, la navegación, los estados de carga/error/vacío, la legibilidad y el comportamiento responsive. Se anotan solo problemas confirmados en código o pruebas; no se considera validación visual una compilación.

## Alcance revisado en esta pasada

- Rutas Angular del agente y del administrador, incluidas rutas dinámicas de creación y edición.
- Shell del panel: navegación de escritorio/móvil, cambio de número, controles de sesión, push y llamadas.
- Conversaciones y bandejas: selección masiva, filtros y ventana de 24 horas.
- Componentes compartidos y mecanismos de confirmación.
- Pruebas de componentes, pruebas unitarias del servidor y tipado.

## Hallazgos

| Prioridad | Estado | Hallazgo | Evidencia / siguiente paso |
|---|---|---|---|
| Alta | Corregido | La lista, edición contextual y CSV de leads usaban solo el workspace; cambiar de número podía mostrar/exportar leads de otra línea. Los leads manuales sin conversación tampoco tenían número asociado. | Se añadió `Lead.whatsappNumberId`, filtro de lista/CSV/acciones por número activo y vista separada para registros ambiguos. La migración asocia leads por conversación y contactos con una sola línea. |
| Media | Corregido | El dashboard del agente y el contador «Sin asignar» agregaban conversaciones de todas las líneas, aunque la bandeja estaba filtrada por el número activo. | Métricas y contador ahora reciben el número activo; los badges en vivo incluyen conteos por número y los agentes reciben solo los conteos de sus líneas permitidas. |
| Media | Corregido | Una segunda regla `body` en `frontend/src/styles.css` reemplazaba la sans del panel por Times New Roman en todo el contenido. | Se retiró la declaración tipográfica duplicada; los encabezados conservan su serif. Falta confirmar visualmente en navegador. |
| Media | Pendiente | Se conservan confirmaciones nativas del navegador en acciones de leads, usuarios, sesiones, etiquetas, flujos, plantillas, reglas y respaldos. Su presentación y accesibilidad varían entre plataformas. | Unificar por bloques con `ConfirmDialogService`, probando especialmente las acciones irreversibles. |
| Media | Pendiente | El diálogo compartido restaura el foco al cerrarse, pero no mueve el foco inicial al abrir ni implementa un ciclo de foco dentro del diálogo. | Completar el manejo de foco y probar teclado/Escape antes de migrar confirmaciones destructivas. |
| Alta | Corregido | Al entrar a WhatsApp → Flows, los handlers de Express intentaban resolver la WABA con `this.activeAccountId(req)`. Express invoca esos métodos estáticos sin contexto de clase, por lo que devolvían `Cannot read properties of undefined (reading 'activeAccountId')` y las consultas de Flows/catálogos respondían 502. | La resolución de WABA ahora es una función de módulo independiente y tiene pruebas para selección explícita, fallback al número activo y ausencia de número. |
| Alta | Pendiente de cobertura | No hay pruebas E2E de Angular que recorran tareas del panel a 390, 768 y 1440 px, ambos temas y tamaños de letra. | La suite Angular actual cubre seis archivos y 18 pruebas; `screens.integration.test.ts` prueba respuestas HTTP/rutas legacy, no interacciones del SPA. No se encontró Playwright o Cypress configurado. |
| Alta | Corregido en esta pasada | Un agente podía reclamar una conversación de un número no permitido; dos agentes podían reclamar simultáneamente el mismo hilo. Cierre/archivo y moderación de mensajes no revalidaban el permiso vigente después de reasignar o cambiar los números permitidos. | La reclamación ahora filtra por número y usa compare-and-set; cierre, archivo y moderación consultan asignación y permisos actuales. Se añadieron pruebas de integración para acceso ajeno, carrera de reclamación y permiso revocado. |
| Alta | Corregido en esta pasada | Historial/detalle de llamadas y descarga de medios comprobaban workspace/asignación, pero no el permiso vigente del agente sobre el número. | Las consultas ahora exigen conversación asignada y número permitido mediante la regla compartida del servidor. |
| Media | Corregido en esta pasada | El interruptor de IA por conversación comprobaba asignación, pero no el permiso vigente sobre la línea. | Las acciones IA y masivas usan la misma consulta de autorización por agente, workspace, asignación y número permitido. |

## Validaciones de esta pasada

- `npm test`: 403 pruebas aprobadas, 0 fallidas.
- `npx tsc --noEmit`: aprobado.
- `npm --prefix frontend test -- --watch=false`: 18 pruebas aprobadas, 0 fallidas.
- `npm --prefix frontend run build`: compilación de producción aprobada.
- `npx prisma validate` y `npx prisma generate`: aprobados después de añadir la asociación de leads con número.
- `npm run typecheck:all`: aprobado.
- Prueba de integración añadida para lista y CSV por número, pero pendiente de ejecución porque necesita base de datos disponible.
- Pruebas de integración añadidas para reclamación por número, concurrencia y revocación de permiso; pendientes de ejecución porque requieren PostgreSQL desechable. La autorización de llamadas y archivos está corregida, pero aún necesita cobertura de integración específica.
- `git diff --check`: aprobado.
- `npm run test:integration`: no ejecutado; requiere una base de datos desechable y escribe/elimina datos de prueba.
- Prueba visual en navegador: no realizada en esta pasada; no hay navegador/E2E configurado en el repositorio.

## Próximos recorridos

1. Inicio de sesión, 2FA y recuperación de sesión.
2. Bandejas de agente/admin: filtros, cambio de número, selección masiva y respuestas rápidas/plantillas según la ventana.
3. Conversación: texto, medios, notas, etiquetas, llamadas y estados vacíos/error.
4. Contactos, leads, equipo, permisos y sesiones.
5. Configuración: notificaciones, perfil, apariencia, IA, Meta, plantillas, horarios, campañas, respaldos y métricas.
6. Verificación manual visual con datos de prueba en móvil y escritorio, tema claro/oscuro y escalas de letra.
