# Simulación del panel de Automatización e IA

**Fecha:** 6 de diciembre de 2026
**Tipo:** simulación estática seguida de implementación local; no se consultaron conversaciones reales.
**Estado del repositorio:** la rama local `feat/ai-rag-foundation` contiene cambios RAG sin commit. Esta simulación describe ese árbol local; no afirma que RAG esté en `main` o desplegado.

## Qué cubre hoy el panel

- El enlace principal **Automatización** abre `/panel/admin/ai`, que es el módulo de IA.
- La subnavegación divide IA en Resumen, Conocimiento, Comportamiento, Pruebas y Automatizaciones.
- **Automatizaciones** muestra tres accesos: Flujos guiados, Flujos y paquete inicial, e Importar negocio.
- Los **WhatsApp Flows de Meta** están en otro módulo, `/panel/admin/whatsapp`, pestaña Flows.
- En **Conocimiento**, las preguntas/respuestas y la biblioteca documental aparecen en pestañas separadas.
- La consola de **Pruebas** permite seleccionar un teléfono para ejecutar la prueba con su política RAG; sin teléfono usa conocimiento manual.
- RAG local acepta TXT/Markdown de hasta 500 KB, tiene alcance compartido o por teléfonos y está apagado por flags y por número. El generador de Flows no consume RAG en este estado.

## Recorrido simulado

### 1. El administrador busca crear una automatización

1. En el menú lateral pulsa **Automatización**.
2. Encuentra la sección de IA, no un catálogo general de todas las automatizaciones del negocio.
3. En Automatizaciones ve Flujos guiados, Flujos y paquete inicial e Importar negocio.
4. Si lo que quiere es diseñar un formulario interactivo de WhatsApp, no encuentra WhatsApp Flows allí: debe saber que está en WhatsApp → Flows.

**Hueco:** las palabras “flujo”, “Flow” y “automatización” se usan para tipos distintos. La persona puede escoger un flujo guiado local esperando un Flow de Meta, o crear un Flow de Meta esperando que se active como respuesta automática.

### 2. El administrador alimenta la IA

1. Entra a Conocimiento y encuentra preguntas manuales y documentos en la misma página.
2. Agrega una FAQ precisa, por ejemplo horarios, o carga un manual TXT/Markdown para buscar información repartida en texto largo.
3. La biblioteca presenta si el índice está pendiente, en proceso, listo o falló, y permite asignar alcance por número.
4. El toggle por teléfono activa RAG únicamente para los números donde el administrador lo habilita.

**Pendientes:** no hay vista previa de los fragmentos recuperados ni del costo/última indexación. La interfaz ya distingue FAQ de documentos, deja el alcance privado por defecto y permite reintentar documentos fallidos que conserven su texto fuente.

### 3. El administrador prueba antes de habilitar respuestas

1. En Pruebas selecciona un número con RAG apagado/encendido y envía una pregunta.
2. Revisa respuesta, confianza, handoff, modelo, latencia y conocimiento usado.
3. Para el número RAG activo, la prueba consulta documentos autorizados a ese teléfono; el resultado de consola no modifica mensajes ni conversaciones.
4. Si la búsqueda vectorial falla técnicamente, el código conserva la recuperación léxica existente. Si no aparece evidencia suficiente, la decisión actual puede entregar el caso a una persona.

**Mejora local:** la evidencia ahora distingue FAQ/documento y muestra similitud cuando proviene de embeddings; el selector identifica WABA y número. Sigue pendiente una guía de pruebas antes de recomendar activar RAG.

### 4. Entra una pregunta real del cliente

1. La política por número, el estado de la IA y los límites actuales determinan si se genera sugerencia o respuesta automática.
2. La recuperación léxica manual existente se conserva; solo se consulta RAG para los números habilitados.
3. Las fuentes documentales se filtran por workspace y teléfono antes de ordenarse; no se consulta una fuente asignada a otro teléfono.
4. Si falla embeddings/vector, se intenta la ruta léxica actual; si la respuesta no queda sustentada, se mantiene el handoff y no se publica una respuesta libre por haber agregado RAG.

**Huecos:** las fuentes por teléfono son una elección del administrador; una fuente marcada como compartida puede alimentar todos los números del workspace, incluso números asociados a WABAs distintas. La interfaz identifica ahora la WABA junto al número y cada documento muestra el alcance guardado. El sistema tampoco ofrece RAG a los asistentes de Flows, por lo que no debe presentarse como “IA con documentos” en todos los módulos.

## ¿Hace falta RAG?

