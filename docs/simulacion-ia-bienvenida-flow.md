# Simulación: bienvenida, personalidad de IA y WhatsApp Flows

**Fecha:** 2026-12-06  
**Tipo:** simulación estática de recorridos y del código actual; no se modificó la lógica de la aplicación ni se enviaron mensajes de prueba.  
**Base:** `main` en `04ba5af`.  
**Alcance:** mensaje de bienvenida con Flow de Meta y respuesta de IA que puede ofrecer un Flow.

## Qué permite hoy el panel

- La bienvenida del paquete inicial es un flujo local por palabra clave. Puede responder con texto y botones o lista de Margarita; no abre un WhatsApp Flow de Meta.
- El envío manual de WhatsApp Flow desde una conversación ya permite configurar texto/cuerpo y CTA en el mismo mensaje interactivo, y verifica que el Flow esté publicado en la WABA del número. Meta documenta ese formato de mensaje con cuerpo, CTA e identificador del Flow en su [guía para enviar un Flow](https://developers.facebook.com/documentation/business-messaging/whatsapp/flows/guides/sendingaflow).
- La IA ya recibe el tono y las instrucciones del negocio. La persona puede describir cómo debe hablar, pero no hay una pantalla de personalidad con identidad/ejemplos; además, el prompt vigente limita respuestas a la base aprobada, brevedad y ausencia de emojis.
- La IA automática puede enviar texto o botones de respuesta rápida. No puede seleccionar ni abrir un WhatsApp Flow.
- Al recibir un mensaje, Margarita intenta primero continuar/iniciar un flujo guiado, después busca una respuesta por palabra clave y solo si ninguno responde encola IA. Si un flujo local responde, la IA se omite para evitar mensajes duplicados.
- Los triggers de flujos locales coinciden por subcadena. Si un mensaje contiene varios triggers, se elige el primer flujo según el orden de consulta (los locales usan orden de actualización; los guiados, orden de creación). Un “hola, quiero cotizar” podría entrar por una ruta distinta según la configuración y antigüedad de los flujos.
- La respuesta de un Flow se almacena y se muestra en el historial. Su `response_json` no se transforma automáticamente en campos de contacto/leads ni genera una continuación de IA; el webhook excluye `nfm_reply` de los motores automáticos.

## Recorridos simulados

### A. Cliente nuevo dice: «Hola, quiero cotizar»

1. El mensaje contiene el trigger genérico de bienvenida y puede contener también uno de cotización.
2. Los flujos guiados y los flujos locales se evalúan antes de la IA. Un trigger puede consumir el mensaje y evitar que la IA responda la pregunta.
3. El saludo local actual no tiene una referencia a Flow publicado ni a la WABA/CTA.

**Hueco:** no existe una bienvenida compuesta y la prioridad entre saludo, intención y automatización local no es clara.

### B. Cliente pregunta algo cubierto y necesita llenar un formulario

1. Si un trigger local coincide, se envía su respuesta y la IA no se ejecuta.
2. Si no coincide, la IA responde usando las entradas de conocimiento y tono configurados.
3. Si la respuesta tiene botones configurados, puede incluir botones simples. No hay una asociación de conocimiento/intención con un Flow publicado.
4. La IA no puede decidir de forma segura a qué Flow/WABA abrir: no tiene una lista de acciones permitidas ni una asociación configurada por el administrador.

**Hueco:** el mensaje de IA y el Flow no forman una sola respuesta controlada. Añadir una decisión libre del modelo podría abrir un Flow incorrecto o de otra WABA.

### C. Cliente termina un WhatsApp Flow

1. Meta envía un `nfm_reply` con los datos del formulario.
2. Margarita guarda el evento y presenta los valores estructurados en la conversación.
3. No se actualizan leads/contactos ni se genera un agradecimiento o siguiente paso de IA.

**Hueco:** la respuesta queda visible para revisión humana, pero no continúa una automatización.

## Una solución recomendada

Crear un **Asistente con acciones por número/WABA**, con un solo despachador que decida quién responde a cada mensaje. Mantener los motores actuales y la IA; agregar configuración explícita para componer IA + Flow sin permitir que el modelo invente o elija IDs.

1. **Personalidad controlada:** ordenar los campos existentes de tono e instrucciones bajo “Personalidad”. Dar ejemplos/presets breves y campos guiados para identidad, estilo y límites. Mantener las reglas duras: responder con conocimiento aprobado, no inventar y entregar a una persona cuando corresponda. La personalidad cambia la voz, no los hechos que puede afirmar.
2. **Bienvenida por número:** para un saludo puro, permitir elegir una bienvenida y opcionalmente un Flow publicado de la WABA asociada al número. El texto de introducción y el CTA viajan en un mismo mensaje interactivo de Meta. No se manda una bienvenida local y otra de IA a la vez.
3. **Acción asociada a conocimiento/intención:** permitir al administrador asociar una entrada de conocimiento o intención con un Flow publicado de su WABA. La IA solo puede proponer esa acción configurada. Si la respuesta tiene evidencia y supera el umbral actual, enviar un único mensaje cuyo cuerpo sea la respuesta breve de la IA y cuyo CTA abra el Flow. Si no hay asociación, enviar la respuesta normal; si hay duda, conservar el handoff.
4. **Prioridad única de atención:** continuar un flujo guiado que ya está en curso; luego ejecutar una acción de IA + Flow configurada; si no hay, probar automatizaciones locales por palabra clave con prioridad determinista (trigger más específico primero); después respuesta normal de IA; por último, aviso de ausencia. Un mensaje entrante solo puede producir una respuesta automática.
5. **Aislamiento y estado:** guardar asociación por WABA y validar al guardar y justo antes de enviar que el Flow siga publicado y pertenezca a la cuenta del número. La bienvenida puede activarse/desactivarse por línea. Mantener permisos, ventana de atención, límites de IA, auditoría e idempotencia del envío actual.
6. **Después del Flow:** por ahora mostrar los campos recibidos en el chat para que la persona los revise. No pasar datos personales al prompt ni rellenar leads automáticamente. Una futura continuación de IA debería configurarse aparte y usar solo campos permitidos por el negocio.

Para correlacionar el Flow enviado con su respuesta, el diseño debería usar un identificador opaco por envío (`flow_token`) y guardar la relación con el mensaje; Meta documenta este campo como identificador generado por el negocio en el envío de Flow. No incluir datos personales en ese token.

## Condiciones y límites de Meta

- Para conversación iniciada por el cliente, Meta documenta un mensaje interactivo de Flow con cuerpo y CTA. El Flow debe estar publicado y pertenecer a la WABA del número.
- Si la empresa inicia el contacto fuera de la ventana de atención, Meta requiere una plantilla aprobada con botón Flow. Margarita aún no permite enviar plantillas con botón Flow; esta simulación no propone habilitar ese caso como parte del MVP. Ver [guía oficial de Meta para enviar Flow](https://developers.facebook.com/documentation/business-messaging/whatsapp/flows/guides/sendingaflow).
- Meta también indica que la calidad de la cuenta y la verificación del negocio forman parte de los requisitos para enviar Flows; la elegibilidad debe comprobarse por WABA/número antes de activar la opción.
- Flows con endpoint de intercambio de datos tienen requisitos distintos; siguen fuera del alcance actual.

## Pruebas de aceptación para una implementación

- Un saludo puro envía una sola bienvenida con texto y CTA del Flow elegido para la WABA del número.
- Una pregunta FAQ con Flow asociado recibe una sola respuesta que usa el conocimiento aprobado y muestra el botón del Flow pertinente.
- Una pregunta similar sin asociación recibe respuesta normal o handoff, nunca un Flow adivinado por el modelo.
- Una frase que contiene saludo y una intención no cambia de ruta por orden de actualización o creación de los flujos.
- El Flow de otra WABA no aparece ni se puede enviar; un Flow que dejó de estar publicado se rechaza de forma clara.
- Los límites/caps, opt-out, conversación cerrada y ventana de 24 horas conservan sus bloqueos.
- Reintentos del worker/webhook no producen dos respuestas.
- El resultado `nfm_reply` sigue apareciendo en el historial y no se manda al proveedor de IA sin selección explícita de campos.
- En modo Sugerencias la persona ve y aprueba el mensaje compuesto antes del envío; en AUTO se respetan confianza, topes, presupuesto y handoff.

## Decisión de la simulación

Sí se puede combinar un texto de bienvenida o una respuesta de IA con un WhatsApp Flow: Meta permite que un mensaje interactivo de Flow incluya cuerpo y CTA. **Hoy Margarita solo lo ofrece en envío manual; la bienvenida y la IA todavía no están conectadas a esa acción.** La solución elegida es una orquestación explícita por número/WABA con una acción Flow configurada por el administrador y como máximo una respuesta automática por mensaje.

Esta simulación no implementa cambios ni valida un Flow real en un teléfono. La implementación debe probar primero con una WABA/número de pruebas, en modo Sugerencias y con un Flow publicado de navegación simple, antes de habilitar AUTO.

## Implementación en `feat/ai-welcome-flow-actions`

La rama implementa el alcance propuesto con una configuración acotada:

- La bienvenida se puede activar por número, selecciona un Flow publicado de la WABA de esa línea y acepta disparadores de saludo exactos. Se envía como máximo una vez por conversación, al primer saludo coincidente mientras no exista un envío de bienvenida, incluso en conversaciones que ya tenían historial. Tiene un interruptor propio independiente de IA y de flujos por palabra clave.
- Las entradas de conocimiento activas se pueden asociar a un Flow y CTA por WABA. La ruta a la IA con Flow se prioriza antes de iniciar flujos nuevos, solo cuando la recuperación manual devuelve una única entrada asociada y RAG no está activo para ese número. Un flujo guiado ya activo conserva prioridad.
- En Sugerencias, la tarjeta de IA deja claro qué Flow se abrirá y separa “Usar sugerencia como texto” de “Enviar respuesta + Flow”. En AUTO se reutiliza la decisión existente y la respuesta se envía en un único mensaje interactivo con cuerpo y CTA.
- El servidor vuelve a validar publicación y pertenencia a la WABA del número al guardar y enviar. Los envíos usan claves de idempotencia, no registran SDP ni datos adicionales y no modifican el tratamiento de `nfm_reply`.
- La personalidad se describe mejor en la configuración existente de tono e instrucciones; una regla del prompt deja explícito que el estilo no autoriza a inventar información.

Esta implementación agrega la migración `20261206120000_ai_welcome_and_flow_actions`. Los builds y el chequeo TypeScript locales pasan, pero la migración no se ha aplicado a producción y falta probar en Meta con número/WABA de pruebas, en ambos modos, incluido un Flow que haya sido despublicado después de configurar la asociación. La respuesta `nfm_reply` permanece visible y no se transforma en datos de lead ni se usa como contexto de IA.

## Simulación posterior: bienvenida que no responde y Flow que se deselecciona

**Fecha:** 2026-12-06. **Tipo:** recorrido de configuración y revisión de logs de producción; no se envió un mensaje de prueba desde esta auditoría.

### Recorrido ejecutado estáticamente

1. En Automatizaciones se selecciona el número, se cargan los Flows publicados de su WABA y se guarda bienvenida, disparadores, CTA y `flowId`.
2. El controlador valida que el número pertenezca al negocio y que el Flow esté publicado en la WABA de ese número. Luego persiste el `flowId`, nombre, CTA y mensaje en `AiWelcomeFlow`.
3. Al reabrir la sección, el navegador carga la configuración y asigna el `flowId` guardado antes de terminar la petición asíncrona de opciones. Cuando las opciones llegan, solo actualiza la lista; el valor seleccionado no se vuelve a aplicar. La vista puede mostrar el placeholder aunque el ID siga persistido.
4. Si se cambia de número/WABA mientras una petición sigue pendiente, esa respuesta tardía también podía reemplazar la lista correspondiente al número actual.
5. El webhook sí recibió los saludos. Los logs de Railway registraron repetidamente `La IA está en pausa en esta conversación.` desde `sendAutomaticReply`, por lo que la bienvenida configurada nunca alcanzó el envío a Meta en esa conversación. Activar la bienvenida y la IA global no elimina la pausa individual de ese chat.

### Huecos y solución única

- **Envío:** la bienvenida configurada es una automatización independiente de la IA. Se permite que pase la pausa propia de IA en la conversación, pero conserva los bloqueos del contacto, baja, bloqueo de WhatsApp, estado abierto, ventana de 24 horas y publicación del Flow en la WABA correcta. No se relaja ningún otro control.
- **Selección:** cargar primero las opciones del número elegido y después restaurar el ID guardado solo si sigue entre los Flows publicados. Se descartan respuestas de peticiones antiguas al cambiar de número. Si el Flow ya no está publicado, la interfaz lo explica y requiere elegir uno vigente.

### Resultado esperado de la nueva simulación

- Reabrir Automatizaciones recupera mensaje, disparadores, CTA, estado y Flow seleccionado.
- Cambiar de una WABA a otra y volver conserva la selección propia de cada número; una respuesta de red tardía no cambia la selección visible.
- Un saludo coincidente puede recibir la bienvenida aunque la IA esté pausada en ese chat, pero sigue sin enviarse si aplica una baja, bloqueo, conversación cerrada o ventana vencida.
- Si el Flow se despublicó, no se intenta enviar: el panel pide seleccionar uno publicado y el backend vuelve a validar al guardar y antes de enviar.
- Esta simulación estática no sustituye una prueba manual de Meta con teléfono y Flow de prueba.
