# Guía de automatizaciones

Esta guía ayuda a elegir la herramienta según lo que se quiere lograr. Las tres opciones tienen ejecuciones y límites distintos.

## Quiero que la IA responda preguntas

Usa la IA cuando el cliente hace preguntas y necesitas redactar una respuesta basada en información aprobada.

1. Agrega preguntas y respuestas manuales en **IA → Conocimiento**. Conviene para horarios, precios, políticas y respuestas breves que deben ser exactas.
2. Configura tono, límites y modo en **IA → Comportamiento**.
3. Empieza en **Sugerencias**: una persona revisa cada borrador. Prueba escenarios reales anonimizados en **IA → Pruebas** antes de habilitar respuestas automáticas.
4. Si hay manuales extensos, la biblioteca documental RAG puede complementar las preguntas manuales. Es opcional, requiere proveedor y configuración adicional, y no se debe activar en producción antes de completar la validación documentada en [`alcance-produccion.md`](alcance-produccion.md).

La IA puede entregar la conversación a una persona si no encuentra información suficiente o si se cumple una regla de handoff. RAG no crea formularios y no alimenta los asistentes de WhatsApp Flows.

### Combinar IA y WhatsApp Flow

En la versión que incorpora la migración `20261206120000_ai_welcome_and_flow_actions`, hay dos acciones explícitas:

- **Bienvenida por número:** en **IA → Automatizaciones**, elige el número, escribe el mensaje y configura disparadores de saludo exactos. El interruptor de bienvenida es independiente de activar IA o los flujos por palabra clave. También es independiente de la pausa de IA de una conversación; esta pausa detiene respuestas generadas por IA, mientras que la bienvenida conserva las reglas de baja, bloqueo, horario y ventana de atención. Se envía como máximo una vez por conversación, incluso en conversaciones existentes que aún no la hayan recibido, al entrar un saludo configurado junto al botón de un Flow publicado en la WABA del número. Los saludos configurados no deben contener una pregunta adicional; por ejemplo, `hola` sí coincide con “hola”, pero no con “hola, ¿cuál es el precio?”.
- **Reglas de entrada para campañas:** en la misma sección, crea una regla por palabra o frase, número, respuesta y Flow. Se aplica solo al primer mensaje de la conversación y coincide como frase completa dentro del texto; así `DEUDA` coincide con “Hola, quiero información de DEUDA”, pero no con “endeudado”. Si hay varios disparadores coincidentes, gana la frase más larga. La regla de campaña se evalúa antes de la bienvenida general. Pausarla conserva la configuración; eliminarla la borra.

### Qué gana cuando coinciden varias rutas

En horario de atención, Margarita procesa la baja primero; después continúa un Flow guiado activo, evalúa la primera regla de palabra coincidente, intenta la bienvenida general, una acción FAQ→Flow, nuevos Flows guiados y reglas legacy. Si ninguna ruta envía respuesta, puede actuar la ausencia configurada y finalmente la IA. Una regla por palabra evita que otra ruta automática responda al mismo mensaje.

Fuera del horario configurado, tiene prioridad la respuesta de fuera de horario y no se evalúan las reglas por palabra ni la bienvenida general. Por ejemplo, un mensaje `COMPRA` que llegue de noche recibirá la respuesta fuera de horario. Para probar una regla en un chat que ya recibió mensajes, usa primero **Reiniciar prueba de reglas** en esa conversación; el siguiente mensaje entrante será el que se evalúe.
- **Respuesta de IA + formulario:** en **IA → Conocimiento**, asocia una pregunta activa a un Flow publicado y un texto de botón por WABA. Solo se ofrece cuando la recuperación devuelve una única pregunta asociada. Si una asociación no corresponde a la WABA del teléfono, si el Flow dejó de estar publicado o si RAG está activo en esa línea, no se adjunta esa acción.

En modo **Sugerencias**, una persona puede enviar el texto y el Flow en un solo mensaje o usar el texto sin formulario. En modo **Automático**, la IA conserva el umbral de confianza, límites, presupuesto, estado del contacto y handoff actuales. El mensaje debe caber en el límite interactivo de Meta y enviarse dentro de la ventana vigente. Un `nfm_reply` se muestra para revisión en el chat; no se convierte en campos del lead ni se manda a la IA. Antes de habilitarlo en producción, aplica la migración y pruébalo con una WABA y número de pruebas.

## Quiero guiar una conversación con pasos y reglas

Usa **Flujos guiados** para recopilar información mediante pasos, condiciones y derivaciones. Usa **Respuestas por palabra clave** para activar respuestas o automatizaciones locales al detectar expresiones configuradas.

Ambas son automatizaciones de Margarita. Se configuran desde **IA → Automatizaciones** y no crean una pantalla interactiva nativa dentro de WhatsApp. Prueba las condiciones, las palabras clave y las rutas de derivación antes de habilitarlas.

## Quiero mostrar un formulario dentro de WhatsApp

Usa **WhatsApp Flows de Meta** para mostrar pantallas, preguntas y campos interactivos que el cliente responde en WhatsApp. Se administran desde **Administración → WhatsApp → Flows**, en la WABA correspondiente.

Un borrador debe validarse y publicarse antes del envío. Su uso no equivale a un flujo guiado local y sus respuestas no se convierten automáticamente en campos de contacto o leads. Consulta [`guia-uso.md`](guia-uso.md) y [`alcance-produccion.md`](alcance-produccion.md) para las limitaciones vigentes del envío y los datos de respuesta.

## Comparación rápida

| Necesidad | Herramienta | Dónde se configura | Produce |
| --- | --- | --- | --- |
| Responder preguntas de clientes | IA + conocimiento | IA → Conocimiento / Comportamiento | Sugerencia o respuesta sujeta al modo y límites |
| Recopilar datos mediante pasos y reglas locales | Flujos guiados | IA → Automatizaciones | Recorrido gestionado por Margarita |
| Activar una acción por palabras configuradas | Respuestas por palabra clave | IA → Automatizaciones | Respuesta o flujo local |
| Presentar campos y pantallas nativas de WhatsApp | WhatsApp Flows de Meta | Administración → WhatsApp → Flows | Formulario interactivo publicado en Meta |

**Regla práctica:** preguntas y respuestas aprobadas → IA; un proceso conversacional local → flujos guiados o palabras clave; una pantalla interactiva dentro de WhatsApp → WhatsApp Flows de Meta.
