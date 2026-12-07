# Simulación de lanzamiento: Margarita 2.0, landing y novedades

**Estado:** simulación estática completada; no se modificó landing ni aplicación.
**Fecha:** 2026-12-06
**Base de producto:** `main` en `4957af4`; revisión de landing y panel actual.
**Alcance:** presentación pública de las mejoras, historial de novedades y visibilidad de versión dentro del panel.

## Método y límites

Se simularon tres recorridos: una persona interesada que compara el producto, una persona cliente que quiere entender qué cambió, y soporte que necesita identificar qué versión usa la instalación. Se revisaron las fuentes EJS, el generador de landing, la fuente de precios, el versionado de la app y el endpoint existente del shell Angular.

No se cambió código, no se generó una landing nueva y no se verificó Cloudflare Pages ni Railway. Las novedades deben describir funciones ya integradas y validadas para el público al que se dirigen; que algo exista en una rama o en el repositorio no demuestra que esté desplegado o habilitado para cada negocio.

## Recorridos simulados

### A. Una empresa conoce Margarita desde la landing

1. Llega a la portada y ve una bandeja ilustrativa con ejemplos genéricos de mensajes.
2. Busca cómo Margarita resuelve su operación: equipo, números, plantillas, Flows, llamadas y automatización.
3. Revisa precios y qué depende de Meta o proveedores externos.
4. Decide solicitar una demo.

**Hueco:** la portada explica bien la bandeja, pero no representa el alcance alcanzado por el producto. Flows y llamadas aparecen en algunos detalles de precios/configuración, pero no quedan explicados como parte del trabajo operativo. El mock no demuestra el panel real. La página debe enseñar cómo se atiende un chat y cómo se relacionan el número, los Flows y las llamadas.

### B. Una persona cliente busca qué cambió

1. Entra al panel y ve las funciones de su instalación.
2. Quiere saber si se agregó algo, si requiere configuración o si está disponible para su plan.
3. Busca una página de novedades desde el sitio o desde el panel.

**Hueco:** no existe `/novedades`. La documentación y el historial de commits no son una bitácora útil para clientes. Un listado plano de funciones también podría hacerles creer que algo está habilitado para su cuenta cuando depende de Meta, permisos, configuración o plan.

### C. Soporte identifica la versión

1. Un agente informa que no ve una función.
2. Soporte necesita saber si es tema de versión, despliegue, permisos o configuración.
3. Compara el número de versión y el commit del panel con el cambio anunciado.

**Estado actual:** el administrador ya ve versión y commit corto en **Sistema → Resumen**. La versión sale de `APP_VERSION` o de `package.json`; el commit viene de `RAILWAY_GIT_COMMIT_SHA`.

**Hueco:** el agente no ve esa información en una ubicación común. Además, `package.json` sigue en `1.0.0`; sin un proceso de bump/release, el fallback seguirá mostrando el mismo número. El commit ayuda a soporte, pero no reemplaza una versión de producto que el cliente pueda entender.

### D. Se edita la portada y se publica

1. Se modifica el EJS.
2. Se ejecuta `npm run landing:build` para regenerar HTML.
3. Se publica el directorio `landing/` en el servicio estático.
4. La app se publica por su ciclo aparte.

**Hueco:** landing y aplicación tienen fuentes y despliegues distintos. Un cambio Angular en Railway no actualiza el sitio estático; editar EJS sin reconstruir deja el HTML anterior. La configuración real de Pages no está verificada en esta revisión.

## Inventario de lo que conviene comunicar

