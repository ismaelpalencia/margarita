export type MetaWebhookPayload = {
    object?: string;
    entry?: MetaWebhookEntry[];
};

export type MetaWebhookEntry = {
    id?: string;
    changes?: MetaWebhookChange[];
};

export type MetaWebhookChange = {
    field?: string;
    value?: MetaWebhookValue | MetaWebhookTemplateStatusValue | MetaWebhookQualityValue | MetaWebhookCallingValue;
};

export type MetaWebhookCallingValue = {
    metadata?: { phone_number_id?: string; display_phone_number?: string };
    calls?: unknown[];
    statuses?: unknown[];
};

/** `message_template_status_update`: aviso a nivel de WABA. */
export type MetaWebhookTemplateStatusValue = {
    event?: string;
    reason?: unknown;
    message_template_id?: string;
    message_template_name?: string;
    message_template_language?: string;
};

/** `phone_number_quality_update`: aviso por número. */
export type MetaWebhookQualityValue = {
    event?: string;
    current_limit?: string;
    display_phone_number?: string;
    metadata?: {
        phone_number_id?: string;
    };
};

export type MetaWebhookValue = {
    messaging_product?: string;
    metadata?: {
        display_phone_number?: string;
        phone_number_id?: string;
    };
    contacts?: MetaWebhookContact[];
    messages?: MetaWebhookMessage[];
    /** Mensajes escritos desde la app de WhatsApp Business en Coexistence. */
    message_echoes?: MetaWebhookMessage[];
    statuses?: MetaWebhookStatus[];
};

export type MetaWebhookContact = {
    profile?: {
        name?: string;
    };
    wa_id?: string;
};

export type MetaWebhookMessage = {
    from?: string;
    to?: string;
    id?: string;
    timestamp?: string;
    type?: string;
    text?: {
        body?: string;
    };
    image?: {
        id?: string;
        mime_type?: string;
        sha256?: string;
        caption?: string;
    };
    video?: {
        id?: string;
        mime_type?: string;
        sha256?: string;
        caption?: string;
    };
    audio?: {
        id?: string;
        mime_type?: string;
        sha256?: string;
    };
    sticker?: {
        id?: string;
        mime_type?: string;
        sha256?: string;
        animated?: boolean;
    };
    document?: {
        id?: string;
        mime_type?: string;
        sha256?: string;
        filename?: string;
        caption?: string;
    };
    /** Tarjetas de contacto que la persona comparte desde WhatsApp. */
    contacts?: Array<{
        name?: {
            formatted_name?: string;
            first_name?: string;
            middle_name?: string;
            last_name?: string;
            prefix?: string;
            suffix?: string;
        };
        org?: { company?: string; department?: string; title?: string };
        phones?: Array<{ phone?: string; wa_id?: string; type?: string }>;
        emails?: Array<{ email?: string; type?: string }>;
        addresses?: Array<{
            street?: string;
            city?: string;
            state?: string;
            zip?: string;
            country?: string;
            country_code?: string;
            type?: string;
        }>;
        urls?: Array<{ url?: string; type?: string }>;
        birthday?: string;
    }>;
    /**
     * Respuesta a un botón o a una lista. Meta manda `type` (`button_reply` o
     * `list_reply`) y, dentro, el `id` de la opción elegida y su `title` —que es
     * lo que la persona vio en pantalla—.
     */
    interactive?: {
        type?: string;
        nfm_reply?: {
            name?: string;
            response_json?: string | Record<string, unknown>;
            body?: string;
        };
        button_reply?: {
            id?: string;
            title?: string;
        };
        list_reply?: {
            id?: string;
            title?: string;
            description?: string;
        };
    };
    /**
     * Botón de **plantilla**. Es un camino distinto del interactivo: cuando el
     * botón viene dentro de una plantilla aprobada, Meta manda
     * `type: "button"` con `text` y `payload` (el payload casi siempre repite
     * el texto, porque las plantillas solo definen el texto del botón).
     */
    button?: {
        text?: string;
        payload?: string;
    };
};

export type MetaWebhookStatus = {
    id?: string;
    status?: string;
    timestamp?: string;
    recipient_id?: string;
    errors?: unknown[];
};
