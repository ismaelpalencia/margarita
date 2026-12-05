import { LogLevel, LogModule, Prisma } from "@prisma/client";

import { appConfig } from "../config/app.config";
import { prisma } from "../config/prisma";
import { decryptSecret, encryptSecret, isEncrypted } from "../utils/crypto";
import { maskSecret } from "../utils/mask";
import { LogService } from "./log.service";
import { WhatsAppAccountContextService } from "./whatsapp-account-context.service";

type UpdateAccountInput = {
    displayName?: string;
    businessAccountId?: string;
    apiVersion?: string;
    accessToken?: string;
    verifyToken?: string;
};

/**
 * La cuenta de WhatsApp Business (la WABA): guarda las credenciales que
 * comparten todos los números, más el verify token del webhook.
 */
export class WhatsAppAccountService {
    /** Agrega una WABA al workspace sin alterar las ya conectadas. */
    static async createAccount(
        workspaceId: string,
        input: {
            displayName: string;
            businessAccountId: string;
            apiVersion?: string;
            accessToken: string;
            verifyToken: string;
        }
    ) {
        const duplicate = await prisma.whatsAppAccount.findUnique({
            where: { businessAccountId: input.businessAccountId }
        });
        if (duplicate) throw new Error("Esta WABA ya está conectada a un workspace.");

        const existingAccounts = await prisma.whatsAppAccount.findMany({
            select: { verifyToken: true }
        });
        const legacyTokens = [...new Set(existingAccounts.map(({ verifyToken }) => decryptSecret(verifyToken)))];
        if (!appConfig.metaVerifyToken && legacyTokens.length > 1) {
            throw new Error("Las WABA existentes tienen tokens de webhook distintos. Configura META_VERIFY_TOKEN antes de agregar otra cuenta.");
        }
        const expectedVerifyToken = appConfig.metaVerifyToken || legacyTokens[0];
        if (expectedVerifyToken && input.verifyToken !== expectedVerifyToken) {
            throw new Error("Usa el mismo verify token global configurado para la aplicación Meta.");
        }

        const account = await prisma.whatsAppAccount.create({
            data: {
                workspaceId,
                displayName: input.displayName,
                businessAccountId: input.businessAccountId,
                apiVersion: input.apiVersion || "v23.0",
                accessToken: encryptSecret(input.accessToken),
                verifyToken: encryptSecret(input.verifyToken)
            }
        });

        await LogService.create({
            workspaceId,
            level: LogLevel.INFO,
            module: LogModule.WHATSAPP_ACCOUNT,
            action: "WHATSAPP_ACCOUNT_CREATED",
            message: "Se configuró la cuenta de WhatsApp desde el panel.",
            payload: {
                businessAccountId: account.businessAccountId,
                apiVersion: account.apiVersion
            }
        });

        return {
            id: account.id
        };
    }

    static async getAccount(workspaceId: string, whatsappAccountId?: string) {
        const accountContext = whatsappAccountId
            ? await prisma.whatsAppAccount.findFirst({ where: { id: whatsappAccountId, workspaceId } })
            : await WhatsAppAccountContextService.requireSingleActiveAccount(workspaceId);
        if (!accountContext) throw new Error("No hay cuenta de WhatsApp configurada.");
        const account = await prisma.whatsAppAccount.findUnique({
            where: { id: accountContext.id },
            include: {
                numbers: { orderBy: { createdAt: "asc" } }
            }
        });

        if (!account) {
            throw new Error("No hay cuenta de WhatsApp configurada.");
        }

        const accessToken = decryptSecret(account.accessToken);
        const verifyToken = decryptSecret(account.verifyToken);

        const {
            accessToken: _omitAccess,
            verifyToken: _omitVerify,
            ...safe
        } = account;

        return {
            ...safe,
            maskedAccessToken: maskSecret(accessToken),
            maskedVerifyToken: maskSecret(verifyToken),
            accessTokenConfigured: Boolean(accessToken),
            verifyTokenConfigured: Boolean(verifyToken),
            /**
             * Se muestran en la interfaz para que el admin sepa si las
             * credenciales ya están cifradas en la base de datos.
              *
              * Se consulta la columna cruda a propósito: al leer por la
              * extensión de Prisma el token ya viene descifrado, así que
              * `isEncrypted` siempre diría que no lo está.
             */
            encryptedAtRest: await this.credentialsAreEncrypted(workspaceId, account.id)
        };
    }

    static async listAccounts(workspaceId: string) {
        const accounts = await prisma.whatsAppAccount.findMany({
            where: { workspaceId },
            include: { numbers: { orderBy: { createdAt: "asc" } } },
            orderBy: { createdAt: "asc" }
        });
        return Promise.all(accounts.map(async (account) => ({
            id: account.id,
            displayName: account.displayName,
            businessAccountId: account.businessAccountId,
            apiVersion: account.apiVersion,
            isActive: account.isActive,
            numbers: account.numbers,
            maskedAccessToken: maskSecret(decryptSecret(account.accessToken)),
            encryptedAtRest: await this.credentialsAreEncrypted(workspaceId, account.id)
        })));
    }

    static async setActive(workspaceId: string, whatsappAccountId: string, isActive: boolean) {
        const account = await prisma.whatsAppAccount.findFirst({
            where: { id: whatsappAccountId, workspaceId },
            select: { id: true, businessAccountId: true, isActive: true }
        });
        if (!account) throw new Error("La cuenta de WhatsApp seleccionada no está disponible.");
        if (account.isActive === isActive) return account;
        const updated = await prisma.whatsAppAccount.update({
            where: { id: account.id },
            data: { isActive }
        });
        await LogService.create({
            workspaceId,
            level: isActive ? LogLevel.INFO : LogLevel.WARN,
            module: LogModule.WHATSAPP_ACCOUNT,
            action: isActive ? "WHATSAPP_ACCOUNT_ENABLED" : "WHATSAPP_ACCOUNT_DISABLED",
            message: isActive ? "Se reactivó una cuenta de WhatsApp." : "Se desactivó una cuenta de WhatsApp.",
            payload: { businessAccountId: account.businessAccountId }
        });
        return { id: updated.id, isActive: updated.isActive };
    }

