import { Prisma, WebhookEventStatus } from "@prisma/client";

import { appConfig } from "../config/app.config";
import { logger } from "../config/logger";
import { prisma } from "../config/prisma";
import { MetaWebhookHandlerService } from "../services/meta-webhook-handler.service";
import { MetaWebhookTenantService } from "../services/meta-webhook-tenant.service";
import { MetaWebhookPayload } from "../types/meta-webhook";

type WebhookEventRecord = {
    id: string;
    workspaceId: string | null;
    businessAccountId: string | null;
    phoneNumberIds: string[];
    attempts: number;
    payload: unknown;
};

export const webhookWorkerState = {
    enabled: appConfig.webhookQueueEnabled,
    running: false,
    lastRunAt: null as Date | null,
    lastErrorAt: null as Date | null,
    processed: 0,
    failed: 0,
    schemaReady: true,
    missingSchema: null as string | null,
    pausedUntil: null as Date | null
};

const BATCH_SIZE = 10;
const STUCK_PROCESSING_MINUTES = 5;

/**
 * Detecta los errores de Prisma que significan "el esquema está atrasado":
 * falta una tabla (P2021) o una columna (P2022). En ese caso no tiene
 * sentido seguir consultando cada dos segundos.
 */
export function isMissingSchemaError(error: unknown): boolean {
    if (!error || typeof error !== "object") {
        return false;
    }

    const code = (error as { code?: unknown }).code;

    if (code === "P2021" || code === "P2022") {
        return true;
    }

    const message = error instanceof Error ? error.message : String(error);

    return (
        /(does not exist|no existe)/i.test(message) &&
        /(table|relation|column|tabla|columna)/i.test(message)
    );
}

function pauseForMissingSchema(error: unknown) {
    const message = error instanceof Error ? error.message : String(error);

    webhookWorkerState.schemaReady = false;
    webhookWorkerState.missingSchema = message;
    webhookWorkerState.pausedUntil = new Date(
        Date.now() + appConfig.webhookSchemaPauseMs
    );

    logger.error(
        { error: message },
        `La base de datos no tiene aplicadas las migraciones, así que el worker de webhooks queda en pausa ` +
            `${Math.round(appConfig.webhookSchemaPauseMs / 60000)} minuto(s). ` +
            "Corre `npx prisma migrate deploy` contra esta base: el worker se reactiva solo."
    );

    /**
     * La bitácora también vive en la base: si el esquema está a medias,
     * el registro puede fallar y no debe provocar otro error en cascada.
     */
    void prisma.log
        .create({
            data: {
                level: "ERROR",
                module: "WEBHOOK",
                action: "WEBHOOK_WORKER_SCHEMA_MISSING",
                message:
                    "El worker se detuvo porque faltan migraciones en la base de datos.",
                payload: JSON.parse(
                    JSON.stringify({ error: message })
                ) as Prisma.InputJsonValue
            }
        })
        .catch(() => undefined);
}

function markSchemaReady() {
    if (!webhookWorkerState.schemaReady) {
        logger.info(
            "El esquema de la base de datos ya está al día: el worker de webhooks se reactivó."
        );
    }

    webhookWorkerState.schemaReady = true;
    webhookWorkerState.missingSchema = null;
    webhookWorkerState.pausedUntil = null;
}

async function claimNextEvent(): Promise<WebhookEventRecord | null> {
    const candidate = await prisma.webhookEvent.findFirst({
        where: {
            status: WebhookEventStatus.PENDING,
            OR: [
                { workspaceId: null },
                { workspace: { webhookProcessingPausedAt: null } }
            ],
            nextAttemptAt: {
                lte: new Date()
            }
        },
        orderBy: {
            createdAt: "asc"
        },
        select: {
            id: true,
            workspaceId: true,
            businessAccountId: true,
            phoneNumberIds: true,
            attempts: true,
            payload: true
        }
    });

    if (!candidate) {
        return null;
    }

    // El updateMany condicional hace de candado: si otro proceso lo tomó
    // primero, este no lo vuelve a procesar.
    const claimed = await prisma.webhookEvent.updateMany({
        where: {
            id: candidate.id,
            status: WebhookEventStatus.PENDING
        },
        data: {
            status: WebhookEventStatus.PROCESSING,
            attempts: {
                increment: 1
            }
        }
    });

    if (claimed.count === 0) {
        return null;
    }

    return {
        id: candidate.id,
        workspaceId: candidate.workspaceId,
        businessAccountId: candidate.businessAccountId,
        phoneNumberIds: candidate.phoneNumberIds,
        attempts: candidate.attempts + 1,
        payload: candidate.payload
    };
}

