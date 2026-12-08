# Simulación: quitar una WABA equivocada

## Recorrido actual

En Administración → WhatsApp se puede desactivar una WABA. No hay un botón para quitarla. Si solo se capturó mal el token o el nombre, se pueden corregir en sus credenciales sin crear otra cuenta. El `businessAccountId` tiene unicidad global, así que no se puede volver a agregar la misma WABA como si fuera una nueva.

## Huecos detectados

| Situación | Riesgo si se borra físicamente | Resultado que necesita la persona administradora |
| --- | --- | --- |
| WABA agregada por error, sin números | La fila de cuenta queda sin mecanismo de retiro desde el panel | Quitarla de la operación y poder volver a agregarla con credenciales correctas |
| WABA con números y chats | El número tiene relación `Cascade` con conversaciones y mensajes | Conservar historial aunque el número ya no se opere |
| WABA con campañas | Las campañas referencian su número con `Restrict`; el borrado puede fallar | Mostrar el bloqueo y mantener datos consistentes |
| WABA con plantillas/respuestas rápidas | Algunas relaciones se ponen en `null` y se pierde la asociación a la cuenta | No borrar recursos por accidente |
| Token equivocado o expuesto | Eliminar la fila local no revoca el token en Meta | Desactivar localmente y revocar/regenerar el token desde Meta |

## Solución única propuesta

Agregar **Desvincular WABA** como baja lógica, no como borrado de registros:

1. La confirmación muestra el nombre interno, ID de WABA, números y si hay campañas pendientes.
2. Si hay campañas en curso o programadas, se bloquea la desvinculación y se explica cuáles deben resolverse primero; no se cancelan solas.
3. Al confirmar, la app desactiva la WABA y sus números y los oculta de los selectores de operación nuevos.
4. Conversaciones, mensajes, leads, campañas finalizadas, plantillas y asociaciones quedan conservadas para consulta histórica. No se ejecuta ningún `delete` en cascada.
5. La pantalla muestra la WABA como desvinculada en una sección plegada con opción de reactivarla. Para reemplazar una credencial, se edita; para revocar acceso externo, además se rota el token en Meta.
6. El borrado físico se mantiene fuera de esta acción y solo se hace conforme a la política de retención y privacidad del workspace.

Así se puede corregir la configuración sin convertir un error de captura en pérdida de conversaciones ni dejar una asociación única bloqueada. Esta simulación no agrega aún la acción al panel.
