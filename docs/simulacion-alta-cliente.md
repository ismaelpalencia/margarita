# Simulación: una persona contrata Margarita

**Fecha:** 9 de diciembre de 2026  
**Alcance:** recorrido comercial y de puesta en marcha para la plataforma multi-tenant. No es una prueba de Meta ni una aprobación de salida a producción.

## Persona y objetivo

La persona dueña de un negocio recibe prospectos desde anuncios de Facebook. Los clientes escriben por WhatsApp con palabras como “COMPRA”. Quiere responder a tiempo y coordinar a una o más personas del equipo. No conoce términos como WABA, webhook, token, TURN o RAG.

## Recorrido simulado

| Paso | Qué hace la persona | Hueco observado | Solución elegida |
| --- | --- | --- | --- |
| Descubre Margarita | Entra desde un anuncio y quiere saber si sirve para ordenar sus prospectos | La portada describe funciones, pero la incorporación salta pronto a Cloud API y configuraciones | Abrir con el resultado operativo: reunir mensajes de anuncios y dar seguimiento desde el equipo; mostrar el precio y una invitación a conversar |
| Evalúa el costo | Compara planes y pregunta qué tiene que preparar | La página de alta pone requisitos técnicos al mismo nivel que tareas opcionales de IA y plantillas | Separar el mínimo para iniciar del trabajo posterior; conservar precios y cargos externos visibles |
| Solicita información | Escribe para preguntar cómo empezar | No debe necesitar entender la arquitectura ni traer IDs antes de hablar | El primer contacto solo pide giro, cantidad aproximada de agentes/números y si ya usa WhatsApp Business |
| Acepta el servicio | Necesita que el espacio de su negocio quede listo | “Una instalación por negocio” contradice el modelo de plataforma compartida y sugiere que tendrá que operar infraestructura | Crear un espacio de trabajo independiente dentro de la plataforma compartida; el cliente no administra Railway, PostgreSQL ni el webhook central |
| Conecta WhatsApp | Una persona autorizada de Meta participa para conectar el número | Pedir contraseña o mandar tokens por mensajería sería inseguro y confuso; la conexión actual aún requiere credenciales técnicas | Guiar al administrador en una sesión y capturar el acceso de integración solo en el formulario seguro de Margarita; nunca pedir la contraseña de Meta |
| Prepara la atención | Configura al equipo, respuestas y horarios | Exigir desde el primer día campañas, plantillas, IA y una base extensa crea trabajo innecesario | Empezar con recepción, respuesta manual y una prueba de extremo a extremo; incorporar plantillas, flujos o IA cuando el negocio los necesite |
| Sale a producción | Atiende sus primeros prospectos | La persona puede asumir que todo quedó listo aunque Meta tenga una revisión pendiente | Confirmar recepción, respuesta, acceso del equipo y responsabilidades; indicar explícitamente cualquier espera o aprobación de Meta |

## Qué aporta el cliente

- Nombre del negocio y un contacto administrador.
- Una persona con permisos administrativos en Meta disponible para autorizar la conexión.
- El número que quiere usar y acceso a ese teléfono durante la verificación.
- Nombres y correos del equipo que atenderá.
- Horarios y respuestas reales que el equipo puede compartir.
- Aprobación y evidencia de consentimiento antes de campañas o mensajes iniciados por el negocio.

Los identificadores y credenciales de integración se solicitan en el momento de conectar la cuenta, no para reservar una demo. Se capturan por una vía segura. El cliente nunca debe enviar contraseñas, PIN, App Secret ni tokens por WhatsApp o correo.

## Qué prepara Margarita

- Crea el workspace del negocio y su usuario administrador.
- Acompaña la autorización de Meta y conecta su WABA/número al webhook central.
- Sincroniza los números disponibles y comprueba que sus eventos queden asociados al workspace correcto.
- Ayuda a configurar usuarios, horarios y las respuestas iniciales.
- Ejecuta una prueba controlada de recepción y respuesta y explica cómo pedir soporte.

La conexión no equivale a aprobación de Meta. Verificación, límites, calidad, plantillas y disponibilidad de funciones dependen de Meta y de la cuenta del negocio.

## Fuera del primer arranque

No son prerequisitos para probar la bandeja: RAG, llamadas, campañas, carga masiva de conocimiento ni muchas plantillas. Se agregan después de la primera prueba si están disponibles para la cuenta, incluidos en el plan y aprobados por el negocio.

## Puertas antes de ofrecer el alta compartida

1. Restaurar una copia de la base actual en staging y reconocer los registros existentes como el workspace de Palencia sin perder referencias.
2. Probar dos workspaces con dos WABA de prueba, incluyendo webhooks mixtos, reintentos, errores y cuentas suspendidas.
3. Verificar que usuarios de un workspace no puedan leer/exportar datos del otro en rutas, medios, notificaciones, búsquedas ni Socket.IO.
4. Confirmar conexión Meta, sincronización de números, envío/recepción y recuperación desde respaldo.
5. Aprobar la experiencia de alta y el procedimiento para rotar o revocar credenciales.

Hasta completar estas puertas, la simulación es una propuesta de experiencia y la rama multi-tenant no debe considerarse validada para clientes reales.
