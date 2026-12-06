# Simulación de lanzamiento: Margarita 2.0

Fecha: 2026-12-06  
Base revisada: `main` (`4957af4`). Simulación estática; sin credenciales de Meta ni acceso al entorno productivo.

## Recorrido simulado

1. Una persona llega a la landing y busca entender qué hace diferente Margarita. Si solo ve una lista de módulos, sigue sin saber cómo cambia el trabajo diario.
2. La portada debe mostrar el flujo operativo real: conversación entrante, responsable, contexto del contacto y respuesta desde el equipo. Se conservarán precios y el orden actual de la página.
3. La persona abre novedades para separar funciones de uso diario de capacidades sujetas a configuración externa.
4. Revisa automatización/Flows; la página debe decir que Meta controla publicación/aprobación y que RAG documental no está implementado.
5. Un usuario ya autenticado busca saber qué versión corre su instalación. La versión y commit deben venir del servidor de esa instalación y mostrarse igual a agentes y administradores.
6. El usuario abre novedades desde el panel. El enlace debe llevar a la página estática sin sustituir navegación, sesión ni PWA.
7. En móvil, navegación, mock y lista de cambios deben leerse sin scroll horizontal; no se usarán animaciones que dificulten el movimiento reducido.

## Huecos y una solución

| Hueco detectado | Riesgo | Solución elegida |
| --- | --- | --- |
| “2.0” puede sonar a versión formal aunque el despliegue siga en 1.x | Desalineación entre landing y app | Página editorial “Margarita 2.0” como etapa de producto; etiqueta de la versión realmente desplegada obtenida en runtime. No cambiar SemVer automáticamente. |
| Llamadas y funciones Meta dependen de permisos, país, WABA y Call Service | Promesa comercial incorrecta | Presentar llamadas como capacidad configurable, sujeto a habilitación y servicio operativo. |
| Multi-WABA aún requiere validación con cuentas reales | Aislamiento incompleto | No anunciar disponibilidad general; mantenerlo como capacidad que requiere configuración y pruebas por instalación. |
| RAG con documentos no está en `main` | Publicidad de función inexistente | Excluir RAG de novedades; indicar que la IA existente tiene conocimiento e instrucciones configurables. |
| Versión solo visible en diagnóstico administrativo | El agente desconoce qué build está usando | Extender `/panel/shell` con `version` y `commit` públicos de build, no secretos, y mostrarlos en footer del shell común. |
| Copiar contenido en varios archivos produce anuncios contradictorios | Desactualización futura | Una fuente de novedades tipada para portada y página `/novedades`; registrar procedimiento en README y alcance. |

## Diseño propuesto

- Mantener identidad oficial de la landing: Inter, azul `#2B6CB0`, verde `#17865A`, amarillo `#FBBE1F`, tarjetas planas y radios 8–12 px.
- Portada: mejorar el mock existente como ilustración etiquetada, ajustar el mensaje al trabajo operativo y añadir un resumen breve de la etapa 2.0. No reutilizar capturas con datos personales.
- Novedades: página estática con cambios actuales, condiciones y enlace a guía/demo. No inventar changelog de fechas o releases pasados.
- Panel: mostrar versión/commit real en el footer compartido, con un enlace discreto a novedades.
- Mantener las plantillas EJS como fuente; generar HTML por `npm run landing:build`.

## Simulación de aceptación

- Visita `/`, precios siguen intactos y existe acceso a novedades.
- Visita `/novedades`, las capacidades están diferenciadas de dependencias externas y de funciones no terminadas.
- Carga `/panel/shell` como agente y administrador: mismo metadato de build, sin datos sensibles.
- El commit vacío/ausente se presenta correctamente; la landing también funciona sin JS.
- `landing:build` regenera los HTML y sitemap a partir de EJS.
- Revisión visual posterior: móvil 390 px y escritorio 1440 px, claro y oscuro en panel, foco teclado y `prefers-reduced-motion`.

## Límites de la simulación

No se validaron con navegador real los breakpoints ni producción, ni las credenciales/capacidades de Meta, Railway o Cloudflare. Se deben verificar al revisar el resultado y antes de anunciar disponibilidad externa.
