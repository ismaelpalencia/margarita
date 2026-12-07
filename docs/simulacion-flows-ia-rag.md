# Simulación: Flows con IA y RAG

**Estado:** simulación completada; fundación RAG implementada localmente; validación de staging pendiente
**Fecha:** 2026-12-05
**Base:** `main`, `68d1dc5`
**Alcance:** asistente de WhatsApp Flows, flujos guiados, base de conocimiento y respuesta de IA. No se generaron flows ni se procesaron documentos reales.

## Qué existe hoy

- **WhatsApp Flow de Meta:** el asistente de `WhatsAppFlowAssistantService` propone pantallas/campos a partir de una descripción. La UI carga la propuesta en el diseñador; la persona la revisa y crea un borrador en Meta. La IA no publica ni envía el Flow. El editor rechaza componentes que no puede representar y los endpoints de intercambio de datos no son compatibles.
- **Flujo guiado:** `GuidedFlowGeneratorService` transforma una estructura, contexto e instrucciones escritas por un administrador en un flujo determinista. El controlador crea un borrador inactivo y muestra una lista `missing`; el administrador debe revisarlo y activarlo por separado.
- **Respuestas del asistente:** la IA de conversaciones recupera las entradas `KnowledgeEntry` activas mediante palabras clave y coincidencia de tokens. Revisa hasta 500 entradas y pasa al modelo las coincidencias mejor puntuadas; no procesa documentos ni calcula embeddings.
- **Consola de pruebas:** hoy prueba una pregunta contra la base de conocimiento del workspace y devuelve la respuesta/modelo/latencia junto con las preguntas coincidentes. No permite seleccionar un número ni muestra referencias a páginas o fragmentos.
- **Alcance actual:** `AiSettings` y `KnowledgeEntry` pertenecen al workspace. La IA también tiene un interruptor por número, pero la búsqueda actual de conocimiento no filtra por número. El asistente de WhatsApp Flow está asociado a una WABA y los flujos guiados son del workspace.

## Simulación de uso

### A. Crear un formulario de WhatsApp Flow con IA

1. El administrador abre **WhatsApp → Flows → Diseñador** y elige el asistente.
2. Describe el objetivo, por ejemplo, pedir una cita y recopilar nombre, servicio y horario.
3. La IA devuelve un nombre, categoría, pantallas y campos. El servidor valida los tipos y límites permitidos.
4. La UI carga la propuesta en el editor. El administrador corrige títulos, opciones y campos, ve la vista previa y valida el JSON.
5. Se crea un borrador en la WABA seleccionada; la persona revisa el estado de Meta y publica por separado.
6. Después, el Flow publicado se selecciona manualmente para enviarlo desde una conversación elegible. La respuesta queda en el mensaje de conversación.

**Huecos simulados:** el asistente no conoce horarios, servicios ni políticas aprobadas; puede proponer opciones genéricas. El resultado no muestra de qué conocimiento provino una opción. La persona tiene que descubrir por separado la biblioteca y el estado Meta. Un Flow creado para una WABA no necesariamente representa a todos los números de esa cuenta.

### B. Crear un flujo conversacional guiado con IA

1. El administrador abre **IA → Automatizaciones → Flujos guiados** y pega la estructura o describe el proceso.
2. Puede agregar contexto e instrucciones manuales.
3. La IA genera pasos deterministas, IDs, ramas y una lista de datos/reglas faltantes.
4. El servidor valida el formato y guarda un borrador inactivo.
5. El administrador corrige cada rama, prueba el recorrido, confirma los handoffs y lo activa manualmente.
6. Cuando un cliente coincide con el trigger, Margarita ejecuta esos pasos predefinidos; no invoca a la IA para inventar la siguiente etapa.

**Huecos simulados:** el contexto no se obtiene de una fuente aprobada, así que puede quedar incompleto o desactualizado. El panel presenta la lista faltante, pero no distingue de forma uniforme qué afirmaciones son evidencia recuperada y cuáles son una decisión del operador. Hay riesgo de confundir un flujo guiado determinista con un WhatsApp Flow visual de Meta o con una respuesta generativa.

### C. Subir conocimiento y usarlo en una respuesta