async function resolveWorkspaceId(
    event: WebhookEventRecord,
    payload: MetaWebhookPayload
): Promise<string | null> {
    const resolution = await MetaWebhookTenantService.resolveEntries(payload);
    const entries = payload.entry || [];
    if (!entries.length || resolution.accepted.length !== entries.length) return null;
    const workspaceIds = new Set(resolution.accepted.map((item) => item.account.workspaceId));
    const businessAccountIds = new Set(resolution.accepted.map((item) => item.account.businessAccountId));
    const phoneNumberIds = [...new Set(resolution.accepted.flatMap((item) => item.phoneNumberIds))];
    if (workspaceIds.size !== 1) return null;

    const workspaceId = [...workspaceIds][0];
    const businessAccountId = businessAccountIds.size === 1 ? [...businessAccountIds][0] : null;
    if (event.workspaceId && event.workspaceId !== workspaceId) return null;
    if (event.businessAccountId && (!businessAccountId || event.businessAccountId !== businessAccountId)) return null;
    if (event.phoneNumberIds.length && event.phoneNumberIds.some((id) => !phoneNumberIds.includes(id))) return null;

    if (!event.workspaceId || !event.businessAccountId || !event.phoneNumberIds.length) {
        await prisma.webhookEvent.update({
            where: { id: event.id },
            data: {
                workspaceId,
                businessAccountId: event.businessAccountId || businessAccountId,
                phoneNumberIds,
                phoneNumberId: phoneNumberIds[0] || null
            }
        });
    }
    return workspaceId;
}

async function processEvent(event: WebhookEventRecord) {
    const payload = event.payload as MetaWebhookPayload;

    try {
        const workspaceId = await resolveWorkspaceId(event, payload);
        if (!workspaceId) {
            throw new Error("La unidad de webhook no tiene una relación WABA/workspace válida; se omite su procesamiento.");
        }

        const workspace = await prisma.workspace.findUnique({
            where: { id: workspaceId },
            select: { webhookProcessingPausedAt: true }
        });
        if (workspace?.webhookProcessingPausedAt) {
            await prisma.webhookEvent.update({
                where: { id: event.id },
                data: {
                    status: WebhookEventStatus.PENDING,
                    nextAttemptAt: new Date(Date.now() + 30_000),
                    lastError: "Procesamiento pausado temporalmente para mantenimiento."
                }
            });
            return;
        }

        await MetaWebhookHandlerService.handleIncomingPayload(payload);

        await prisma.webhookEvent.update({
            where: {
                id: event.id
            },
            data: {
                status: WebhookEventStatus.PROCESSED,
                processedAt: new Date(),
                lastError: null
            }
        });

        webhookWorkerState.processed++;
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Error desconocido";

        webhookWorkerState.lastErrorAt = new Date();

        /**
         * Si lo que falla es el esquema, no es un problema del evento:
         * se pausa el worker y el evento vuelve a la cola para cuando la
         * base esté migrada.
         */
        if (isMissingSchemaError(error)) {
            pauseForMissingSchema(error);

            await prisma.webhookEvent
                .update({
                    where: {
                        id: event.id
                    },
                    data: {
                        status: WebhookEventStatus.PENDING,
                        lastError: message,
                        nextAttemptAt: new Date(
                            Date.now() + appConfig.webhookSchemaPauseMs
                        )
                    }
                })
                .catch(() => undefined);

            return;
        }

        const exhausted = event.attempts >= appConfig.webhookMaxAttempts;

        if (exhausted) {
            webhookWorkerState.failed++;

            await prisma.webhookEvent.update({
                where: {
                    id: event.id
                },
                data: {
                    status: WebhookEventStatus.FAILED,
                    lastError: message
                }
            });

            logger.error(
                {
                    webhookEventId: event.id,
                    attempts: event.attempts,
                    error: message
                },
                "Evento de webhook agotó sus reintentos"
            );

            // Queda en la bitácora y, si hay ALERT_WEBHOOK_URL configurado,
            // dispara el aviso externo.
            await MetaWebhookHandlerService.logProcessorFailure({
                webhookEventId: event.id,
                workspaceId: event.workspaceId,
                attempts: event.attempts,
                error: message
            });

            return;
        }

        const delayMs = Math.min(2 ** event.attempts * 1000, 5 * 60 * 1000);

        await prisma.webhookEvent.update({
            where: {
                id: event.id
            },
            data: {
                status: WebhookEventStatus.PENDING,
                lastError: message,
                nextAttemptAt: new Date(Date.now() + delayMs)
            }
        });

        logger.warn(
            {
                webhookEventId: event.id,
                attempts: event.attempts,
                retryInMs: delayMs,
                error: message
            },
            "Evento de webhook reprogramado para reintento"
        );
    }
}

