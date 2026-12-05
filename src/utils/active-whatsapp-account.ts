interface ActiveWhatsAppAccountRequest {
    query: { accountId?: unknown };
    activeNumber?: { whatsappAccountId: string } | null;
}

export function activeWhatsAppAccountId(req: ActiveWhatsAppAccountRequest): string | undefined {
    // El selector administrativo puede indicar otra WABA explícitamente.
    // Los servicios vuelven a validar que pertenezca al workspace.
    return typeof req.query.accountId === "string"
        ? req.query.accountId
        : req.activeNumber?.whatsappAccountId;
}