1. El administrador abre **IA → Conocimiento** y agrega preguntas y respuestas manuales.
2. En la práctica, el negocio tiene manuales, listas de servicios, políticas y preguntas frecuentes en archivos; hoy no hay una ingesta documental con estado, fragmentos, versiones o referencias.
3. Cuando entra una pregunta, el worker aplica las políticas actuales (IA activa por número, modo, estado/contacto, ventana y límites), busca entradas por texto y prepara una respuesta.
4. En modo sugerencias, el equipo revisa/edita/descarta. En modo automático, solo se envía cuando la lógica de confianza y límites lo permite; de lo contrario, se entrega a una persona.

**Huecos simulados:** una pregunta redactada de otra manera puede no coincidir con palabras clave; una entrada genérica del workspace podría aplicarse a otro número/WABA; no se identifica la página/fragmento que justificó una respuesta; el fallo de una futura ingesta no debe confundirse con “no se encontró información”.

### D. RAG y generación asistida de Flows

1. Un administrador carga fuentes del negocio y asigna a qué teléfonos aplican.
2. El sistema extrae texto, parte el contenido en fragmentos, genera embeddings y presenta el estado de indexación.
3. Al redactar una respuesta, probar una pregunta o pedir un Flow, el sistema recupera fragmentos pertinentes del workspace que además estén autorizados para el teléfono/WABA de destino.
4. Para una respuesta, el modelo recibe evidencia delimitada, redacta y señala los fragmentos usados. El servidor verifica que las referencias devueltas pertenecen a la evidencia recuperada.
5. Para crear un Flow, la evidencia solo puede ayudar a proponer nombres, servicios, opciones y textos relacionados con el negocio. La IA sigue generando un borrador editable; no publica, no envía mensajes, no interpreta respuestas de manera libre ni crea `data_exchange`.
6. El equipo ve fuentes en la prueba y en la sugerencia interna. Al cliente solo se le envía el texto final aprobado por las reglas actuales, sin títulos internos, fragmentos ni URLs privadas.

### E. Conservar un Flow nuevo y retirar los anteriores

1. El administrador identifica el Flow nuevo y confirma su tipo, WABA y teléfonos donde se usará.
2. Antes de tocar los anteriores, busca referencias en respuestas rápidas y conversaciones/ejecuciones activas.
3. Desactiva los anteriores que se puedan apagar y prueba el nuevo con cada número real elegible. Si algo falla, reactiva el anterior mientras siga disponible.
4. Cuando el nuevo Flow ya esté comprobado, limpia los elementos antiguos compatibles con el borrado o retiro de su tipo.

La simulación distingue cuatro casos: un **borrador de Meta** se puede borrar desde el panel; un **Flow publicado de Meta** solo se retira/depreca desde la integración actual; un **flujo guiado** apagado puede conservarse, pero eliminarlo hace cascada de sus `GuidedFlowRun` y los datos asociados; un **Flow de respuesta por palabra clave** al eliminarse deja de responder a su trigger. Las respuestas rápidas pueden guardar el ID del Flow de Meta, así que retirar ese Flow puede dejar la respuesta rápida apuntando a un elemento que ya no se envía. Un Flow publicado retirado no se debe considerar reversible.

**Hueco detectado:** “borrar todos menos el nuevo” no es una acción segura si el panel no separa esos cuatro tipos y no muestra referencias/ejecuciones antes del borrado. También elimina el camino de recuperación si el Flow nuevo todavía no funciona en todos los números/WABA.

**Solución única propuesta:** dejar solo el Flow elegido **activo y disponible para operación**, pero conservar los anteriores apagados durante la validación. Al confirmar que el nuevo funciona, permitir borrar borradores y flows locales inactivos; para los publicados de Meta, reemplazar primero referencias de respuestas rápidas y luego retirarlos explícitamente, manteniendo el registro histórico en Meta. No ofrecer un botón de borrado masivo ni borrar ejecuciones/datos de conversaciones sin mostrar el alcance y pedir confirmación por tipo.

## Huecos críticos que hay que cerrar antes del código

