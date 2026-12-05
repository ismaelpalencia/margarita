import { LogLevel, LogModule } from "@prisma/client";

import { appConfig } from "../config/app.config";
import { prisma } from "../config/prisma";
import { decryptSecret } from "../utils/crypto";
import { resolveMetaVerifyToken } from "../utils/meta-webhook-verification";
import { LogService } from "./log.service";

type VerifyWebhookParams = {
    mode?: string;
    token?: string;
    challenge?: string;
};

export class WebhookService {
    static async verifyMetaWebhook(params: VerifyWebhookParams) {
        const { mode, token, challenge } = params;

        if (!mode || !token || !challenge) {
            await LogService.create({
                level: LogLevel.WARN,
                module: LogModule.WEBHOOK,
                action: "WEBHOOK_VERIFY_MISSING_PARAMS",
                message: "Meta intentó verificar el webhook sin parámetros completos.",
                payload: {
                    mode,
                    hasToken: Boolean(token),
                    hasChallenge: Boolean(challenge)
                }
            });

            throw new Error("Parámetros incompletos.");
        }

        if (mode !== "subscribe") {
            await LogService.create({
                level: LogLevel.WARN,
                module: LogModule.WEBHOOK,
                action: "WEBHOOK_VERIFY_INVALID_MODE",
                message: "Meta envió un modo inválido al verificar webhook.",
                payload: { mode }
            });

            throw new Error("Modo inválido.");
        }

        let accounts: Array<{ workspaceId: string; verifyToken: string }> = [];
        let resolution = resolveMetaVerifyToken(appConfig.metaVerifyToken, []);

        // La app de Meta tiene un verify token compartido. La consulta de
        // cuentas solo se usa como compatibilidad con instalaciones antiguas.
        if (resolution.source !== "environment") {
            accounts = await prisma.whatsAppAccount.findMany({
                select: { workspaceId: true, verifyToken: true }
            });
            resolution = resolveMetaVerifyToken(
                appConfig.metaVerifyToken,
                accounts.map((account) => decryptSecret(account.verifyToken))
            );
        }

        if (!resolution.token) {
            const ambiguous = resolution.source === "ambiguous";
            await LogService.create({
                level: ambiguous ? LogLevel.ERROR : LogLevel.WARN,
                module: LogModule.WEBHOOK,
                action: ambiguous ? "WEBHOOK_VERIFY_AMBIGUOUS_TOKEN" : "WEBHOOK_VERIFY_NO_TOKEN",
                message: ambiguous
                    ? "Las cuentas de WhatsApp tienen verify tokens distintos; configura META_VERIFY_TOKEN para el callback compartido."
                    : "No hay un verify token compartido configurado para verificar el webhook.",
                payload: { mode, accounts: accounts.length }
            });

            throw new Error(ambiguous
                ? "La configuración del webhook es ambigua. Configura META_VERIFY_TOKEN."
                : "No hay verify token configurado.");
        }

        const workspaceIds = [...new Set(accounts.map((account) => account.workspaceId))];
        const logWorkspace = workspaceIds.length === 1 ? { workspaceId: workspaceIds[0] } : {};

        if (token !== resolution.token) {
            await LogService.create({
                ...logWorkspace,
                level: LogLevel.WARN,
                module: LogModule.WEBHOOK,
                action: "WEBHOOK_VERIFY_INVALID_TOKEN",
                message: "Meta envió un verify token incorrecto.",
                payload: { mode }
            });

            throw new Error("Token inválido.");
        }

        await LogService.create({
            ...logWorkspace,
            level: LogLevel.INFO,
            module: LogModule.WEBHOOK,
            action: "WEBHOOK_VERIFY_SUCCESS",
            message: "Webhook de Meta verificado correctamente.",
            payload: {
                mode,
                tokenSource: resolution.source
            }
        });

        return challenge;
    }
}