    /**
     * Revisa las columnas tal como están guardadas, sin pasar por el
     * descifrado transparente.
     */
    static async credentialsAreEncrypted(workspaceId: string, whatsappAccountId?: string): Promise<boolean> {
        try {
            const rows = whatsappAccountId
                ? await prisma.$queryRaw<Array<{ accessToken: string | null; verifyToken: string | null }>>`SELECT "accessToken", "verifyToken" FROM "WhatsAppAccount" WHERE "workspaceId" = ${workspaceId} AND "id" = ${whatsappAccountId} LIMIT 1`
                : await prisma.$queryRaw<Array<{ accessToken: string | null; verifyToken: string | null }>>`SELECT "accessToken", "verifyToken" FROM "WhatsAppAccount" WHERE "workspaceId" = ${workspaceId} LIMIT 1`;

            const account = rows[0];

            return Boolean(
                account &&
                    isEncrypted(account.accessToken) &&
                    isEncrypted(account.verifyToken)
            );
        } catch {
            return false;
        }
    }

    static async updateCredentials(
        workspaceId: string,
        input: UpdateAccountInput,
        whatsappAccountId?: string
    ) {
        const account = whatsappAccountId
            ? await prisma.whatsAppAccount.findFirst({ where: { id: whatsappAccountId, workspaceId } })
            : await WhatsAppAccountContextService.requireSingleActiveAccount(workspaceId);
        if (!account) throw new Error("La cuenta de WhatsApp seleccionada no está disponible.");
        if (input.verifyToken) {
            const accounts = await prisma.whatsAppAccount.findMany({
                select: { id: true, verifyToken: true }
            });
            const savedTokens = [...new Set(accounts.map(({ verifyToken }) => decryptSecret(verifyToken)))];
            if (!appConfig.metaVerifyToken && savedTokens.length > 1) {
                throw new Error("Las WABA existentes tienen tokens de webhook distintos. Configura META_VERIFY_TOKEN primero.");
            }
            const expectedVerifyToken = appConfig.metaVerifyToken || savedTokens[0] || decryptSecret(account.verifyToken);
            if (input.verifyToken !== expectedVerifyToken) {
                throw new Error("El verify token debe coincidir con META_VERIFY_TOKEN y con el resto de las cuentas conectadas.");
            }
        }

        const data: Prisma.WhatsAppAccountUpdateInput = {};
        const changedFields: string[] = [];

        if (input.displayName) {
            data.displayName = input.displayName;
            changedFields.push("displayName");
        }

        if (input.businessAccountId) {
            data.businessAccountId = input.businessAccountId;
            changedFields.push("businessAccountId");
        }

        if (input.apiVersion) {
            data.apiVersion = input.apiVersion;
            changedFields.push("apiVersion");
        }

        if (input.accessToken) {
            data.accessToken = encryptSecret(input.accessToken);
            changedFields.push("accessToken");
        }

        if (input.verifyToken) {
            data.verifyToken = encryptSecret(input.verifyToken);
            changedFields.push("verifyToken");
        }

        if (changedFields.length === 0) {
            throw new Error("No hay cambios por guardar.");
        }

        await prisma.whatsAppAccount.update({
            where: {
                id: account.id
            },
            data
        });

        await LogService.create({
            workspaceId,
            level: LogLevel.INFO,
            module: LogModule.WHATSAPP_ACCOUNT,
            action: "WHATSAPP_ACCOUNT_UPDATED",
            message: "Credenciales de WhatsApp actualizadas.",
            /**
             * Solo se registra qué campos cambiaron, nunca sus valores.
             */
            payload: {
                changedFields
            }
        });

        return {
            id: account.id,
            changedFields
        };
    }

    static async encryptStoredCredentials(workspaceId: string, whatsappAccountId?: string) {
        const account = whatsappAccountId
            ? await prisma.whatsAppAccount.findFirst({ where: { id: whatsappAccountId, workspaceId } })
            : await WhatsAppAccountContextService.requireSingleActiveAccount(workspaceId);
        if (!account) throw new Error("La cuenta de WhatsApp seleccionada no está disponible.");

        if (!appConfig.encryptionKey) {
            throw new Error(
                "Configura ENCRYPTION_KEY en las variables de entorno antes de cifrar."
            );
        }

        const data: { accessToken?: string; verifyToken?: string } = {};

        if (account.accessToken && !isEncrypted(account.accessToken)) {
            data.accessToken = encryptSecret(account.accessToken);
        }

        if (account.verifyToken && !isEncrypted(account.verifyToken)) {
            data.verifyToken = encryptSecret(account.verifyToken);
        }

        if (Object.keys(data).length === 0) {
            return {
                changed: false
            };
        }

        await prisma.whatsAppAccount.update({
            where: {
                id: account.id
            },
            data
        });

        await LogService.create({
            workspaceId,
            level: LogLevel.INFO,
            module: LogModule.WHATSAPP_ACCOUNT,
            action: "WHATSAPP_CREDENTIALS_ENCRYPTED",
            message: "Credenciales de WhatsApp cifradas en la base de datos.",
            payload: {
                fields: Object.keys(data)
            }
        });

        return {
            changed: true
        };
    }
}
