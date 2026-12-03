type JsonObject = Record<string, unknown>;

function objectValue(value: unknown): JsonObject | null {
    return value && typeof value === "object" && !Array.isArray(value)
        ? value as JsonObject
        : null;
}

/** Extrae la respuesta NFM guardada en el payload cifrado del mensaje. */
export function whatsappFlowResponseFromPayload(payload: unknown): JsonObject | null {
    const message = objectValue(payload);
    const interactive = objectValue(message?.interactive);
    if (interactive?.type !== "nfm_reply") return null;

    const reply = objectValue(interactive.nfm_reply);
    const response = reply?.response_json;
    if (typeof response === "string") {
        if (Buffer.byteLength(response, "utf8") > 32_768) return null;
        try {
            return objectValue(JSON.parse(response));
        } catch {
            return null;
        }
    }
    return objectValue(response);
}

/**
 * Meta entrega los campos del formulario dentro de un objeto JSON. Limita la
 * salida visible y aplana valores simples para evitar renderizar objetos crudos.
 */
export function formatWhatsAppFlowResponse(payload: unknown): Array<{ label: string; value: string }> {
    const response = whatsappFlowResponseFromPayload(payload);
    if (!response) return [];
    const values = objectValue(response.values) ?? response;
    const rows: Array<{ label: string; value: string }> = [];

    for (const [key, value] of Object.entries(values)) {
        if (rows.length >= 40) break;
        if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
            rows.push({ label: key.replace(/[_-]+/g, " "), value: String(value).slice(0, 2000) });
        } else if (Array.isArray(value) && value.every((item) => ["string", "number", "boolean"].includes(typeof item))) {
            rows.push({ label: key.replace(/[_-]+/g, " "), value: value.map(String).join(", ").slice(0, 2000) });
        }
    }

    return rows;
}
