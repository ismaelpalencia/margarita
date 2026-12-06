/** Novedades públicas construidas únicamente con capacidades presentes en main. */
export const PRODUCT_RELEASE = {
    name: "Margarita 2.0",
    summary:
        "Una operación de WhatsApp más completa: el equipo comparte conversaciones, organiza el seguimiento y usa automatizaciones cuando las necesita.",
    highlights: [
        {
            title: "Una bandeja para el equipo",
            description:
                "Consulta conversaciones, asigna responsables, usa etiquetas y conserva el contexto del contacto en el mismo panel."
        },
        {
            title: "Respuestas rápidas con opciones interactivas",
            description:
                "Prepara texto, botones, listas y accesos a WhatsApp Flows publicados, según las reglas de Meta y la ventana de atención."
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
                "Cambia el número operativo desde el panel y consulta conversaciones y recursos disponibles para la instalación. La configuración multi-WABA requiere validación por negocio."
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
