import { LogLevel, LogModule } from "@prisma/client";

import { prisma } from "../config/prisma";
import { hasUsableSubscription } from "../utils/plan-entitlement";
import { effectiveLimit } from "./plan-catalog";
import { LogService } from "./log.service";

export type MetaPhoneNumberSnapshot = {
    id: string;
    display_phone_number: string;
    verified_name?: string | null;
    quality_rating?: string | null;
    status?: string | null;
    platform_type?: string | null;
    is_on_biz_app?: boolean | null;
};

export type WhatsAppNumberSyncResult = {
    added: number;
    updated: number;
    unchanged: number;
    deactivatedByMetaStatus: number;
    removedFromWaba: number;
};

export class WhatsAppNumberSyncConflictError extends Error {
    constructor() {
        super("Meta devolvió un número que ya está asociado a otra WABA de Margarita. No se aplicó ningún cambio.");
        this.name = "WhatsAppNumberSyncConflictError";
    }
}

export class WhatsAppNumberPlanLimitError extends Error {
    constructor(limit: number) {
        super(`El plan actual permite hasta ${limit} números activos. No se aplicó la sincronización.`);
        this.name = "WhatsAppNumberPlanLimitError";
    }
}

function normalizedSnapshot(rows: MetaPhoneNumberSnapshot[]): MetaPhoneNumberSnapshot[] {
    const seen = new Set<string>();
    return rows.map((row) => {
        if (!row || typeof row !== "object") throw new Error("Meta devolvió una lista incompleta o inválida. Margarita no modificó los números locales.");
        const id = typeof row.id === "string" ? row.id.trim() : "";
        const phone = typeof row.display_phone_number === "string" ? row.display_phone_number.trim() : "";
        if (!/^\d{5,30}$/.test(id) || !phone || seen.has(id)) {
            throw new Error("Meta devolvió una lista incompleta o inválida. Margarita no modificó los números locales.");
        }
        seen.add(id);
        return {
            id,
            display_phone_number: phone,
            verified_name: typeof row.verified_name === "string" ? row.verified_name.trim() : null,
            quality_rating: typeof row.quality_rating === "string" ? row.quality_rating : null,
            status: typeof row.status === "string" ? row.status.toUpperCase() : null
        };
    });
}

export class WhatsAppNumberSyncService {
    static async applySnapshot(
        workspaceId: string,
        whatsappAccountId: string,
        input: MetaPhoneNumberSnapshot[]
    ): Promise<WhatsAppNumberSyncResult> {
        const rows = normalizedSnapshot(input);
        const remoteIds = new Set(rows.map((row) => row.id));

        const result = await prisma.$transaction(async (tx) => {
            const account = await tx.whatsAppAccount.findFirst({
                where: { id: whatsappAccountId, workspaceId, isActive: true },
                select: { id: true }
            });
            if (!account) throw new Error("La WABA seleccionada no está disponible o está desactivada.");

            const subscription = await tx.workspaceSubscription.findUnique({
                where: { workspaceId }, select: { maxNumbers: true, pendingPlan: true, status: true, periodEndsAt: true, trialEndsAt: true, graceEndsAt: true }
            });
            if (subscription && subscription.status !== "PENDING_PAYMENT" && !hasUsableSubscription(subscription)) {
                throw new Error("La instalación no tiene un plan activo. Contacta al proveedor.");
            }
            const maxNumbers = subscription
                ? effectiveLimit(subscription.maxNumbers, subscription.pendingPlan, "maxNumbers")
                : null;
            if (maxNumbers !== null && rows.filter((row) => row.status === "CONNECTED").length > maxNumbers) {
                throw new WhatsAppNumberPlanLimitError(maxNumbers);
            }

            const currentNumbers = await tx.whatsAppNumber.findMany({
                where: { whatsappAccountId },
                select: { id: true, phoneNumberId: true, phoneNumber: true, displayName: true, status: true, qualityRating: true, isActive: true }
            });
            const currentByMetaId = new Map(currentNumbers.map((number) => [number.phoneNumberId, number]));

            if (rows.length) {
                const assignedElsewhere = await tx.whatsAppNumber.findFirst({
                    where: {
                        phoneNumberId: { in: rows.map((row) => row.id) },
                        whatsappAccountId: { not: whatsappAccountId }
                    },
                    select: { id: true }
                });
                if (assignedElsewhere) throw new WhatsAppNumberSyncConflictError();
            }

            let added = 0;
            let updated = 0;
            let deactivatedByMetaStatus = 0;
            let removedFromWaba = 0;

            for (const row of rows) {
                const current = currentByMetaId.get(row.id);
                const metaConnected = row.status === "CONNECTED";
                if (!current) {
                    await tx.whatsAppNumber.create({
                        data: {
                            whatsappAccountId,
                            phoneNumberId: row.id,
                            phoneNumber: row.display_phone_number,
                            displayName: row.verified_name || null,
                            status: row.status,
                            qualityRating: row.quality_rating,
                            isActive: metaConnected,
                            aiEnabled: false,
                            flowsEnabled: false,
                            guidedFlowsEnabled: false
                        }
                    });
                    added++;
                    continue;
                }

                const nextIsActive = current.isActive && metaConnected;
                const hasChanges = current.phoneNumber !== row.display_phone_number
                    || current.status !== row.status
                    || current.qualityRating !== row.quality_rating
                    || current.isActive !== nextIsActive;
                if (!hasChanges) continue;

                await tx.whatsAppNumber.update({
                    where: { id: current.id },
                    data: {
                        phoneNumber: row.display_phone_number,
                        status: row.status,
                        qualityRating: row.quality_rating,
                        isActive: nextIsActive
                    }
                });
                updated++;
                if (current.isActive && !nextIsActive) deactivatedByMetaStatus++;
            }

            const missing = currentNumbers.filter((number) => !remoteIds.has(number.phoneNumberId)
                && (number.isActive || number.status !== "REMOVED_FROM_WABA"));
            if (missing.length) {
                await tx.whatsAppNumber.updateMany({
                    where: { id: { in: missing.map((number) => number.id) } },
                    data: { isActive: false, status: "REMOVED_FROM_WABA" }
                });
                updated += missing.length;
                removedFromWaba = missing.length;
            }

            return {
                added,
                updated,
                unchanged: rows.length - added - (updated - removedFromWaba),
                deactivatedByMetaStatus,
                removedFromWaba
            };
        });

        await LogService.create({
            workspaceId,
            level: LogLevel.INFO,
            module: LogModule.WHATSAPP_ACCOUNT,
            action: "WHATSAPP_NUMBERS_SYNCED",
            message: "Se sincronizaron los números de una WABA con Meta.",
            payload: { whatsappAccountId, ...result }
        }).catch(() => undefined);

        return result;
    }
}
