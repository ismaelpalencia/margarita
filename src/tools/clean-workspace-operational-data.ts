import { CampaignStatus, MessageDirection, Prisma } from "@prisma/client";

import { prisma } from "../config/prisma";
import { deleteStoredMediaStrict } from "../services/media-storage.service";
import { deleteWorkspaceMedia } from "../services/media-storage.service";
import { parseWorkspaceCleanupSlug } from "./clean-workspace-operational-data-args";

type CleanupCounts = {
    workspaceId: string;
    messageReceipts: number;
    consentRecords: number;
    mediaFiles: number;
    leads: number;
    calls: number;
    campaigns: number;
    contacts: number;
    conversations: number;
    messages: number;
    logs: number;
    webhookEvents: number;
};

const SETTLE_OUTBOUND_MS = 26_000;

async function waitForInFlightEvents(workspaceId: string) {
    const deadline = Date.now() + 120_000;
    while (Date.now() < deadline) {
        const processing = await prisma.webhookEvent.count({
            where: { workspaceId, status: "PROCESSING" }
        });
        if (processing === 0) return;
        await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
    throw new Error("Hay webhooks en proceso tras dos minutos; no se borraron datos.");
}

async function main() {
    const slug = parseWorkspaceCleanupSlug(process.argv.slice(2));
    const workspace = await prisma.workspace.findUnique({
        where: { slug },
        select: { id: true, name: true, webhookProcessingPausedAt: true, webhookIgnoreMessagesBefore: true }
    });
    if (!workspace) throw new Error(`No existe el workspace '${slug}'.`);
    if (workspace.webhookProcessingPausedAt) {
        throw new Error("El workspace ya está pausado; revisa el mantenimiento anterior antes de continuar.");
    }
    const cleanupStartedAt = new Date();
    const previousIgnoreBefore = workspace.webhookIgnoreMessagesBefore;
    let cleanupCommitted = false;
    let campaignsBeforeMaintenance: Array<{ id: string; status: CampaignStatus }> = [];

    await prisma.workspace.update({
        where: { id: workspace.id },
        data: { webhookProcessingPausedAt: cleanupStartedAt }
    });

    try {
        campaignsBeforeMaintenance = await prisma.campaign.findMany({
            where: {
                workspaceId: workspace.id,
                status: { in: [CampaignStatus.RUNNING, CampaignStatus.READY, CampaignStatus.SCHEDULED] }
            },
            select: { id: true, status: true }
        });
        if (campaignsBeforeMaintenance.length) {
            await prisma.campaign.updateMany({
                where: { workspaceId: workspace.id, id: { in: campaignsBeforeMaintenance.map(({ id }) => id) } },
                data: { status: CampaignStatus.PAUSED }
            });
        }
        await waitForInFlightEvents(workspace.id);
        // Deja terminar peticiones de Meta que ya estaban en vuelo antes de la pausa.
        await new Promise((resolve) => setTimeout(resolve, SETTLE_OUTBOUND_MS));

        const messagesWithMedia = await prisma.message.findMany({
            where: { workspaceId: workspace.id, mediaPath: { not: null } },
            select: { mediaPath: true }
        });
        const mediaPaths = [...new Set(messagesWithMedia.flatMap((row) => row.mediaPath ? [row.mediaPath] : []))];

        // Primero se borran adjuntos con confirmación de R2; ante error, la base se conserva.
        for (const mediaPath of mediaPaths) await deleteStoredMediaStrict(mediaPath);

        // El corte temporal cubre reintentos antiguos cuyo WAMID nunca llegó a guardarse.
        await prisma.workspace.update({
            where: { id: workspace.id },
            data: { webhookIgnoreMessagesBefore: cleanupStartedAt }
        });

        const counts = await prisma.$transaction(async (tx) => {
            const consentRows = await tx.contact.findMany({
                where: {
                    workspaceId: workspace.id,
                    OR: [{ optInAt: { not: null } }, { optOutAt: { not: null } }]
                },
                select: {
                    workspaceId: true,
                    phoneHash: true,
                    optInAt: true,
                    optInSource: true,
                    optOutAt: true,
                    optOutSource: true
                }
            });
            const preservedConsent = consentRows.length
                ? await tx.contactConsentLedger.createMany({ data: consentRows, skipDuplicates: true })
                : { count: 0 };
            const inboundMessages = await tx.message.findMany({
                where: { workspaceId: workspace.id, direction: MessageDirection.IN, wamid: { not: null } },
                select: { wamid: true }
            });
            const receipts = inboundMessages.flatMap(({ wamid }) => wamid ? [{ workspaceId: workspace.id, wamid }] : []);
            const insertedReceipts = receipts.length
                ? await tx.deletedMessageReceipt.createMany({ data: receipts, skipDuplicates: true })
                : { count: 0 };

            // Quita primero entidades con referencias restrictivas o historial propio.
            await tx.complaint.deleteMany({ where: { workspaceId: workspace.id } });
            await tx.contactOutcome.deleteMany({ where: { workspaceId: workspace.id } });
            await tx.conversationFeedback.deleteMany({ where: { workspaceId: workspace.id } });
            const leads = await tx.lead.deleteMany({ where: { workspaceId: workspace.id } });
            await tx.guidedFlowRun.deleteMany({ where: { workspaceId: workspace.id } });
            await tx.aiSuggestionJob.deleteMany({ where: { workspaceId: workspace.id } });
            await tx.aiSuggestion.deleteMany({ where: { workspaceId: workspace.id } });
            const calls = await tx.call.deleteMany({ where: { workspaceId: workspace.id } });
            await tx.campaignRecipient.deleteMany({ where: { campaign: { workspaceId: workspace.id } } });
            const campaigns = await tx.campaign.deleteMany({ where: { workspaceId: workspace.id } });
            const messages = await tx.message.deleteMany({ where: { workspaceId: workspace.id } });
            const conversations = await tx.conversation.deleteMany({ where: { workspaceId: workspace.id } });
            const contacts = await tx.contact.deleteMany({ where: { workspaceId: workspace.id } });
            const logs = await tx.log.deleteMany({ where: { workspaceId: workspace.id } });
            const webhookEvents = await tx.webhookEvent.deleteMany({ where: { workspaceId: workspace.id } });
            await tx.aiUsage.deleteMany({ where: { workspaceId: workspace.id } });
            await tx.aiUsageMonthly.deleteMany({ where: { workspaceId: workspace.id } });
            await tx.planUsageMonthly.updateMany({
                where: { workspaceId: workspace.id },
                data: { templateMessageCount: 0, campaignRecipientCount: 0 }
            });

            return {
                workspaceId: workspace.id,
                messageReceipts: insertedReceipts.count,
                consentRecords: preservedConsent.count,
                mediaFiles: mediaPaths.length,
                leads: leads.count,
                calls: calls.count,
                campaigns: campaigns.count,
                contacts: contacts.count,
                conversations: conversations.count,
                messages: messages.count,
                logs: logs.count,
                webhookEvents: webhookEvents.count
            } satisfies CleanupCounts;
        }, { timeout: 120_000, maxWait: 10_000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
        cleanupCommitted = true;

        // Elimina archivos locales huérfanos del mismo workspace; R2 paths asociados ya se borraron arriba.
        deleteWorkspaceMedia(workspace.id);
        console.info(JSON.stringify({ result: "completed", slug, counts }, null, 2));
    } finally {
        if (!cleanupCommitted && campaignsBeforeMaintenance.length) {
            await Promise.all(campaignsBeforeMaintenance.map(({ id, status }) =>
                prisma.campaign.updateMany({
                    where: { id, workspaceId: workspace.id, status: CampaignStatus.PAUSED },
                    data: { status }
                }).catch(() => undefined)
            ));
        }
        await prisma.workspace.update({
            where: { id: workspace.id },
            data: {
                webhookProcessingPausedAt: null,
                webhookIgnoreMessagesBefore: cleanupCommitted ? cleanupStartedAt : previousIgnoreBefore
            }
        }).catch(() => undefined);
    }
}

main()
    .catch((error) => {
        console.error(error instanceof Error ? error.message : "Falló la limpieza operativa.");
        process.exitCode = 1;
    })
    .finally(async () => prisma.$disconnect());