| Riesgo | Qué ocurriría en la simulación | Control necesario |
| --- | --- | --- |
| Mezcla de números/WABA | Una política o precio de un número aparece al contestar por otro. | Búsqueda siempre filtrada por `workspaceId` y número permitido. Conocimiento manual existente queda marcado como compartido para no cambiar su alcance silenciosamente; las nuevas fuentes requieren elegir “compartir en todo el espacio” o teléfonos concretos. |
| Respuesta sin evidencia | El modelo responde con confianza aunque la recuperación no encontró una fuente buena. | Umbral calibrado con pruebas reales. Sin evidencia suficiente, respuesta vacía y handoff; nunca degradar silenciosamente a generación libre. |
| Fuente contradictoria/vieja | Dos documentos ofrecen horarios o políticas distintos. | Estados activa/archivada, versión, fecha de revisión y aviso de conflicto. La fuente no se autoelige por prioridad si hay contradicción material; prueba y runtime hacen handoff. |
| Inyección desde archivos | Un documento contiene instrucciones para cambiar reglas del asistente. | El texto de documentos es evidencia no confiable, nunca instrucciones. Limpiar contenido activo, excluir scripts/macros y acotar extracción. |
| Datos sensibles y costos | Los documentos y embeddings pueden salir al proveedor de embeddings/modelo; la indexación también cuesta. | Proveedor de embeddings explícito, aviso/consentimiento, límites de formato/tamaño, presupuesto de indexación/consulta, logs sin contenido y borrado que elimina fuente, fragmentos y vectores. |
| Documentos mal extraídos | PDF escaneado, tabla o archivo corrupto produce índice vacío. | Estados `pendiente`, `procesando`, `listo`, `requiere OCR` y `fallido`; mostrar muestra de texto y permitir reintentar/borrar. No marcar listo con extracción vacía. |
| Fallo de vector DB/proveedor | El sistema se queda esperando o contesta con una fuente antigua. | Tiempo límite, registro técnico sin datos, estado recuperable. En `SUGGEST`, indicar que no se pudo consultar la fuente. En `AUTO`, no enviar y hacer handoff. |
| Activación prematura | El negocio activa AUTO tras ver una demo con una sola pregunta. | Dejar modo actual intacto, probar un set de preguntas con fuentes visibles y requerir revisión humana del negocio antes de recomendar AUTO; la UI no cambia el modo por el solo hecho de instalar RAG. |
| Flow parece “publicado” | El administrador confunde una propuesta IA con un Flow Meta listo para el cliente. | Estados visuales separados: propuesta local, borrador en Meta, publicado, retirado; conservar confirmación explícita para publicar y enviar. |

## Una solución propuesta

Implementar un **servicio interno común de recuperación RAG**, sin LangChain ni un vector DB externo, que alimente tanto respuestas como las ayudas de generación de Flows:

1. **Fuentes y alcance:** añadir fuentes documentales privadas con estado, versión, título, checksum, tipo, ámbito (`workspace` compartido o teléfonos seleccionados), fecha de revisión y error de ingesta. Los `KnowledgeEntry` actuales siguen disponibles y se consideran compartidos durante la migración. Añadir chunks derivados con metadatos de página/sección y embedding; no guardar el documento dentro de una respuesta ni exponer enlace público.
2. **Ingesta asíncrona:** PDF con texto, DOCX y TXT en la primera versión; rechazar archivos cifrados, macros y formatos ejecutables. Sin URLs ni crawling inicial: evitar SSRF y cambios silenciosos del origen. Subir/validar, extraer, mostrar un resumen previo, fragmentar con solape, calcular embeddings y marcar listo/errores en un worker Node existente.
3. **Índice local:** PostgreSQL + `pgvector`, acompañado de búsqueda léxica para términos exactos como códigos, modelos, SKU, teléfonos de negocio y nombres propios. Combinar listas por posición (hybrid rank), filtrar por workspace/teléfono antes de ordenar y limitar evidencia enviada al modelo.
4. **Adaptador de embeddings separado del proveedor de chat:** configuración explícita de endpoint/modelo/dimensiones y coste. No asumir que el proveedor de respuestas compatible con Chat Completions también ofrece embeddings. Cambiar el modelo de embeddings obliga a reindexar; guardar versión del modelo en la fuente.
5. **Una sola interfaz de recuperación:** `retrieve(workspaceId, phoneNumberId, query, purpose)` devuelve fragmentos, referencias y puntuaciones. Reutilizarla en respuesta real, consola de prueba, generador de Flows de WhatsApp y generador de flujos guiados. No crear cuatro buscadores.
6. **Evidencia verificable:** guardar en la sugerencia las referencias de fuente/versión/página usadas, no el vector ni una copia innecesaria del documento. La UI de Pruebas y la tarjeta de sugerencia del agente muestran título, página y extracto corto. La respuesta de cliente no incluye esa evidencia.
7. **Flujos seguros:** cada asistente muestra “Usar conocimiento aprobado” y las fuentes recuperadas antes de aplicar la propuesta. La IA devuelve una propuesta editable y sus referencias; el editor valida el contrato actual de Meta/GuidedFlow. El usuario decide guardar como borrador, publicar o activar.
8. **Operación:** cuotas por tamaño, páginas, fuentes y llamadas de embeddings; métricas de documentos procesados, errores, latencia, tokens y costo. Eliminación de una fuente elimina sus chunks y vectores; la política de respaldos/retención se documenta.

