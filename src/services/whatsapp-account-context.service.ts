import { WhatsAppAccount } from "@prisma/client";

import { prisma } from "../config/prisma";

export function selectSingleActiveAccount<T>(accounts: readonly T[]): T {
    if (accounts.length === 0) {
        throw new Error("No hay cuenta de WhatsApp configurada.");
    }

    if (accounts.length > 1) {
        throw new Error("Selecciona la cuenta de WhatsApp para continuar.");
    }

    return accounts[0];
}

/**
 * Compatibilidad para operaciones antiguas que aún reciben solo workspaceId.
 * Mientras se migran a una selección explícita de WABA, se niega a escoger
 * credenciales arbitrarias cuando el workspace ya tiene más de una cuenta.
 */
export class WhatsAppAccountContextService {
    static async requireSingleActiveAccount(workspaceId: string): Promise<WhatsAppAccount> {
        const accounts = await prisma.whatsAppAccount.findMany({
            where: { workspaceId, isActive: true },
            orderBy: { createdAt: "asc" }
        });
        return selectSingleActiveAccount(accounts);
    }
}
