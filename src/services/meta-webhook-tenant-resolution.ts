import { createHash } from "node:crypto";

import { MetaWebhookEntry, MetaWebhookPayload } from "../types/meta-webhook";

export type TenantAccount = {
    id: string;
    businessAccountId: string;
    workspaceId: string;
    isActive: boolean;
    workspace: { status: string };
};

export type TenantPhoneNumber = {
    phoneNumberId: string;
    isActive: boolean;
    whatsappAccount: TenantAccount;
};

export type ResolvedWebhookEntry = {
    entry: MetaWebhookEntry;
    account: TenantAccount;
    phoneNumberIds: string[];
    dedupeKey: string;
};

export type RejectedWebhookEntry = {
    businessAccountId: string | null;
    phoneNumberIds: string[];
    fields: string[];
    reason: string;
    workspaceId?: string;
};

export type WebhookEntryResolution = {
    accepted: ResolvedWebhookEntry[];
    rejected: RejectedWebhookEntry[];
};

function phoneNumberIdForEntry(entry: MetaWebhookEntry): string[] {
    return [...new Set((entry.changes || [])
        .map((change) => {
            const value = change.value as { metadata?: { phone_number_id?: string } } | undefined;
            return value?.metadata?.phone_number_id?.trim();
        })
        .filter((value): value is string => Boolean(value)))];
}

/**
 * Resuelve cada entrada Meta de forma independiente. No consulta la base ni
 * toma un tenant por defecto, por lo que también se puede probar aisladamente.
 */
export function resolveMetaWebhookEntries(
    payload: MetaWebhookPayload,
    accounts: TenantAccount[],
    numbers: TenantPhoneNumber[]
): WebhookEntryResolution {
    const accepted: ResolvedWebhookEntry[] = [];
    const rejected: RejectedWebhookEntry[] = [];
    const accountsByWaba = new Map(accounts.map((account) => [account.businessAccountId, account]));
    const numbersById = new Map(numbers.map((number) => [number.phoneNumberId, number]));

    for (const entry of payload.entry || []) {
        const phoneNumberIds = phoneNumberIdForEntry(entry);
        const fields = [...new Set((entry.changes || [])
            .map((change) => change.field?.trim())
            .filter((value): value is string => Boolean(value)))];
        const accountByWaba = entry.id ? accountsByWaba.get(entry.id) || null : null;
        const entryNumbers = phoneNumberIds.map((phoneNumberId) => numbersById.get(phoneNumberId)).filter((number) => number !== undefined);
        const numberAccounts = [...new Map(entryNumbers.map((number) => [number.whatsappAccount.id, number.whatsappAccount])).values()];
        const numberIdsFound = new Set(entryNumbers.map((number) => number.phoneNumberId));
        const candidateAccount = accountByWaba || (numberAccounts.length === 1 ? numberAccounts[0] : null);

        let reason = "";
        if (!candidateAccount) {
            reason = numberAccounts.length > 1
                ? "La entrada agrupa teléfonos de más de una WABA."
                : "No se pudo asociar la entrada con una WABA registrada.";
        } else if (entry.id && candidateAccount.businessAccountId !== entry.id) {
            reason = "El ID de WABA no coincide con los teléfonos de la entrada.";
        } else if (phoneNumberIds.some((phoneNumberId) => !numberIdsFound.has(phoneNumberId))) {
            reason = "La entrada contiene un phone_number_id que no está registrado.";
        } else if (numberAccounts.some((account) => account.id !== candidateAccount.id)) {
            reason = "Los teléfonos de la entrada pertenecen a cuentas distintas.";
        } else if (entryNumbers.some((number) => !number.isActive)) {
            reason = "La entrada contiene un teléfono desactivado.";
        } else if (!candidateAccount.isActive) {
            reason = "La cuenta de WhatsApp está desactivada.";
        } else if (candidateAccount.workspace.status !== "ACTIVE") {
            reason = "El espacio de trabajo está suspendido.";
        }

        if (reason || !candidateAccount) {
            rejected.push({
                businessAccountId: entry.id || candidateAccount?.businessAccountId || null,
                phoneNumberIds,
                fields,
                reason: reason || "Entrada sin WABA resoluble.",
                ...(candidateAccount ? { workspaceId: candidateAccount.workspaceId } : {})
            });
            continue;
        }

        // Los eventos de llamadas siguen su servicio propio; excluirlos evita
        // duplicar o almacenar su SDP en la cola de mensajes.
        const entryForIdempotency = {
            ...entry,
            changes: (entry.changes || []).filter((change) => change.field !== "calls")
        };
        const dedupeKey = createHash("sha256")
            .update(`${candidateAccount.businessAccountId}:${JSON.stringify(entryForIdempotency)}`)
            .digest("hex");
        accepted.push({ entry, account: candidateAccount, phoneNumberIds, dedupeKey });
    }

    return { accepted, rejected };
}
