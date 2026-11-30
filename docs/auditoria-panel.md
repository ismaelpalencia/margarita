# Auditoría del panel

**Estado:** primera pasada en curso
**Última revisión:** 2026-11-30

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
| Alta | Pendiente de cobertura | No hay pruebas E2E de Angular que recorran tareas del panel a 390, 768 y 1440 px, ambos temas y tamaños de letra. | La suite Angular actual cubre seis archivos y 18 pruebas; `screens.integration.test.ts` prueba respuestas HTTP/rutas legacy, no interacciones del SPA. No se encontró Playwright o Cypress configurado. |

## Validaciones de esta pasada

- `npm test`: 403 pruebas aprobadas, 0 fallidas.
- `npx tsc --noEmit`: aprobado.
- `npm --prefix frontend test -- --watch=false`: 18 pruebas aprobadas, 0 fallidas.
- `npm --prefix frontend run build`: compilación de producción aprobada.
- `npx prisma validate` y `npx prisma generate`: aprobados después de añadir la asociación de leads con número.
- `npm run typecheck:all`: aprobado.
- Prueba de integración añadida para lista y CSV por número, pero pendiente de ejecución porque necesita base de datos disponible.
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