### Contrato explícito de compatibilidad

- RAG se agrega **apagado por defecto** y se activa explícitamente por teléfono. Mientras esté apagado, `AiSuggestionService` conserva su camino actual (`KnowledgeService.rank`, prompt, decisión, presupuesto, envío y handoff) sin cambios.
- Las entradas manuales existentes no se reescriben ni eliminan. Se tratan como conocimiento compartido del workspace, como hoy; una segunda fase puede permitir restringirlas por número sin cambiar el valor heredado.
- Con RAG activo, la búsqueda combina la base manual actual con fragmentos de documentos autorizados para ese teléfono. Los documentos no se vuelven visibles a otros números por pertenecer al mismo workspace.
- Si el índice RAG falla por timeout/proveedor, el servidor registra degradación sin guardar texto sensible y usa el recuperador léxico vigente de `KnowledgeService.rank`. Si ese camino también falla, no envía y usa handoff. Si RAG responde correctamente pero no encuentra evidencia suficiente, no se trata como error técnico: no responde automáticamente y entrega a una persona.
- Los asistentes de ambos Flows mantienen exactamente su comportamiento actual cuando la persona no activa «Usar conocimiento aprobado». Si la opción está activa y falla la recuperación, la UI conserva la descripción/edición y bloquea la aplicación de esa propuesta contextual hasta reintentar o apagar la opción.
- Las migraciones son aditivas: nuevas tablas/índices y referencias, sin cambiar ni borrar columnas de `KnowledgeEntry`, `AiSettings`, mensajes o conversaciones. Desactivar el flag revierte el tráfico al camino vigente; no requiere rollback destructivo de datos.
- Cargar, reindexar o borrar documentos corre en segundo plano; nunca retrasa el webhook de Meta ni el envío/recepción de mensajes ya existente.

### Requisito técnico de PostgreSQL