| Capacidad | Evidencia de producto en `main` | Condición que debe verse en el mensaje |
|---|---|---|
| Bandeja colaborativa, roles y asignación | Panel Angular y backend operativos | El acceso de agentes depende de permisos y asignación. |
| Plantillas, respuestas rápidas y acciones masivas | Operación desde conversación y bandeja | Plantillas sujetas a aprobación y reglas de Meta; la ventana de 24 horas aplica. |
| Respuestas rápidas por WABA o compartidas | Selector de alcance y filtro administrativo | Solo aparecen las específicas de la WABA del chat y las compartidas. Flows siempre son de su WABA. |
| WhatsApp Flows | Diseñador, biblioteca, publicación y envío desde conversación | Requiere cuenta Meta elegible y Flow publicado; no todos los componentes/endpoints de Meta son compatibles. |
| Llamadas entrantes/salientes | Servicio Calls, TURN y panel de llamada para administrador/agente | Requiere Calling habilitado, número/país elegible, Call Service, TURN, navegador activo y permisos. No incluye grabación ni transcripción. |
| Métricas, leads, campañas y exportación | Paneles por número y operación | Mostrar alcance por línea donde corresponda; las campañas requieren consentimiento/plantillas. |
| IA de respuestas | Modos y controles existentes | Presentar según flags, proveedor y límites configurados. RAG no debe anunciarse como disponible: el trabajo actual está sin integrar en `main` y no está validado para producción. |
| Varias WABA por espacio | Hay soporte en código base para cuentas/números | No prometer disponibilidad general hasta terminar pruebas representativas con credenciales reales y revisar el despliegue. |

## Hallazgos prioritarios

| Prioridad | Hueco | Evidencia | Solución única propuesta |
|---|---|---|---|
| P0 | La portada no prueba visualmente la operación actual. | `landing/index.ejs` usa un mock genérico; la app ya tiene conversación, contexto de número, Flows y llamadas. | Sustituir el mock por una captura de producto sanitizada y legible en móvil, con una conversación y su contexto operativo. |
| P0 | No hay fuente pública de cambios. | `scripts/build-landing.ts` genera páginas estáticas y no existe una ruta de novedades. | Agregar `/novedades` a la landing y una fuente estructurada única de releases; generar su HTML junto con el sitio. |
| P0 | El número de versión no cambia por sí solo. | Fallback desde `package.json` (hoy `1.0.0`); `APP_VERSION` puede prevalecer. | Adoptar SemVer: `2.0.0` solo al aprobar el lanzamiento y actualizar versión + release note en el mismo cambio. Después, usar patch/minor según impacto; no bump automático por cada push. |
| P1 | Agentes no pueden dar versión a soporte fácilmente. | El dato se presenta en la pantalla administrativa Sistema, no en el shell común. | Añadir versión y commit al JSON existente `/panel/shell` y mostrar `vX.Y.Z` en el pie común del panel, con enlace a `/novedades`; no crear endpoint adicional. |
| P1 | El historial puede confundir disponibilidad general con función configurada. | Meta, permisos, plan, flags y servicios externos condicionan llamadas, IA, Flows y WABA. | Etiquetar cada novedad: «Disponible», «Requiere configuración» o «En desarrollo», y nombrar su dependencia junto a la capacidad. |
| P1 | El cliente puede ver información vieja aunque se actualice el panel. | La landing es HTML estático y se despliega aparte de Railway. | Verificar Pages para construir con `npm run landing:build` y publicar `landing/`; incluir la generación en CI para que el HTML no quede desfasado. |
| P2 | La palabra «2.0» podría interpretarse como otra app o una garantía de funciones. | El paquete aún marca `1.0.0`; varios recursos requieren activación por cuenta. | Usar «Margarita 2.0» como nombre editorial del lanzamiento y reservar `2.0.0` para el corte aprobado, con lista explícita de qué cambió y sus condiciones. |

## Solución única recomendada

Presentar **Margarita 2.0** como un lanzamiento editorial que actualiza la portada existente y abre una página permanente de **Novedades**. No rehacer precios ni inventar una segunda aplicación.

