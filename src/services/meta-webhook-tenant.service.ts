import { LogLevel, LogModule } from "@prisma/client";

import { prisma } from "../config/prisma";
import { MetaWebhookPayload } from "../types/meta-webhook";
import { LogService } from "./log.service";
import { resolveMetaWebhookEntries, RejectedWebhookEntry, WebhookEntryResolution } from "./meta-webhook-tenant-resolution";

/**
 * Resuelve la frontera tenant antes de encolar o reenviar eventos.
 * Meta puede agrupar varias entradas en un POST; cada entrada se trata como
 * una unidad independiente y nunca hereda el workspace de otra entrada.
 */
export class MetaWebhookTenantService {
    static async resolveEntries(payload: MetaWebhookPayload): Promise<WebhookEntryResolution> {
        const entries = payload.entry || [];
        const wabaIds = [...new Set(entries
            .map((entry) => entry.id?.trim())
            .filter((value): value is string => Boolean(value)))];
        const phoneIds = [...new Set(entries.flatMap((entry) => (entry.changes || [])
            .map((change) => {
                const value = change.value as { metadata?: { phone_number_id?: string } } | undefined;
                return value?.metadata?.phone_number_id?.trim();
            })
            .filter((value): value is string => Boolean(value))))];

        const [accounts, numbers] = await Promise.all([
            wabaIds.length
                ? prisma.whatsAppAccount.findMany({
                    where: { businessAccountId: { in: wabaIds } },
                    select: {
                        id: true,
                        businessAccountId: true,
                        workspaceId: true,
                        isActive: true,
                        workspace: { select: { status: true } }
                    }
                })
                : Promise.resolve([]),
            phoneIds.length
                ? prisma.whatsAppNumber.findMany({
                    where: { phoneNumberId: { in: phoneIds } },
                    select: {
                        phoneNumberId: true,
                        isActive: true,
                        whatsappAccount: {
                            select: {
                                id: true,
                                businessAccountId: true,
                                workspaceId: true,
                                isActive: true,
                                workspace: { select: { status: true } }
                            }
                        }
                    }
                })
                : Promise.resolve([])
        ]);

        return resolveMetaWebhookEntries(payload, accounts, numbers);
    }

    static async logRejectedEntries(entries: RejectedWebhookEntry[]): Promise<void> {
        await Promise.all(entries.map((entry) => LogService.create({
            ...(entry.workspaceId ? { workspaceId: entry.workspaceId } : {}),
            level: LogLevel.WARN,
            module: LogModule.WEBHOOK,
            action: "WEBHOOK_TENANT_ENTRY_REJECTED",
            message: "Se omitió una entrada del webhook porque no se pudo validar su relación WABA/teléfono.",
            payload: {
                businessAccountId: entry.businessAccountId,
                phoneNumberIds: entry.phoneNumberIds,
                fields: entry.fields,
                reason: entry.reason
            }
        }).catch(() => undefined)));
    }
}