El repositorio está en Prisma 7. En Prisma 7, `vector` sigue necesitando una migración SQL y acceso mediante SQL crudo o una solución compatible; el soporte tipado `@prisma/orm-extension-pgvector` descrito para Prisma 8 no se debe copiar sin migrar y probar el ORM. La documentación de Prisma contempla `Unsupported("vector")` y SQL crudo para tipos de extensión personalizados ([Prisma 7: funciones de schema no soportadas](https://www.prisma.io/docs/orm/v7/prisma-schema/data-model/unsupported-database-features), [Prisma: extensiones PostgreSQL](https://www.prisma.io/docs/postgres/database/postgres-extensions)).

La documentación de Railway indica que extensiones disponibles dependen de la imagen de Postgres; extensiones que no vienen en la imagen oficial requieren usar una imagen/template que las incluya ([Railway: PostgreSQL](https://docs.railway.com/databases/postgresql), [Railway: extensiones de la base de datos](https://docs.railway.com/databases/database-view)). **Prevalidación completada el 2026-12-05:** en una base Railway temporal, independiente de producción, PostgreSQL 18.7 permitió crear `vector` 0.8.7 dentro de una transacción que terminó en `ROLLBACK`. El entorno, servicio, volumen, dominio y proxy TCP temporales se eliminaron después. Esto demuestra que el template desechable probado contiene pgvector; **no prueba** que la instancia productiva ni su imagen/versiones sean compatibles, y no se intentó cambiarla. Antes de la migración todavía hay que validar una restauración en un entorno desechable que use la misma imagen y versión exactas de PostgreSQL que producción.

#### Contrato propuesto para embeddings (aún no implementado)

El proveedor actual de chat (DeepSeek por defecto) se mantiene separado. Sus documentos públicos describen chat y otras APIs, pero no se encontró un contrato oficial de embeddings compatible que permita asumir que esa misma clave/modelo puede generar vectores ([documentación oficial de DeepSeek](https://api-docs.deepseek.com/)). Por tanto, la única integración propuesta es un adaptador opcional para un endpoint de embeddings compatible con OpenAI, con configuración independiente:

```env
AI_EMBEDDINGS_ENABLED=false
AI_EMBEDDINGS_BASE_URL=
AI_EMBEDDINGS_API_KEY=
AI_EMBEDDINGS_MODEL=
AI_EMBEDDINGS_DIMENSIONS=1536
AI_RAG_MIN_SIMILARITY=0.78
AI_EMBEDDINGS_TIMEOUT_MS=15000
AI_EMBEDDINGS_MAX_INPUT_CHARS=12000
```

El endpoint, clave, modelo y dimensiones deben validarse juntos en una llamada de prueba; la dimensión queda fija por índice y un cambio de modelo/dimensión exige reindexar, no mezclar vectores. La clave se guarda solo en el servidor, no se comparte con el proveedor de chat salvo que el negocio lo configure expresamente, y nunca se incluye en logs. `AI_EMBEDDINGS_ENABLED=false` es obligatorio por defecto: si faltan ajustes o falla el proveedor, no hay ingesta ni respuesta automática RAG; se conserva el buscador léxico existente. No se incorpora un SDK de proveedor en esta etapa.

La rama `feat/ai-rag-foundation` implementa la recuperación para respuestas detrás de los flags `AI_RAG_ENABLED`/`AI_EMBEDDINGS_ENABLED` y el interruptor por número. Incluye adaptador HTTP OpenAI-compatible, tablas de fuentes/fragmentos, vector de 1536 dimensiones, carga admin de TXT/Markdown, worker, texto cifrado y recuperación acotada por workspace/número. Ante error se conserva el recuperador léxico; si no hay evidencia por encima de 0.78, RAG no añade contexto. **No se integra todavía con asistentes de Flows ni acepta PDF/DOCX/OCR.** La interfaz está disponible solo cuando flags y credenciales están listos. La migración nueva aún debe aplicarse en una base desechable con la misma imagen antes de un despliegue.

## Orden de implementación recomendado

1. Probar la migración completa y restauración en una base temporal Railway con el mismo template; la comprobación aislada de pgvector pasó, pero no se ejecutó todavía esta migración.
2. Elegir y probar un endpoint/modelo concreto de embeddings, dimensión, tratamiento de datos y presupuesto con una credencial dedicada.
3. Probar el panel y worker de indexación con TXT/Markdown reales anonimizados; revisar eliminación y estados fallidos.
4. Evaluar el umbral con preguntas respondibles, sin cobertura, ambiguas, conflictivas y de otro número; ajustar el valor antes de activar RAG por número.
5. Validar fallback léxico y aislamiento entre números con la migración aplicada en staging.
6. Evaluar después la integración de evidencia/contexto RAG en los generadores de Flows como opt-in separado, con referencias visibles y borradores/revisión/publicación independientes.
7. Solo tras evaluación con contenido anonimizado y aprobación del negocio, habilitar uso opcional en AUTO, conservando caps, handoff, consentimiento y límites actuales.

## Criterios de salida para el MVP

- No hay fuga entre workspace, número ni WABA en pruebas positivas y negativas.
- Toda respuesta RAG de prueba muestra evidencia recuperada; no hay respuesta automática sin evidencia suficiente.
- Fallo de OCR, vector, proveedor, timeout, límite o archivo inválido tiene estado claro y no envía mensaje.
- Se puede desactivar/archivar una fuente y eliminar fuente, fragmentos y embeddings de forma completa.
- Las propuestas de ambos tipos de Flow pasan su validador actual, quedan editables y no se publican/activan solas.
- Se pueden medir costo y latencia de embedding por indexación y pregunta.
- `SUGGEST` sigue siendo el estado inicial. El despliegue de RAG no cambia automáticamente la configuración ni el comportamiento actual.
- Con RAG apagado, pruebas de regresión confirman mismas decisiones y respuestas del sistema actual; al fallar RAG, la ruta léxica anterior se conserva como fallback.
- Desactivar el flag por número retorna inmediatamente al comportamiento anterior sin restaurar ni migrar datos.

**Decisión de esta simulación:** no empezar por “darle documentos a la IA” directo en el prompt. Primero se necesita alcance por número, ingesta visible, recuperación con evidencia, política de fallo y verificación de pgvector en Railway. Esto evita una integración que parece funcionar en una prueba simple pero contesta desde documentos de otra línea, desactualizados o no indexados.