// Devuelve a la cola los eventos que quedaron en PROCESSING porque el
// proceso se cayó a mitad del trabajo.
async function reclaimStuckEvents() {
    const cutoff = new Date(Date.now() - STUCK_PROCESSING_MINUTES * 60 * 1000);

    const reclaimed = await prisma.webhookEvent.updateMany({
        where: {
            status: WebhookEventStatus.PROCESSING,
            updatedAt: {
                lt: cutoff
            }
        },
        data: {
            status: WebhookEventStatus.PENDING,
            nextAttemptAt: new Date(),
            lastError: "Reprogramado tras una interrupción del proceso."
        }
    });

    if (reclaimed.count > 0) {
        logger.warn(
            { count: reclaimed.count },
            "Eventos de webhook en PROCESSING devueltos a la cola"
        );
    }
}

async function tick() {
    if (webhookWorkerState.running) {
        return;
    }

    /**
     * Si el esquema está atrasado, se espera antes de volver a consultar
     * para no inundar los logs de la base ni los del servicio.
     */
    if (
        webhookWorkerState.pausedUntil &&
        Date.now() < webhookWorkerState.pausedUntil.getTime()
    ) {
        return;
    }

    webhookWorkerState.running = true;

    try {
        await reclaimStuckEvents();

        for (let index = 0; index < BATCH_SIZE; index++) {
            const event = await claimNextEvent();

            if (!event) {
                break;
            }

            await processEvent(event);
        }

        markSchemaReady();
    } catch (error) {
        webhookWorkerState.lastErrorAt = new Date();

        if (isMissingSchemaError(error)) {
            pauseForMissingSchema(error);
        } else {
            logger.error({ error }, "Falló el ciclo del worker de webhooks");
        }
    } finally {
        webhookWorkerState.running = false;
        webhookWorkerState.lastRunAt = new Date();
    }
}

/**
 * Procesa la cola una sola vez, como lo haría un ciclo del worker.
 *
 * Sirve para las pruebas de integración: permiten verificar el camino
 * completo (endpoint → cola → worker → mensaje guardado) sin depender de
 * esperar a que corra un intervalo.
 */
export async function runWebhookWorkerOnce(): Promise<void> {
    await tick();
}

export function startWebhookWorker() {
    if (!appConfig.webhookQueueEnabled) {
        logger.warn(
            "Cola de webhooks deshabilitada por configuración (WEBHOOK_QUEUE_ENABLED=false)."
        );

        return null;
    }

    const timer = setInterval(() => {
        void tick();
    }, appConfig.webhookWorkerIntervalMs);

    void tick();

    logger.info(
        {
            intervalMs: appConfig.webhookWorkerIntervalMs,
            maxAttempts: appConfig.webhookMaxAttempts
        },
        "Worker de webhooks iniciado"
    );

    return timer;
}
