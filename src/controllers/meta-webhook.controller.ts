import { Request, Response } from "express";
import { LogLevel, LogModule, Prisma } from "@prisma/client";

import { appConfig } from "../config/app.config";
import { logger } from "../config/logger";
import { prisma } from "../config/prisma";
import { LogService } from "../services/log.service";
import { WebhookService } from "../services/webhook.service";
import { MetaWebhookHandlerService } from "../services/meta-webhook-handler.service";
import { MetaWebhookTenantService } from "../services/meta-webhook-tenant.service";
import { webhookTelemetry } from "../services/webhook-telemetry.service";
import { MetaWebhookPayload } from "../types/meta-webhook";
import { verifyMetaSignature } from "../utils/webhook-signature";
import { forwardCallingWebhook, withoutCallChanges } from "../services/calls-webhook-forwarder";

let missingSecretWarningLogged = false;

export class MetaWebhookController {
    static async verify(req: Request, res: Response) {
        try {
            const challenge = await WebhookService.verifyMetaWebhook({
                mode:
                    typeof req.query["hub.mode"] === "string"
                        ? req.query["hub.mode"]
                        : undefined,
                token:
                    typeof req.query["hub.verify_token"] === "string"
                        ? req.query["hub.verify_token"]
                        : undefined,
                challenge:
                    typeof req.query["hub.challenge"] === "string"
                        ? req.query["hub.challenge"]
                        : undefined
            });

            return res.status(200).send(challenge);
        } catch (error) {
            /**
             * Meta solo ve un 403 y no hay forma de saber qué falló desde
             * afuera. Guardamos el motivo en la bitácora y en los logs del
             * servicio para que el diagnóstico sea inmediato.
             */
            logger.warn(
                {
                    reason:
                        error instanceof Error
                            ? error.message
                            : "Error desconocido",
                    hasVerifyToken: Boolean(req.query["hub.verify_token"]),
                    mode: req.query["hub.mode"]
                },
                "Verificación del webhook de Meta rechazada"
            );

            return res.sendStatus(403);
        }
    }

