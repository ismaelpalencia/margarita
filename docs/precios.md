# Precios oficiales de Margarita

Fuente de verdad comercial vigente desde el 25 de noviembre de 2026. Los importes están en pesos mexicanos (MXN) y son **más IVA**. Si otra página o propuesta difiere, prevalece este documento hasta actualizar la publicación correspondiente.

## Planes

| Plan | Precio mensual | Equipo y números | Incluye |
| --- | ---: | --- | --- |
| **Autoservicio** | **$499 MXN + IVA** | 1 número; 2 usuarios en total | Funciones base; 300 respuestas de IA y 200 envíos individuales de plantillas al mes; sin campañas ni llamadas; onboarding autoguiado. |
| **Negocio** | **$1,990 MXN + IVA** | 1 número; hasta 6 usuarios en total (administrador incluido) | 2,000 respuestas de IA; 1,000 envíos individuales de plantillas; campañas hasta 1,000 destinatarios al mes; reportes operativos; 100 minutos de llamadas; onboarding de 2 horas. |
| **Pro** | **$4,900 MXN + IVA** | Hasta 5 números, incluso en varios WABA; hasta 16 usuarios en total (administrador incluido) | 8,000 respuestas de IA; 5,000 envíos individuales de plantillas; campañas hasta 5,000 destinatarios al mes; reportes avanzados; 500 minutos de llamadas; soporte prioritario y onboarding incluido. **RAG está en desarrollo y no está disponible todavía.** |

## Servicios adicionales

- **Implementación asistida:** desde **$20,000 MXN + IVA**. Incluye configuración de Meta y webhook, número, plantillas, capacitación y puesta en marcha.
- **White label:** desde **$50,000 MXN + IVA** de implementación y desde **$5,000 MXN + IVA al mes**.

Los importes “desde” son referencias iniciales; el precio final depende del alcance acordado.

## Consumos y exclusiones

- Meta cobra por separado el consumo de mensajes y llamadas.
- Cloudflare TURN se cobra por consumo.
- Las cuotas de IA, plantillas, campañas y llamadas son mensuales y compartidas por el workspace, incluidos administradores y agentes.
- El presupuesto de IA por plan es inicialmente el 10 % del precio mensual antes de IVA; Margarita detiene generación automática y sugerencias al agotarse el presupuesto o la cuota de respuestas, lo que ocurra primero.
- Los envíos individuales de plantillas no son campañas; cada cuota se mide por separado.
- Los destinatarios de campañas se reservan al iniciar el envío. Reintentar destinatarios fallidos vuelve a consumir cuota.
- Las llamadas incluidas son minutos de uso de Margarita; Meta y Cloudflare TURN pueden generar cargos externos.
- No se desactivan ni borran datos por exceder el nuevo máximo al bajar de plan. Para programar una baja, primero hay que reducir usuarios y números al límite nuevo.
- RAG/embeddings/documentos no se deben ofertar como disponibles hasta su implementación y validación.
- Los planes publicados no incluyen grabación ni transcripción de llamadas.
- Ningún plan incluye soporte 24/7 ni desarrollo a medida.

Stripe Billing es el proveedor elegido para checkout, renovación y portal de cliente. El webhook firmado de Margarita debe recibir `checkout.session.completed`, `checkout.session.expired`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid` e `invoice.payment_failed`. La configuración de Stripe Portal debe permitir actualización de tarjeta y cancelación, y deshabilitar cambios de plan directos. No se almacena tarjeta en Margarita.

No se ofrece actualmente descuento anual. Si se aprueba una promoción anual, debe indicar claramente el ahorro (por ejemplo, dos meses gratis o su equivalente), el plazo y las condiciones.

La prueba es de 14 días, requiere tarjeta y comienza después de conectar al menos un número. Al terminar, Stripe intenta cobrar el plan seleccionado; si no tiene método de pago, cancela la suscripción. El panel muestra un aviso seis días antes; no se envía correo desde Margarita. Se puede cancelar desde Stripe Customer Portal antes de la fecha de conversión. Ops debe provisionar primero el workspace y su administrador; el registro público aún no existe. Los importes de Stripe se configuran como precios mensuales en MXN más IVA y requieren Stripe Tax, registro fiscal y cálculo automático configurados antes de habilitar cobros reales.

La plantilla [`contrato-servicio.md`](contrato-servicio.md) contiene condiciones y precios de una oferta anterior. No la uses para contratar con estos precios sin una revisión contractual independiente; se conserva intacta por ser un documento legal.

## Criterios para actualizar precios

Este archivo gobierna los importes y el alcance comercial publicado. Al cambiar un precio o un plan, actualizar en el mismo bloque `src/content/pricing.ts`, `landing/` y cualquier propuesta o contenido comercial activo. No modificar contratos, avisos legales, precios pactados con clientes legacy ni sus condiciones por este cambio general.