1. **Portada:** conservar precios, FAQ, CTA y arquitectura actual. Cambiar el hero para explicar el resultado completo: el equipo atiende mensajes en contexto, usa respuestas/Flows y puede recibir o iniciar llamadas cuando su cuenta está configurada. Usar una captura auténtica, sanitizada y con anotación breve del contexto número/WABA. Mostrar como máximo tres grupos: atención de equipo; mensajes y Flows; llamadas e IA asistida. Cada uno debe indicar disponibilidad/configuración.
2. **Novedades:** crear `/novedades`, con la nota de lanzamiento 2.0 arriba y el historial en orden cronológico. Cada entrada tendrá versión, fecha, cambio visible para el usuario, ruta donde encontrarlo y condición de disponibilidad. No publicar errores internos, credenciales, nombres de clientes ni promesas futuras como funciones actuales.
3. **Una fuente de releases:** mantener las entradas estructuradas en `src/content/releases.ts`; renderizar desde ahí la página EJS/HTML estática. La interfaz Angular solo enlaza a `/novedades`, evitando duplicar el copy completo.
4. **Versión en el panel:** extender el endpoint existente `/panel/shell` con `version` y `commit`, que ya se calculan en `appConfig`. Mostrar `vX.Y.Z` en el pie del shell para admin y agente, junto con «Ver novedades». Mantener el detalle del commit para soporte; el usuario final no necesita interpretarlo.
5. **Corte de versión:** no asignar `2.0.0` a esta propuesta hasta aprobar el contenido, revisar qué entra realmente y confirmar que el despliegue lo sirve. `APP_VERSION` debe coincidir con `package.json` o quitarse como override permanente para que no contradiga el dato del build.
6. **Publicación:** agregar `npm run landing:build` a la verificación de CI; confirmar el build command y output de Cloudflare Pages. Railway y Pages publican por separado, así que un despliegue de la app no basta para actualizar `/novedades`.

### Dirección visual propuesta

- Editorial-operativa, alineada con el panel Margarita: verde profundo, crema, blanco cálido y ámbar; serif de marca en titulares y sans clara para detalles.
- La captura real del producto es la pieza distintiva; evitar mockups genéricos, gradientes decorativos y una cuadrícula de tarjetas idénticas.
- Una secuencia horizontal tipo bitácora para el historial en escritorio, que pasa a lista vertical en móvil. La página de novedades responde «qué cambió», «dónde lo encuentro» y «qué debo activar».
- Mantener el sistema actual de precios. Sin animación de scroll; transiciones cortas solo para abrir/cerrar detalle, respetando `prefers-reduced-motion`.

## Skills encontradas

| Skill | Uso recomendado | Fuente y popularidad consultada |
|---|---|---|
| `design-taste-frontend` de Leonxlnx | Principal para la landing: art direction, composición orientada a producto, uso de pantallas reales y comprobación móvil. | 870,851 instalaciones según el directorio consultado. Instalación: `npx skills@latest add Leonxlnx/taste-skill --skill design-taste-frontend`. |
| `frontend-design` de Anthropic | Ya está disponible en el entorno; definir una dirección visual específica y mantener el estilo existente. | Aproximadamente 1.2 M instalaciones en skills.sh. |
| `web-design-guidelines` de Vercel | Revisión final de accesibilidad, interacción, navegación y estados. | Aproximadamente 950 K instalaciones; repositorio `vercel-labs/agent-skills`. Instalación: `npx skills@latest add https://github.com/vercel-labs/agent-skills --skill web-design-guidelines`. |

Recomendación: usar la skill local `frontend-design` y añadir `design-taste-frontend` para la fase de landing; pasar `web-design-guidelines` al final. No instalar ninguna automáticamente durante esta simulación.

## Pendiente para implementación

- Aprobar nombre, versión de corte y contenido exacto del lanzamiento 2.0.
- Elegir o producir una captura del panel sin datos reales; si se usa demo, verificar que refleje la versión publicada.
- Confirmar qué capacidades multi-WABA y de IA estarán realmente habilitadas en la instalación que se presenta.
- Verificar el build de Cloudflare Pages y el flujo actual de Railway antes de anunciar fechas.
- Después de la implementación: revisar home, precios y novedades en 390, 768 y 1440 px; tema claro/oscuro cuando aplique; validar HTML generado, enlaces, contraste, reduced motion y que precio/alcance no cambien accidentalmente.