**No es requisito para que la IA actual funcione.** La base manual de preguntas y respuestas es mejor para políticas críticas, respuestas cortas, precios y datos que deben coincidir exactamente. RAG aporta valor cuando el negocio tiene documentos extensos, muchas preguntas o redacciones variadas que hacen difícil mantener cientos de FAQ manuales.

En esta rama, RAG es una recuperación semántica opcional que alimenta el camino de respuesta; no es un modelo nuevo ni reemplaza DeepSeek. El proveedor de chat y el de embeddings son configuraciones separadas. La documentación oficial de DeepSeek consultada documenta APIs de chat/Responses y un listado de modelos, pero no ofrece un endpoint de embeddings documentado para reutilizar automáticamente la clave existente ([API de DeepSeek](https://api-docs.deepseek.com/), [listado de modelos](https://api-docs.deepseek.com/api/list-models/)). Por eso el código local usa un endpoint OpenAI-compatible independiente y requiere sus propias credenciales/modelo.

La versión local actual solo ingiere TXT/Markdown; no PDF, Word, OCR, crawling ni páginas web. La indexación puede tener costo separado. El estado de salud del proveedor y la calidad real de recuperación no se demuestran solo porque un archivo aparezca como “Listo”.

## Una solución recomendada

Ordenar el módulo como **un centro de automatización por resultado y tipo**, sin duplicar formularios ni cambiar motores:

1. **Responder con IA:** estado global/workspace, modo, teléfonos donde está activa y accesos a Comportamiento, Conocimiento y Pruebas.
2. **Automatizar una conversación:** Flujos guiados y flujos de bienvenida/palabras clave, indicando que son reglas locales y si están activos.
3. **Crear un formulario de WhatsApp:** acceso directo a WhatsApp → Flows de Meta, con su estado publicado/borrador y WABA de destino si se carga el dato.
4. **Preparar conocimiento:** separar Conocimiento en “Preguntas y respuestas” y “Documentos para IA (RAG)”. Esta organización ya está implementada localmente.
5. En Pruebas, identificar FAQ/documento, similitud y número/WABA probado. La interfaz ya muestra el tipo de fuente y la similitud; queda pendiente una guía de verificación antes de recomendar RAG.
6. Mantener el alcance por teléfono por defecto y ofrecer compartir con todos solo mediante elección explícita. El reintento de documentos fallidos está implementado cuando el texto fuente se conserva.

La navegación seguiría llevando a las rutas y controladores existentes. No se fusionaría WhatsApp Flow con flujo guiado ni con respuesta generativa; la pantalla explica qué tipo está creando y cuál número/WABA lo usará.

## Decisión simulada y condiciones antes de habilitar RAG

- Mantener DeepSeek como proveedor de respuestas; no cambiar su configuración por introducir RAG.
- Mantener RAG apagado globalmente y por teléfono hasta validar un proveedor de embeddings compatible, costo/retención y permisos de base de datos.
- No vender ni activar la rama RAG en producción antes de aplicar/probar las migraciones en una base desechable con la misma versión de Postgres que producción, revisar recuperación positiva/negativa entre números/WABAs y validar fallback/handoff.
- Si la empresa solo tiene una lista breve de preguntas frecuentes, usar conocimiento manual y no habilitar RAG.
- Si mantiene manuales o políticas extensas, probar primero una línea y un conjunto de preguntas aprobadas; escalar por teléfono solo tras revisar evidencias y errores.

## Criterios de aceptación de la siguiente fase

- Una persona puede identificar sin documentación cuál herramienta crea un Flow de Meta y cuál un flujo guiado de Margarita.
- La biblioteca deja claro si el contenido es FAQ exacta o documento de recuperación semántica.
- Al probar un número, el panel muestra origen, archivo/segmento, puntuación y resultado de handoff.
- Los documentos con error tienen reintento real o un mensaje que indique cómo reemplazarlos; la UI no promete una acción inexistente.
- Los números se muestran agrupados/etiquetados por WABA; compartir contenido con todas las WABAs requiere confirmación explícita.
- La activación RAG es por teléfono y no altera el modo SUGGEST/AUTO ni topes actuales.
- Se prueban casos de pregunta respondible, fuera de cobertura, ambigua, contenido de otro número, proveedor lento/caído y documento vacío.

## Alcance

La reorganización, separación FAQ/documentos, evidencia de fuentes, reintento y guía rápida en el panel se implementaron localmente en `feat/ai-rag-foundation`. La guía completa está en [`guia-automatizaciones.md`](guia-automatizaciones.md). Esta revisión estática no equivale a prueba de UX con usuarios ni a prueba real del proveedor/documentos. RAG sigue detrás de flags y no se activa por este cambio.
