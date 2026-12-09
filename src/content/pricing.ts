/** Precios públicos aprobados para Margarita. Importado por la landing y la home Express. */
export const PRODUCT_PRICING = {
    plans: [
        {
            name: "Autoservicio",
            monthly: 499,
            audience: "1–2 usuarios",
            numbers: "1 número",
            description: "Para empezar a ordenar la atención con una operación autoguiada.",
            onboarding: "Autoguiado",
            limits: {
                users: 2, numbers: 1, aiReplies: 300, individualTemplates: 200,
                campaignRecipients: 0, callMinutes: 0
            },
            features: [
                "Bandeja compartida y funciones base",
                "Contactos, etiquetas y hasta 200 envíos individuales de plantillas al mes",
                "Hasta 300 respuestas automáticas de IA al mes, con presupuesto de uso",
                "Sin campañas ni llamadas",
                "Onboarding autoguiado"
            ]
        },
        {
            name: "Negocio",
            monthly: 1990,
            audience: "3–5 agentes",
            numbers: "1 número",
            description: "Para equipos que necesitan seguimiento, automatización y coordinación.",
            onboarding: "2 horas",
            featured: true,
            limits: {
                users: 6, numbers: 1, aiReplies: 2_000, individualTemplates: 1_000,
                campaignRecipients: 1_000, callMinutes: 100
            },
            features: [
                "Hasta 6 usuarios en total y 1 número de WhatsApp",
                "Hasta 1,000 envíos individuales de plantillas al mes",
                "Campañas hasta 1,000 destinatarios al mes",
                "Hasta 2,000 respuestas automáticas de IA al mes",
                "Reportes operativos",
                "100 minutos de llamadas al mes; Meta cobra aparte",
                "Onboarding de 2 horas"
            ]
        },
        {
            name: "Pro",
            monthly: 4900,
            audience: "6–15 agentes",
            numbers: "Varios números",
            description: "Para operaciones con varios equipos o números y necesidades avanzadas.",
            onboarding: "Incluido",
            limits: {
                users: 16, numbers: 5, aiReplies: 8_000, individualTemplates: 5_000,
                campaignRecipients: 5_000, callMinutes: 500
            },
            features: [
                "Hasta 16 usuarios y 5 números activos, incluso en varios WABA",
                "Hasta 5,000 envíos individuales de plantillas al mes",
                "Campañas hasta 5,000 destinatarios al mes",
                "Hasta 8,000 respuestas automáticas de IA al mes",
                "500 minutos de llamadas al mes; Meta cobra aparte",
                "Reportes avanzados",
                "RAG aún no disponible",
                "Soporte prioritario",
                "Onboarding incluido"
            ]
        }
    ],
    assistedImplementation: {
        price: 20000,
        items: [
            "Configuración de Meta y webhook",
            "Alta del número y plantillas",
            "Capacitación y puesta en marcha"
        ]
    },
    whiteLabel: {
        setupFrom: 50000,
        monthlyFrom: 5000
    },
    cancellation: "Los planes se cotizan por mes; consulta condiciones de contratación.",
    notIncluded: [
        "Consumo de mensajes y llamadas de Meta, facturado por Meta.",
        "Consumo de Cloudflare TURN, facturado según uso.",
        "Consumo adicional de IA o bolsas de uso acordadas.",
        "Grabación y transcripción de llamadas.",
        "Soporte 24/7.",
        "Desarrollo a medida."
    ]
} as const;

export const money = (value: number) =>
    new Intl.NumberFormat("es-MX", { maximumFractionDigits: 0 }).format(value);
