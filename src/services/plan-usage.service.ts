import {
    CampaignStatus,
    Prisma
} from "@prisma/client";

import { prisma } from "../config/prisma";
import { hasUsableSubscription } from "../utils/plan-entitlement";

// The encryption extension wraps Prisma's delegates, so TS can't compare the
// extended app client with the base interactive transaction type directly.
type UsageTransaction = Prisma.TransactionClient;
type UsageKind = "templateMessageCount" | "campaignRecipientCount";
type Reservation = { workspaceId: string; year: number; month: number; kind: UsageKind; amount: number };

function monthKey(now: Date, timezone: string) {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone, year: "numeric", month: "2-digit"
    }).formatToParts(now);
    return {
        year: Number(parts.find((part) => part.type === "year")?.value),
        month: Number(parts.find((part) => part.type === "month")?.value)
    };
}

async function monthFor(
    workspaceId: string,
    now: Date,
    tx: UsageTransaction = prisma as unknown as UsageTransaction
) {
    const settings = await tx.workspaceSettings.findUnique({
        where: { workspaceId }, select: { timezone: true }
    });
    return monthKey(now, settings?.timezone || "America/Mexico_City");
}

async function ensureUsageRow(
    tx: UsageTransaction,
    workspaceId: string,
    year: number,
    month: number
) {
    await tx.planUsageMonthly.upsert({
        where: { workspaceId_year_month: { workspaceId, year, month } },
        create: { workspaceId, year, month },
        update: {}
    });
}

async function assertSubscription(workspaceId: string, tx: UsageTransaction) {
    const subscription = await tx.workspaceSubscription.findUnique({
        where: { workspaceId },
        select: {
            status: true, periodEndsAt: true, trialEndsAt: true, graceEndsAt: true,
            templateMessagesLimit: true, campaignRecipientsLimit: true, campaignsEnabled: true
        }
    });
    if (!hasUsableSubscription(subscription)) {
        throw new Error("La suscripción no está vigente. No se consumió la cuota.");
    }
    return subscription!;
}

export class PlanUsageService {
    static async currentMonthlyUsage(workspaceId: string, now = new Date()) {
        const { year, month } = await monthFor(workspaceId, now);
        const row = await prisma.planUsageMonthly.findUnique({
            where: { workspaceId_year_month: { workspaceId, year, month } },
            select: { templateMessageCount: true, campaignRecipientCount: true }
        });
        return {
            year,
            month,
            templateMessageCount: row?.templateMessageCount ?? 0,
            campaignRecipientCount: row?.campaignRecipientCount ?? 0
        };
    }

    static async reserveTemplateMessage(workspaceId: string, now = new Date()): Promise<Reservation> {
        const subscription = await assertSubscription(workspaceId, prisma as unknown as UsageTransaction);
        if (subscription.templateMessagesLimit <= 0) {
            throw new Error("El plan no incluye envíos individuales de plantillas.");
        }
        const { year, month } = await monthFor(workspaceId, now);
        await ensureUsageRow(prisma as unknown as UsageTransaction, workspaceId, year, month);
        const updated = await prisma.planUsageMonthly.updateMany({
            where: {
                workspaceId, year, month,
                templateMessageCount: { lte: subscription.templateMessagesLimit - 1 }
            },
            data: { templateMessageCount: { increment: 1 } }
        });
        if (!updated.count) {
            throw new Error("Alcanzaste el límite mensual de envíos de plantillas de tu plan.");
        }
        return { workspaceId, year, month, kind: "templateMessageCount", amount: 1 };
    }

    static async release(reservation: Reservation): Promise<void> {
        const whereCounter = reservation.kind === "templateMessageCount"
            ? { templateMessageCount: { gte: reservation.amount } }
            : { campaignRecipientCount: { gte: reservation.amount } };
        const dataCounter = reservation.kind === "templateMessageCount"
            ? { templateMessageCount: { decrement: reservation.amount } }
            : { campaignRecipientCount: { decrement: reservation.amount } };
        await prisma.planUsageMonthly.updateMany({
            where: {
                workspaceId: reservation.workspaceId,
                year: reservation.year,
                month: reservation.month,
                ...whereCounter
            },
            data: dataCounter
        });
    }

    /** Reserva todos los destinatarios de una campaña al arrancar, atómicamente. */
    static async reserveCampaignAndStart(params: {
        workspaceId: string;
        campaignId: string;
        recipients: number;
        startedAt: Date;
    }): Promise<void> {
        await prisma.$transaction(async (tx) => {
            const transaction = tx as unknown as UsageTransaction;
            const subscription = await assertSubscription(params.workspaceId, transaction);
            if (!subscription.campaignsEnabled || subscription.campaignRecipientsLimit <= 0) {
                throw new Error("Las campañas no están incluidas en el plan de esta instalación.");
            }
            const { year, month } = await monthFor(params.workspaceId, params.startedAt, transaction);
            await ensureUsageRow(transaction, params.workspaceId, year, month);
            const reserved = await tx.planUsageMonthly.updateMany({
                where: {
                    workspaceId: params.workspaceId, year, month,
                    campaignRecipientCount: {
                        lte: subscription.campaignRecipientsLimit - params.recipients
                    }
                },
                data: { campaignRecipientCount: { increment: params.recipients } }
            });
            if (!reserved.count) {
                throw new Error("La campaña supera los destinatarios disponibles este mes en tu plan.");
            }
            const started = await tx.campaign.updateMany({
                where: {
                    id: params.campaignId,
                    workspaceId: params.workspaceId,
                    status: { in: [CampaignStatus.DRAFT, CampaignStatus.READY, CampaignStatus.FAILED, CampaignStatus.PAUSED] }
                },
                data: { status: CampaignStatus.RUNNING, startedAt: params.startedAt, finishedAt: null }
            });
            if (!started.count) {
                throw new Error("La campaña ya cambió de estado. Actualiza la página antes de volver a enviarla.");
            }
        });
    }
}
