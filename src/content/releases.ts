/** Novedades públicas construidas únicamente con capacidades presentes en main. */
export const PRODUCT_RELEASE = {
    name: "Margarita 2.1",
    summary:
        "Más control para operar varias cuentas y números: conversaciones, respuestas rápidas, Flows y medios desde el mismo panel.",
    highlights: [
        {
            title: "Una bandeja para el equipo",
            description:
                "Consulta conversaciones, asigna responsables, usa etiquetas y conserva el contexto del contacto en el mismo panel."
        },
        {
            title: "Respuestas rápidas con opciones interactivas",
            description:
                "Prepara texto, botones, listas y accesos a WhatsApp Flows publicados. Asigna cada respuesta a una WABA o compártela entre cuentas."
        },
        {
            title: "Recursos organizados por WABA y número",
            description:
                "Identifica cada cuenta por su nombre, cambia de línea con contexto y usa respuestas rápidas y Flows asociados a la cuenta correcta."
        },
        {
            title: "Emojis y stickers en el chat",
            description:
                "Inserta emojis en el mensaje y envía stickers WebP estáticos desde la conversación; también puedes ver stickers recibidos."
        },
        {
            title: "Automatización con control del equipo",
            description:
                "Configura flujos guiados y asistencia de IA con límites, instrucciones y entrega a una persona."
        },
        {
            title: "Llamadas de WhatsApp configurables",
            description:
                "Administra llamadas entrantes y salientes cuando Meta, el país, los permisos y el servicio de llamadas de la instalación estén habilitados."
        },
        {
            title: "Contexto para cada número conectado",
            description:
                "Cambia el número operativo desde el panel y conserva el contexto de la cuenta al consultar conversaciones y recursos de WhatsApp."
        },
        {
            title: "Historial y seguimiento operativo",
            description:
                "Consulta actividad, contactos, reportes y herramientas de exportación disponibles para dar continuidad a la atención."
        }
    ],
    notes: [
        "Meta controla las aprobaciones, disponibilidad y cargos de mensajes, plantillas, Flows y llamadas.",
        "Las llamadas dependen de configuración y servicios externos activos; PWA cerrada no puede negociar audio WebRTC.",
        "La IA requiere configurar proveedor, límites y presupuesto. RAG con documentos, grabación y transcripción no están disponibles en esta versión."
    ]
} as const;
