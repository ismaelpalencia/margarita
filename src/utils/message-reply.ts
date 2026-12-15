import type { Prisma } from "@prisma/client";

export function replyToMessageIdFromPayload(payload: Prisma.JsonValue): string | null {
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return null;
    }

    const value = (payload as Record<string, unknown>).replyToMessageId;
    return typeof value === "string" ? value : null;
}