    static async receive(req: Request, res: Response) {
        webhookTelemetry.recordReceived();

        const signatureHeader = req.headers["x-hub-signature-256"];

        if (!appConfig.metaAppSecret) {
            /**
             * Sin META_APP_SECRET no podemos verificar el origen.
             * En producción rechazamos; en desarrollo avisamos y seguimos
             * para no romper las pruebas locales con ngrok.
             */
            if (!missingSecretWarningLogged) {
                missingSecretWarningLogged = true;

                await LogService.create({
                    level: LogLevel.WARN,
                    module: LogModule.WEBHOOK,
                    action: "WEBHOOK_SIGNATURE_SECRET_MISSING",
                    message:
                        "META_APP_SECRET no está configurado: la firma del webhook no se está validando.",
                    payload: {
                        env: appConfig.env
                    }
                });

                console.warn(
                    "[webhook] META_APP_SECRET no configurado: no se valida la firma X-Hub-Signature-256."
                );
            }

            if (appConfig.env === "production") {
                webhookTelemetry.recordRejected(
                    "Falta META_APP_SECRET y el entorno es producción."
                );

                return res.sendStatus(401);
            }
        } else {
            const signatureIsValid = verifyMetaSignature({
                rawBody: req.rawBody,
                signatureHeader,
                appSecret: appConfig.metaAppSecret
            });

            if (!signatureIsValid) {
                webhookTelemetry.recordRejected(
                    "La firma X-Hub-Signature-256 no es válida (¿META_APP_SECRET distinto al de Meta?)."
                );

                /**
                 * También al log del servicio, que es donde se mira
                 * cuando algo no llega: sin esto, un rechazo de firma
                 * solo quedaba en la bitácora del panel.
                 */
                logger.warn(
                    {
                        reason:
                            "La firma X-Hub-Signature-256 no coincide. Revisa que META_APP_SECRET sea el App Secret real de Meta (32 caracteres hexadecimales).",
                        hasSignature: Boolean(signatureHeader)
                    },
                    "Webhook de Meta rechazado por firma inválida"
                );

                await LogService.create({
                    level: LogLevel.WARN,
                    module: LogModule.WEBHOOK,
                    action: "WEBHOOK_SIGNATURE_INVALID",
                    message:
                        "Webhook rechazado: la firma X-Hub-Signature-256 no es válida.",
                    payload: {
                        hasSignature: Boolean(signatureHeader),
                        hasRawBody: Boolean(req.rawBody)
                    }
                });

                return res.sendStatus(401);
            }
        }

        const payload = req.body as MetaWebhookPayload;
        let resolution: Awaited<ReturnType<typeof MetaWebhookTenantService.resolveEntries>>;
        try {
            resolution = await MetaWebhookTenantService.resolveEntries(payload);
        } catch (error) {
            logger.error(
                { errorName: error instanceof Error ? error.name : "UnknownError" },
                "No se pudo resolver el workspace de una entrada de Meta"
            );
            return res.sendStatus(503);
        }
        if (resolution.rejected.length) {
            await MetaWebhookTenantService.logRejectedEntries(resolution.rejected);
            webhookTelemetry.recordRejected("Una o más entradas no coincidieron con una WABA y teléfono activos.");
        }
        if (!resolution.accepted.length) return res.sendStatus(200);

        const maintenancePaused = await prisma.workspace.findFirst({
            where: {
                id: { in: [...new Set(resolution.accepted.map((item) => item.account.workspaceId))] },
                webhookProcessingPausedAt: { not: null }
            },
            select: { id: true }
        });
        if (maintenancePaused) {
            // Meta reintentará cuando termine la ventana de mantenimiento.
            return res.sendStatus(503);
        }

        const resolvedPayload: MetaWebhookPayload = {
            object: payload.object,
            entry: resolution.accepted.map(({ entry }) => entry)
        };
        try {
            await forwardCallingWebhook(resolvedPayload, {
                serviceUrl: appConfig.calls.serviceUrl,
                internalSecret: appConfig.calls.internalSecret
            });
        } catch (error) {
            logger.error(
                { errorName: error instanceof Error ? error.name : "UnknownError" },
                "No se pudo aceptar un evento de llamadas; Meta debe reintentar el webhook"
            );
            return res.sendStatus(503);
        }
        const margaritaPayload = withoutCallChanges(resolvedPayload);
        if (!margaritaPayload.entry?.length) return res.sendStatus(200);

        /**
         * Con la cola activa, el webhook solo se guarda y se responde 200
         * de inmediato. El worker lo procesa con reintentos y backoff, así
         * que un fallo temporal ya no pierde el mensaje del cliente.
         */
        if (appConfig.webhookQueueEnabled) {
            try {
                const rows = resolution.accepted.flatMap((resolved) => {
                    const entryPayload = withoutCallChanges({ object: payload.object, entry: [resolved.entry] });
                    const entry = entryPayload.entry?.[0];
                    if (!entry) return [];
                    return [{
                        workspaceId: resolved.account.workspaceId,
                        businessAccountId: resolved.account.businessAccountId,
                        phoneNumberIds: resolved.phoneNumberIds,
                        phoneNumberId: resolved.phoneNumberIds[0] || null,
                        dedupeKey: resolved.dedupeKey,
                        payload: JSON.parse(JSON.stringify(entryPayload)) as Prisma.InputJsonValue
                    }];
                });

                if (rows.length) {
                    const inserted = await prisma.webhookEvent.createMany({ data: rows, skipDuplicates: true });
                    if (inserted.count) webhookTelemetry.recordEnqueued();
                }

                return res.sendStatus(200);
            } catch (error) {
                console.error("No se pudo encolar el webhook:", error);

                webhookTelemetry.recordRejected(
                    "No se pudo guardar el evento en la cola."
                );

                /**
                 * Si no pudimos guardar el evento, respondemos 500 para
                 * que Meta lo reintente: perderlo sería perder el mensaje.
                 */
                return res.sendStatus(500);
            }
        }

        /**
         * Modo directo (WEBHOOK_QUEUE_ENABLED=false), útil para depurar
         * en local. Se responde 200 incluso ante error para evitar
         * reintentos infinitos de Meta.
         */
        try {
            await MetaWebhookHandlerService.handleIncomingPayload(margaritaPayload);

            return res.sendStatus(200);
        } catch (error) {
            console.error("Error procesando webhook:", error);

            return res.sendStatus(200);
        }
    }
}
