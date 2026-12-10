import {
    CampaignRecipientStatus,
    ConversationOperationalStatus,
    ConversationSource,
    ConversationStatus,
    LogLevel,
    LogModule,
    MessageDirection,
    MediaScanStatus,
    MessageSource,
    MessageStatus,
    MessageType,
    OffHoursMode,
    Prisma
} from "@prisma/client";

import { prisma } from "../config/prisma";
import { appConfig } from "../config/app.config";
import { logger } from "../config/logger";
import {
    MetaWebhookMessage,
    MetaWebhookPayload,
    MetaWebhookQualityValue,
    MetaWebhookTemplateStatusValue,
    MetaWebhookValue,
    MetaWebhookStatus
} from "../types/meta-webhook";
import { contactPhoneFields, normalizePhone } from "../utils/phone";
import { describeMetaError } from "../utils/meta-error";
import { matchesOptOutKeyword } from "../utils/opt-out";
import { formatSharedContacts } from "../utils/shared-contact";
import { emitToWorkspaceAndUsers } from "../sockets";
import { AssignmentService } from "./assignment.service";
import { LogService } from "./log.service";
import { prefetchMedia } from "./media.service";
import { WhatsAppNumberService } from "./whatsapp-number.service";
import { AccountHealthService } from "./account-health.service";
import { InteractiveReplyService } from "./interactive-reply.service";
import { enqueueSuggestion } from "./ai/queue.service";
import { OffHoursService } from "./off-hours.service";
import { AgentAbsenceReplyService } from "./agent-absence-reply.service";
import { FlowService } from "./flow.service";
import { GuidedFlowService } from "./guided-flow.service";
import { AiWelcomeFlowService } from "./ai/welcome-flow.service";
import { AiKeywordFlowService } from "./ai/keyword-flow.service";
import { AiKnowledgeFlowService } from "./ai/knowledge-flow.service";
import { BadgeService } from "./badge.service";
import { PushService } from "./push.service";
import { LeadService } from "./lead.service";
import { ContactConsentLedgerService } from "./contact-consent-ledger.service";
import { extractEmail } from "../utils/lead";
import { isWithinBusinessHours, parseBusinessHours } from "../utils/business-hours";

function toPrismaJson(value: unknown): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

/**
 * Lo que se guarda de un mensaje entrante. Los tres últimos campos sólo
 * aparecen cuando la persona tocó un botón o eligió de una lista.
 */
type ParsedIncomingMessage = {
    type: MessageType;
    body: string;
    mediaId: string | null;
    mimeType: string | null;
    interactiveType?: string | null;
    replyId?: string | null;
    replyTitle?: string | null;
};

export class MetaWebhookHandlerService {
    // Se usa cuando un evento de la cola agotó sus reintentos.
    static async logProcessorFailure(params: {
        webhookEventId: string;
        workspaceId?: string | null;
        attempts: number;
        error: string;
    }) {
        await LogService.create({
            ...(params.workspaceId ? { workspaceId: params.workspaceId } : {}),
            level: LogLevel.ERROR,
            module: LogModule.WEBHOOK,
            action: "WEBHOOK_EVENT_FAILED",
            message:
                "Un evento de webhook agotó sus reintentos y no pudo procesarse.",
            payload: {
                webhookEventId: params.webhookEventId,
                attempts: params.attempts,
                error: params.error
            }
        });
    }

    static async handleIncomingPayload(payload: MetaWebhookPayload) {
        const entries = payload.entry || [];

        for (const entry of entries) {
            const changes = entry.changes || [];

            for (const change of changes) {
                /**
                 * Además de los mensajes, Meta avisa por aquí cuando una
                 * plantilla cambia de estado o cuando baja la calidad de
                 * un número. Son los avisos que antes había que ir a
                 * buscar al panel de Meta.
                 */
                if (change.field === "message_template_status_update") {
                    await AccountHealthService.handleTemplateStatus(
                        entry.id,
                        (change.value || {}) as MetaWebhookTemplateStatusValue
                    );

                    continue;
                }

                if (change.field === "phone_number_quality_update") {
                    await AccountHealthService.handleQualityUpdate(
                        (change.value || {}) as MetaWebhookQualityValue,
                        entry.id
                    );

                    continue;
                }

                if (change.field === "smb_message_echoes") {
                    await this.handleBusinessAppMessageEchoes(
                        entry.id,
                        (change.value || {}) as MetaWebhookValue
                    );
                    continue;
                }

                if (change.field !== "messages") {
                    continue;
                }

                const value = change.value as MetaWebhookValue | undefined;

                if (!value) {
                    continue;
                }

                const phoneNumberId = value.metadata?.phone_number_id;

                if (!phoneNumberId) {
                    await LogService.create({
                        level: LogLevel.WARN,
                        module: LogModule.WEBHOOK,
                        action: "WEBHOOK_MISSING_PHONE_NUMBER_ID",
                        message: "Webhook recibido sin phone_number_id.",
                        payload: value
                    });

                    continue;
                }

                /**
                 * El número es lo primero que se identifica: de él sale el
                 * workspace y también a qué hilo pertenece el mensaje.
                 */
                const number = await WhatsAppNumberService.getByPhoneNumberId(
                    phoneNumberId
                );

                if (!number) {
                    await LogService.create({
                        level: LogLevel.WARN,
                        module: LogModule.WEBHOOK,
                        action: "WEBHOOK_UNKNOWN_PHONE_NUMBER_ID",
                        message: "Webhook recibido para un phone_number_id no configurado.",
                        payload: {
                            phoneNumberId
                        }
                    });

                    continue;
                }

                if (entry.id && number.whatsappAccount.businessAccountId !== entry.id) {
                    await LogService.create({
                        workspaceId: number.whatsappAccount.workspaceId,
                        level: LogLevel.ERROR,
                        module: LogModule.WEBHOOK,
                        action: "WEBHOOK_WABA_NUMBER_MISMATCH",
                        message: "Meta envió mensajes cuya WABA no corresponde al número configurado.",
                        payload: {
                            entryBusinessAccountId: entry.id,
                            configuredBusinessAccountId: number.whatsappAccount.businessAccountId,
                            phoneNumberId
                        }
                    });
                    continue;
                }

                const contacts = value.contacts || [];
                const messages = value.messages || [];
                const statuses = value.statuses || [];
                const cleanupCutoff = messages.length
                    ? (await prisma.workspace.findUnique({
                          where: { id: number.whatsappAccount.workspaceId },
                          select: { webhookIgnoreMessagesBefore: true }
                      }))?.webhookIgnoreMessagesBefore ?? null
                    : null;

                for (const message of messages) {
                    await this.handleIncomingMessage({
                        workspaceId: number.whatsappAccount.workspaceId,
                        whatsappNumberId: number.id,
                        numberAiEnabled: number.aiEnabled,
                        numberFlowsEnabled: number.flowsEnabled,
                        numberGuidedFlowsEnabled: number.guidedFlowsEnabled,
                        message,
                        cleanupCutoff,
                        profileName: contacts.find(
                            (contact) => contact.wa_id === message.from
                        )?.profile?.name
                    });
                }

                for (const status of statuses) {
                    await this.handleStatusUpdate({
                        workspaceId: number.whatsappAccount.workspaceId,
                        status
                    });
                }
            }
        }
    }

    /** Guarda como salientes los mensajes enviados desde WhatsApp Business App.
     * No los trata como entrantes: no dispara IA, flows, bienvenida ni respuestas automáticas.
     */
    private static async handleBusinessAppMessageEchoes(
        businessAccountId: string | undefined,
        value: MetaWebhookValue
    ) {
        const phoneNumberId = value.metadata?.phone_number_id;
        if (!phoneNumberId) return;

        const number = await WhatsAppNumberService.getByPhoneNumberId(phoneNumberId);
        if (!number || (businessAccountId && number.whatsappAccount.businessAccountId !== businessAccountId)) return;
        const workspaceId = number.whatsappAccount.workspaceId;
        const cleanupCutoff = (await prisma.workspace.findUnique({
            where: { id: workspaceId },
            select: { webhookIgnoreMessagesBefore: true }
        }))?.webhookIgnoreMessagesBefore ?? null;

        for (const echo of value.message_echoes || []) {
            if (!echo.id || !echo.to) continue;
            if (cleanupCutoff && echo.timestamp) {
                const echoDate = new Date(Number(echo.timestamp) * 1000);
                if (!Number.isNaN(echoDate.getTime()) && echoDate < cleanupCutoff) continue;
            }
            const existing = await prisma.message.findUnique({ where: { wamid: echo.id }, select: { id: true } });
            if (existing) continue;

            const normalizedPhone = normalizePhone(echo.to);
            const phoneFields = contactPhoneFields(normalizedPhone);
            const consent = await prisma.contactConsentLedger.findUnique({
                where: { workspaceId_phoneHash: { workspaceId, phoneHash: phoneFields.phoneHash } },
                select: { optInAt: true, optInSource: true, optOutAt: true, optOutSource: true }
            });
            const contact = await prisma.contact.upsert({
                where: { workspaceId_phoneHash: { workspaceId, phoneHash: phoneFields.phoneHash } },
                update: { lastSeenAt: new Date(), isActive: true },
                create: {
                    workspaceId,
                    ...phoneFields,
                    lastSeenAt: new Date(),
                    isActive: true,
                    optInAt: consent?.optInAt || null,
                    optInSource: consent?.optInSource || null,
                    optOutAt: consent?.optOutAt || null,
                    optOutSource: consent?.optOutSource || null
                }
            });
            const conversation = await this.getOrCreateConversationForIncomingMessage({
                workspaceId,
                whatsappNumberId: number.id,
                contactId: contact.id
            });
            const parsed = this.parseIncomingMessage(echo);
            const messageDate = echo.timestamp ? new Date(Number(echo.timestamp) * 1000) : new Date();
            const savedMessage = await prisma.message.create({
                data: {
                    workspaceId,
                    conversationId: conversation.id,
                    direction: MessageDirection.OUT,
                    type: parsed.type,
                    status: MessageStatus.SENT,
                    source: MessageSource.WEBHOOK,
                    wamid: echo.id,
                    body: parsed.body,
                    mediaId: parsed.mediaId,
                    mimeType: parsed.mimeType,
                    mediaScanStatus: parsed.mediaId ? MediaScanStatus.PENDING : MediaScanStatus.NOT_REQUIRED,
                    metaPayload: toPrismaJson(echo),
                    webhookReceivedAt: new Date(),
                    createdAt: Number.isNaN(messageDate.getTime()) ? new Date() : messageDate
                }
            });
            await prisma.conversation.update({
                where: { id: conversation.id },
                data: { lastMessageAt: savedMessage.createdAt }
            });
            emitToWorkspaceAndUsers(workspaceId, [conversation.assignedUserId], "conversation:message", {
                conversationId: conversation.id,
                assignedUserId: conversation.assignedUserId,
                whatsappNumberId: number.id,
                contact: { id: contact.id, name: contact.customName || contact.profileName || contact.phone, phone: contact.phone },
                message: {
                    id: savedMessage.id,
                    wamid: savedMessage.wamid,
                    direction: savedMessage.direction,
                    type: savedMessage.type,
                    status: savedMessage.status,
                    source: savedMessage.source,
                    body: savedMessage.body,
                    createdAt: savedMessage.createdAt.toISOString()
                }
            });
            if (parsed.type === MessageType.IMAGE || parsed.type === MessageType.STICKER) void prefetchMedia(savedMessage);
        }
    }

    private static async handleIncomingMessage(params: {
        workspaceId: string;
        whatsappNumberId: string;
        numberAiEnabled: boolean;
        numberFlowsEnabled: boolean;
        numberGuidedFlowsEnabled: boolean;
        message: MetaWebhookMessage;
        cleanupCutoff: Date | null;
        profileName?: string;
    }) {
        const {
            workspaceId,
            whatsappNumberId,
            numberAiEnabled,
            numberFlowsEnabled,
            numberGuidedFlowsEnabled,
            message,
            cleanupCutoff,
            profileName
        } = params;

        if (!message.id || !message.from) {
            await LogService.create({
                workspaceId,
                level: LogLevel.WARN,
                module: LogModule.WEBHOOK,
                action: "WEBHOOK_INCOMING_MESSAGE_INVALID",
                message: "Mensaje entrante sin id o from.",
                payload: message
            });

            return;
        }

        if (cleanupCutoff && message.timestamp) {
            const sentAt = new Date(Number(message.timestamp) * 1000);
            if (!Number.isNaN(sentAt.getTime()) && sentAt < cleanupCutoff) {
                return;
            }
        }

        const wasDeleted = await prisma.deletedMessageReceipt.findUnique({
            where: {
                workspaceId_wamid: { workspaceId, wamid: message.id }
            },
            select: { id: true }
        });
        if (wasDeleted) {
            return;
        }

        const existingMessage = await prisma.message.findUnique({
            where: {
                wamid: message.id
            }
        });

        if (existingMessage) {
            return;
        }

        const normalizedPhone = normalizePhone(message.from);
        const phoneFields = contactPhoneFields(normalizedPhone);
        const consent = await prisma.contactConsentLedger.findUnique({
            where: {
                workspaceId_phoneHash: {
                    workspaceId,
                    phoneHash: phoneFields.phoneHash
                }
            },
            select: {
                optInAt: true,
                optInSource: true,
                optOutAt: true,
                optOutSource: true
            }
        });

        const contact = await prisma.contact.upsert({
            where: {
                workspaceId_phoneHash: {
                    workspaceId,
                    phoneHash: phoneFields.phoneHash
                }
            },
            update: {
                profileName: profileName || undefined,
                lastSeenAt: new Date(),
                isActive: true
            },
            create: {
                workspaceId,
                ...phoneFields,
                profileName: profileName || null,
                lastSeenAt: new Date(),
                isActive: true,
                optInAt: consent?.optInAt || null,
                optInSource: consent?.optInSource || null,
                optOutAt: consent?.optOutAt || null,
                optOutSource: consent?.optOutSource || null
            }
        });

        const conversation = await this.getOrCreateConversationForIncomingMessage({
            workspaceId,
            whatsappNumberId,
            contactId: contact.id
        });

        const messageDate = message.timestamp
            ? new Date(Number(message.timestamp) * 1000)
            : new Date();

        const parsed = this.parseIncomingMessage(message);

        const savedMessage = await prisma.message.create({
            data: {
                workspaceId,
                conversationId: conversation.id,
                direction: MessageDirection.IN,
                type: parsed.type,
                status: MessageStatus.DELIVERED,
                source: MessageSource.WEBHOOK,
                wamid: message.id,
                body: parsed.body,
                mediaId: parsed.mediaId,
                mimeType: parsed.mimeType,
                mediaScanStatus: parsed.mediaId ? MediaScanStatus.PENDING : MediaScanStatus.NOT_REQUIRED,
                interactiveType: parsed.interactiveType ?? null,
                replyId: parsed.replyId ?? null,
                replyTitle: parsed.replyTitle ?? null,
                metaPayload: toPrismaJson(message),
                webhookReceivedAt: new Date(),
                createdAt: messageDate
            }
        });

        /**
         * Aviso push para el agente asignado y los administradores. No se
         * espera: un fallo de notificaciones no debe retrasar el webhook.
         */
        void PushService.notifyIncomingMessage({
            workspaceId,
            whatsappNumberId,
            conversationId: conversation.id,
            contactName:
                contact.customName || contact.profileName || contact.phone,
            body: parsed.body || parsed.replyTitle || parsed.type,
            assignedUserId: conversation.assignedUserId
        }).catch((error) => {
            logger.warn(
                {
                    error: error instanceof Error ? error.message : String(error),
                    conversationId: conversation.id
                },
                "No se pudo enviar la notificación push."
            );
        });

        /**
         * La respuesta queda en la bitácora con su identificador y su texto.
         * El texto va en el payload (que se guarda cifrado); el mensaje del
         * registro no lo repite, para no dejar contenido en claro.
         */
        if (parsed.replyId) {
            await LogService.create({
                workspaceId,
                level: LogLevel.INFO,
                module: LogModule.MESSAGE,
                action: "INTERACTIVE_REPLY",
                message:
                    parsed.interactiveType === "list_reply"
                        ? "El cliente eligió una opción de una lista."
                        : "El cliente respondió con un botón.",
                payload: {
                    wamid: message.id,
                    messageId: savedMessage.id,
                    conversationId: conversation.id,
                    replyId: parsed.replyId,
                    replyTitle: parsed.replyTitle,
                    interactiveType: parsed.interactiveType
                }
            });

            /**
             * Y si hay una regla para esa respuesta, se aplica sola: registra
             * el resultado de gestión y, cuando corresponde, pausa la cuenta o
             * da de baja al contacto.
             */
            await InteractiveReplyService.apply({
                workspaceId,
                contactId: contact.id,
                conversationId: conversation.id,
                messageId: savedMessage.id,
                replyId: parsed.replyId,
                replyTitle: parsed.replyTitle
            });
        }

        /**
         * Fuera de horario: se decide aquí, antes de asignar y de encolar la
         * IA. Con businessHoursEnabled apagado (o sin horario configurado)
         * el camino es exactamente el de siempre.
         */
        const workspace = await prisma.workspace.findUnique({
            where: { id: workspaceId },
            select: {
                name: true,
                businessHoursEnabled: true,
                businessHours: true,
                offHoursMode: true,
                offHoursMessage: true,
                offHoursReplyIntervalHours: true,
                agentAbsenceReplyEnabled: true,
                agentAbsenceReplyManualEnabled: true,
                agentAbsenceReplyMessage: true,
                agentAbsenceReplyIntervalHours: true,
                flowsEnabled: true,
                leadsEnabled: true,
                aiMultilangLanguages: true
            }
        });

        const businessHours = workspace?.businessHoursEnabled
            ? parseBusinessHours(workspace.businessHours)
            : null;
        const offHours = businessHours
            ? !isWithinBusinessHours(businessHours, messageDate)
            : false;

        const updatedConversation = await prisma.conversation.update({
            where: {
                id: conversation.id
            },
            data: {
                status: ConversationStatus.OPEN,
                operationalStatus: conversation.assignedUserId
                    ? ConversationOperationalStatus.IN_PROGRESS
                    : ConversationOperationalStatus.UNASSIGNED,
                lastIncomingMessageAt: messageDate,
                lastMessageAt: messageDate,
                closedAt: null,
                /** Cada mensaje entrante suma uno al contador de no leídos. */
                unreadCount: {
                    increment: 1
                }
            }
        });

        let finalConversation = updatedConversation;

        /**
         * Fuera de horario no se asigna a nadie: la conversación queda en la
         * bandeja sin agente y se asigna cuando alguien la abre en la mañana.
         */
        if (!updatedConversation.assignedUserId && !offHours) {
            finalConversation = await AssignmentService.assignLeastBusyAgent({
                workspaceId,
                conversationId: updatedConversation.id
            });
        }

        const optedOut = await this.applyOptOutIfRequested({
            workspaceId,
            contactId: contact.id,
            alreadyOptedOutAt: contact.optOutAt,
            body: parsed.body
        });

        if (!optedOut) {
            let absenceReplySent = false;
            if (offHours) {
                /**
                 * Fuera de horario no se encola la IA normal: se responde
                 * según el modo configurado. Un fallo aquí no pierde el
                 * mensaje; el hilo queda en la bandeja para la mañana.
                 */
                let offHoursReplySent = false;
                try {
                    offHoursReplySent = await OffHoursService.handle({
                        workspace: {
                            id: workspaceId,
                            name: workspace?.name ?? "",
                            offHoursMode: workspace?.offHoursMode ?? OffHoursMode.TEXT_ONLY,
                            offHoursMessage: workspace?.offHoursMessage ?? null,
                            offHoursReplyIntervalHours:
                                workspace?.offHoursReplyIntervalHours ?? 12,
                            aiMultilangLanguages:
                                workspace?.aiMultilangLanguages ?? []
                        },
                        conversationId: conversation.id,
                        inboundMessageId: savedMessage.id,
                        text: (parsed.body || parsed.replyTitle || "").trim()
                    });
                } catch (error) {
                    logger.warn(
                        {
                            error:
                                error instanceof Error
                                    ? error.message
                                    : String(error),
                            conversationId: conversation.id
                        },
                        "No se pudo responder fuera de horario."
                    );
                }
                if (
                    !offHoursReplySent &&
                    (workspace?.agentAbsenceReplyManualEnabled || workspace?.agentAbsenceReplyEnabled)
                ) {
                    try {
                        const shouldReply = workspace?.agentAbsenceReplyManualEnabled ||
                            !(await AgentAbsenceReplyService.hasAvailableStaff(workspaceId, whatsappNumberId));
                        if (shouldReply) {
                            absenceReplySent = await AgentAbsenceReplyService.handle({
                                workspaceId,
                                conversationId: conversation.id,
                                inboundMessageId: savedMessage.id,
                                replyMessage: workspace.agentAbsenceReplyMessage,
                                intervalHours: workspace.agentAbsenceReplyIntervalHours
                            });
                        }
                    } catch (error) {
                        logger.warn(
                            {
                                error: error instanceof Error ? error.message : String(error),
                                conversationId: conversation.id
                            },
                            "No se pudo enviar la respuesta por ausencia de agentes."
                        );
                    }
                }
            } else {
                /**
                 * Flujos precargados: un flujo activo cuyo trigger aparece en
                 * el texto responde antes que la IA (y evita el doble envío).
                 * No aplica a respuestas de botón o lista.
                 */
                let flowTriggered = false;
                let guidedTriggered = false;
                let welcomeTriggered = false;
                let keywordFlowTriggered = false;
                let aiFlowActionRouted = false;

                const guidedInput = {
                    workspaceId,
                    conversationId: conversation.id,
                    text: (parsed.body || parsed.replyTitle || "").trim(),
                    messageId: savedMessage.id,
                    media: { type: parsed.type, mediaId: parsed.mediaId, mimeType: parsed.mimeType },
                    replyId: parsed.replyId ?? null,
                    replyTitle: parsed.replyTitle ?? null
                };

                /** Un flujo guiado ya iniciado conserva prioridad y contexto. */
                if (numberGuidedFlowsEnabled && parsed.interactiveType !== "nfm_reply") {
                    try {
                        guidedTriggered = await GuidedFlowService.handleIncoming({ ...guidedInput, allowStart: false });
                    } catch (error) {
                        logger.warn({ error: error instanceof Error ? error.message : String(error), conversationId: conversation.id }, "No se pudo continuar el flujo guiado activo.");
                    }
                }

                if (!guidedTriggered && parsed.interactiveType !== "nfm_reply" && !parsed.replyId) {
                    try {
                        keywordFlowTriggered = await AiKeywordFlowService.trySend({
                            workspaceId,
                            whatsappNumberId,
                            conversationId: conversation.id,
                            inboundMessageId: savedMessage.id,
                            text: (parsed.body || parsed.replyTitle || "").trim()
                        });
                    } catch (error) {
                        logger.warn(
                            { error: error instanceof Error ? error.message : String(error), conversationId: conversation.id },
                            "No se pudo ejecutar la regla de campaña; se detiene la respuesta automática para evitar una acción distinta."
                        );
                        keywordFlowTriggered = true;
                    }
                }

                if (
                    !guidedTriggered &&
                    !keywordFlowTriggered &&
                    parsed.interactiveType !== "nfm_reply" &&
                    !parsed.replyId
                ) {
                    try {
                        welcomeTriggered = await AiWelcomeFlowService.trySend({
                            workspaceId,
                            whatsappNumberId,
                            conversationId: conversation.id,
                            inboundMessageId: savedMessage.id,
                            text: (parsed.body || parsed.replyTitle || "").trim()
                        });
                    } catch (error) {
                        logger.warn(
                            {
                                error: error instanceof Error ? error.message : String(error),
                                conversationId: conversation.id
                            },
                            "No se pudo enviar el Flow de bienvenida; continúa la atención normal."
                        );
                    }
                }

                /** Una asociación FAQ→Flow explícita puede tomar la ruta antes de iniciar automatizaciones nuevas. */
                if (!guidedTriggered && !keywordFlowTriggered && !welcomeTriggered && numberAiEnabled && parsed.interactiveType !== "nfm_reply" && !parsed.replyId) {
                    try {
                        aiFlowActionRouted = await AiKnowledgeFlowService.hasMappedAction({
                            workspaceId,
                            whatsappNumberId,
                            text: guidedInput.text,
                            numberEnabled: numberAiEnabled
                        });
                    } catch (error) {
                        logger.warn({ error: error instanceof Error ? error.message : String(error), conversationId: conversation.id }, "No se pudo comprobar la acción de WhatsApp Flow asociada a la IA.");
                    }
                }

                /** Flujos guiados: secuencia determinista, sin IA. */
                if (!guidedTriggered && !keywordFlowTriggered && !welcomeTriggered && !aiFlowActionRouted && numberGuidedFlowsEnabled && parsed.interactiveType !== "nfm_reply") {
                try {
                    guidedTriggered = await GuidedFlowService.handleIncoming(guidedInput);
                } catch (error) {
                    logger.warn(
                        {
                            error:
                                error instanceof Error
                                    ? error.message
                                    : String(error),
                            conversationId: conversation.id
                        },
                        "No se pudo ejecutar el flujo guiado."
                    );
                }
                }

                if (
                    workspace?.flowsEnabled &&
                    numberFlowsEnabled &&
                    parsed.interactiveType !== "nfm_reply" &&
                    !welcomeTriggered &&
                    !keywordFlowTriggered &&
                    !guidedTriggered &&
                    !aiFlowActionRouted &&
                    !parsed.replyId
                ) {
                    try {
                        flowTriggered = await FlowService.trigger({
                            workspaceId,
                            conversationId: conversation.id,
                            messageId: savedMessage.id,
                            text: parsed.body || ""
                        });
                    } catch (error) {
                        logger.warn(
                            {
                                error:
                                    error instanceof Error
                                        ? error.message
                                        : String(error),
                                conversationId: conversation.id
                            },
                            "No se pudo disparar el flujo precargado."
                        );
                    }
                }

                if (
                    !welcomeTriggered &&
                    !keywordFlowTriggered &&
                    !flowTriggered &&
                    !guidedTriggered &&
                    !aiFlowActionRouted &&
                    (workspace?.agentAbsenceReplyManualEnabled || workspace?.agentAbsenceReplyEnabled)
                ) {
                    try {
                        const shouldReply = workspace?.agentAbsenceReplyManualEnabled ||
                            !(await AgentAbsenceReplyService.hasAvailableStaff(workspaceId, whatsappNumberId));
                        if (shouldReply) {
                            absenceReplySent = await AgentAbsenceReplyService.handle({
                                workspaceId,
                                conversationId: conversation.id,
                                inboundMessageId: savedMessage.id,
                                replyMessage: workspace.agentAbsenceReplyMessage,
                                intervalHours: workspace.agentAbsenceReplyIntervalHours
                            });
                        }
                    } catch (error) {
                        logger.warn(
                            {
                                error: error instanceof Error ? error.message : String(error),
                                conversationId: conversation.id
                            },
                            "No se pudo enviar la respuesta por ausencia de agentes."
                        );
                    }
                }

                /**
                 * La IA se encola **después** de la baja: si el cliente
                 * escribió STOP, no se genera ni un borrador. El trabajo corre
                 * aparte para no retrasar el webhook; el worker vuelve a
                 * validar la política antes de llamar al modelo. Si un flujo
                 * ya respondió, no se encola para no mandar dos mensajes.
                 */
                if (parsed.interactiveType !== "nfm_reply" && !welcomeTriggered && !keywordFlowTriggered && !flowTriggered && !guidedTriggered && !absenceReplySent && numberAiEnabled) {
                try {
                    await enqueueSuggestion({
                        workspaceId,
                        conversationId: conversation.id,
                        inboundMessageId: savedMessage.id,
                        type: parsed.type,
                        body: parsed.body,
                        replyTitle: parsed.replyTitle ?? null
                    });
                } catch (error) {
                    /** La IA es opcional: un fallo al encolar no pierde el mensaje. */
                    logger.warn(
                        {
                            error:
                                error instanceof Error
                                    ? error.message
                                    : String(error),
                            conversationId: conversation.id
                        },
                        "No se pudo encolar el borrador de IA."
                    );
                }
                }
            }
        }

        /**
         * Captura de leads: si el mensaje trae un correo y el workspace lo
         * tiene encendido, se crea el lead (idempotente por conversación +
         * correo) y, si hay webhook, se entrega firmado. No bloquea el webhook.
         */
        if (workspace?.leadsEnabled && !optedOut && parsed.interactiveType !== "nfm_reply") {
            const email = extractEmail(parsed.body || "");

            if (email) {
                try {
                    await LeadService.capture({
                        workspaceId,
                        contactId: contact.id,
                        conversationId: conversation.id,
                        name: contact.customName || contact.profileName || contact.phone,
                        phone: contact.phone,
                        email,
                        interest: (parsed.body || "").replace(email, "").trim() || null,
                        source: "INBOUND"
                    });
                } catch (error) {
                    logger.warn(
                        {
                            error:
                                error instanceof Error
                                    ? error.message
                                    : String(error),
                            conversationId: conversation.id
                        },
                        "No se pudo capturar el lead."
                    );
                }
            }
        }

        emitToWorkspaceAndUsers(
            workspaceId,
            [finalConversation.assignedUserId],
            "conversation:message",
            {
                conversationId: conversation.id,
                assignedUserId: finalConversation.assignedUserId,
                contactOptedOut: optedOut,
                contact: {
                    id: contact.id,
                    name:
                        contact.customName || contact.profileName || contact.phone,
                    phone: contact.phone
                },
                whatsappNumberId,
                message: {
                    id: savedMessage.id,
                    wamid: savedMessage.wamid,
                    direction: savedMessage.direction,
                    type: savedMessage.type,
                    status: savedMessage.status,
                    source: savedMessage.source,
                    body: savedMessage.body,
                    createdAt: savedMessage.createdAt.toISOString()
                }
            }
        );

        /** Contadores de badges en el servidor, para todas las pestañas. */
        await BadgeService.broadcast(workspaceId);

        /**
         * Las imágenes se descargan de inmediato (son livianas y casi
         * siempre se terminan mirando). El audio y los documentos se
         * descargan cuando alguien los abre. Nunca lanza: un fallo queda
         * registrado y se reintenta al abrir el archivo.
         */
        if (parsed.type === MessageType.IMAGE) {
            void prefetchMedia(savedMessage);
        }
        if (parsed.type === MessageType.STICKER) {
            void prefetchMedia(savedMessage);
        }

        await LogService.create({
            workspaceId,
            level: LogLevel.INFO,
            module: LogModule.WEBHOOK,
            action: "WEBHOOK_INCOMING_MESSAGE_SAVED",
            message: "Mensaje entrante guardado correctamente.",
            payload: {
                wamid: message.id,
                from: message.from,
                normalizedPhone,
                type: message.type,
                conversationId: conversation.id
            }
        });
    }

    /**
     * Baja automática: si el cliente escribió la palabra clave (por
     * defecto STOP), el contacto queda dado de baja y no se le vuelve a
     * escribir hasta que alguien lo reactive a propósito.
     *
     * No se responde nada automáticamente: la confirmación al cliente la
     * manda una persona, porque enviar una plantilla nueva exige que esté
     * aprobada en Meta.
     */
    private static async applyOptOutIfRequested(params: {
        workspaceId: string;
        contactId: string;
        alreadyOptedOutAt: Date | null;
        body?: string | null;
    }): Promise<boolean> {
        if (params.alreadyOptedOutAt) {
            return false;
        }

        if (
            !matchesOptOutKeyword(params.body, appConfig.optOutKeywords)
        ) {
            return false;
        }

        const optOutAt = new Date();

        await prisma.contact.update({
            where: {
                id: params.contactId
            },
            data: {
                optOutAt,
                optOutSource: "keyword"
            }
        });

        const contact = await prisma.contact.findUnique({
            where: { id: params.contactId },
            select: {
                workspaceId: true,
                phoneHash: true,
                optInAt: true,
                optInSource: true,
                optOutAt: true,
                optOutSource: true
            }
        });
        if (contact) await ContactConsentLedgerService.preserve(contact);

        await LogService.create({
            workspaceId: params.workspaceId,
            level: LogLevel.WARN,
            module: LogModule.CONTACT,
            action: "CONTACT_OPT_OUT_KEYWORD",
            message:
                "El contacto pidió la baja desde WhatsApp: ya no se le enviarán mensajes.",
            payload: {
                contactId: params.contactId,
                source: "keyword"
            }
        });

        return true;
    }

    private static async getOrCreateConversationForIncomingMessage(params: {
        workspaceId: string;
        whatsappNumberId: string;
        contactId: string;
    }) {
        const existingConversation = await prisma.conversation.findUnique({
            where: {
                whatsappNumberId_contactId: {
                    whatsappNumberId: params.whatsappNumberId,
                    contactId: params.contactId
                }
            }
        });

        if (existingConversation) {
            return prisma.conversation.update({
                where: {
                    id: existingConversation.id
                },
                data: {
                    status: ConversationStatus.OPEN,
                    closedAt: null,
                    operationalStatus: existingConversation.assignedUserId
                        ? ConversationOperationalStatus.IN_PROGRESS
                        : ConversationOperationalStatus.UNASSIGNED
                }
            });
        }

        return prisma.conversation.create({
            data: {
                workspaceId: params.workspaceId,
                contactId: params.contactId,
                whatsappNumberId: params.whatsappNumberId,
                status: ConversationStatus.OPEN,
                operationalStatus: ConversationOperationalStatus.UNASSIGNED,
                source: ConversationSource.INBOUND,
                lastMessageAt: new Date()
            }
        });
    }

    /**
     * Traduce el mensaje de Meta a lo que se guarda. Para las respuestas de
     * botón o de lista se guarda además **qué opción eligió** la persona: sin
     * eso, un toque quedaba como `[Mensaje interactivo]` y el dato se perdía.
     */
    private static parseIncomingMessage(
        message: MetaWebhookMessage
    ): ParsedIncomingMessage {
        if (message.type === "text") {
            return {
                type: MessageType.TEXT,
                body: message.text?.body || "",
                mediaId: null,
                mimeType: null
            };
        }

        if (message.type === "image") {
            return {
                type: MessageType.IMAGE,
                body: message.image?.caption || "[Imagen]",
                mediaId: message.image?.id || null,
                mimeType: message.image?.mime_type || null
            };
        }

        if (message.type === "video") {
            return {
                type: MessageType.VIDEO,
                body: message.video?.caption || "[Video]",
                mediaId: message.video?.id || null,
                mimeType: message.video?.mime_type || null
            };
        }

        if (message.type === "sticker") {
            return {
                type: MessageType.STICKER,
                body: "[Sticker]",
                mediaId: message.sticker?.id || null,
                mimeType: message.sticker?.mime_type || "image/webp"
            };
        }

        if (message.type === "audio") {
            return {
                type: MessageType.AUDIO,
                body: "[Audio]",
                mediaId: message.audio?.id || null,
                mimeType: message.audio?.mime_type || null
            };
        }

        if (message.type === "document") {
            return {
                type: MessageType.DOCUMENT,
                body:
                    message.document?.caption ||
                    message.document?.filename ||
                    "[Documento]",
                mediaId: message.document?.id || null,
                mimeType: message.document?.mime_type || null
            };
        }

        if (message.type === "contacts") {
            return {
                type: MessageType.CONTACT,
                body: formatSharedContacts(message.contacts),
                mediaId: null,
                mimeType: null
            };
        }

        if (message.type === "interactive") {
            const button = message.interactive?.button_reply;
            const list = message.interactive?.list_reply;
            const flowReply = message.interactive?.nfm_reply;
            if (message.interactive?.type === "nfm_reply" || flowReply) {
                return {
                    type: MessageType.INTERACTIVE,
                    body: flowReply?.body?.trim() || "Formulario completado",
                    mediaId: null,
                    mimeType: null,
                    interactiveType: "nfm_reply",
                    replyId: null,
                    replyTitle: "Formulario completado"
                };
            }
            const reply = button || list;

            return {
                type: MessageType.INTERACTIVE,
                body: reply?.title || "[Mensaje interactivo]",
                mediaId: null,
                mimeType: null,
                interactiveType: button
                    ? "button_reply"
                    : list
                      ? "list_reply"
                      : null,
                replyId: reply?.id || null,
                replyTitle: reply?.title || null
            };
        }

        /**
         * Botón de una **plantilla**. Meta lo manda por otro camino: no es
         * `interactive` con `button_reply`, es `type: "button"` con su `text` y
         * su `payload`. Sin este caso, el toque de la plantilla de cobranza
         * quedaba como `[button]`, no se guardaba qué opción eligió el deudor y
         * ninguna regla se disparaba. Se descubrió con la primera prueba real,
         * el 2026-10-16.
         *
         * El identificador es el `payload` cuando viene —es el dato que el
         * deudor no ve— y, si no, el texto del botón. El texto siempre se
         * guarda, porque es lo que la persona tocó y el mapeo también admite
         * buscarlo por ahí.
         */
        if (message.type === "button") {
            const title = message.button?.text?.trim() || "";
            const payload = message.button?.payload?.trim() || "";

            return {
                type: MessageType.INTERACTIVE,
                body: title || "[Botón]",
                mediaId: null,
                mimeType: null,
                interactiveType: "button",
                replyId: payload || title || null,
                replyTitle: title || null
            };
        }

        return {
            type: MessageType.UNKNOWN,
            body: `[${message.type || "unknown"}]`,
            mediaId: null,
            mimeType: null
        };
    }

    private static async handleStatusUpdate(params: {
        workspaceId: string;
        status: MetaWebhookStatus;
    }) {
        const { workspaceId, status } = params;

        if (!status.id || !status.status) {
            return;
        }

        const messageStatus = this.mapMetaStatus(status.status);

        if (!messageStatus) {
            return;
        }

        const existingMessage = await prisma.message.findUnique({
            where: {
                wamid: status.id
            },
            include: {
                conversation: {
                    select: {
                        assignedUserId: true
                    }
                }
            }
        });

        if (!existingMessage) {
            await LogService.create({
                workspaceId,
                level: LogLevel.WARN,
                module: LogModule.WEBHOOK,
                action: "WEBHOOK_STATUS_MESSAGE_NOT_FOUND",
                message: "Meta envió un status para un mensaje no encontrado.",
                payload: status
            });

            return;
        }

        const updatedMessage = await prisma.message.update({
            where: {
                id: existingMessage.id
            },
            data: {
                status: messageStatus,
                metaResponse: toPrismaJson({
                    previousMetaResponse: existingMessage.metaResponse,
                    latestStatusWebhook: status
                })
            }
        });

        emitToWorkspaceAndUsers(
            workspaceId,
            [existingMessage.conversation.assignedUserId],
            "message:status",
            {
                conversationId: updatedMessage.conversationId,
                messageId: updatedMessage.id,
                wamid: updatedMessage.wamid,
                status: updatedMessage.status
            }
        );

        const campaignRecipientStatus =
            this.mapMetaStatusToCampaignRecipientStatus(status.status);

        if (campaignRecipientStatus) {
            await prisma.campaignRecipient.updateMany({
                where: {
                    messageId: existingMessage.id
                },
                data: {
                    status: campaignRecipientStatus,
                    ...(campaignRecipientStatus === CampaignRecipientStatus.FAILED
                        ? {
                            errorCode:
                                Array.isArray(status.errors) &&
                                status.errors[0] &&
                                typeof status.errors[0] === "object" &&
                                "code" in status.errors[0]
                                    ? String(status.errors[0].code)
                                    : null,
                            errorMessage:
                                Array.isArray(status.errors) &&
                                status.errors[0] &&
                                typeof status.errors[0] === "object" &&
                                "message" in status.errors[0]
                                    ? String(status.errors[0].message)
                                    : "Meta reportó fallo en el mensaje."
                        }
                        : {
                            errorCode: null,
                            errorMessage: null
                        })
                }
            });
        }

        await LogService.create({
            workspaceId,
            level: LogLevel.INFO,
            module: LogModule.WEBHOOK,
            action: "WEBHOOK_STATUS_UPDATED",
            message: "Estado de mensaje actualizado desde webhook.",
            payload: {
                wamid: status.id,
                status: status.status,
                messageId: existingMessage.id,
                campaignRecipientStatus
            }
        });

        /**
         * Cuando Meta reporta un fallo, se registra además en el módulo
         * MESSAGE para que el operador encuentre el motivo donde lo
         * busca, ya traducido.
         */
        if (status.status === "failed") {
            const failureDetail = describeMetaError({
                errors: status.errors
            });

            await LogService.create({
                workspaceId,
                level: LogLevel.ERROR,
                module: LogModule.MESSAGE,
                action: "MESSAGE_FAILED",
                message:
                    failureDetail ||
                    "Meta reportó que el mensaje no se pudo entregar.",
                payload: {
                    messageId: existingMessage.id,
                    wamid: status.id,
                    status: status.status,
                    error: failureDetail,
                    rawErrors: status.errors || null
                }
            });
        }
    }

    private static mapMetaStatus(status: string): MessageStatus | null {
        if (status === "sent") {
            return MessageStatus.SENT;
        }

        if (status === "delivered") {
            return MessageStatus.DELIVERED;
        }

        if (status === "read") {
            return MessageStatus.READ;
        }

        if (status === "failed") {
            return MessageStatus.FAILED;
        }

        return null;
    }


    private static mapMetaStatusToCampaignRecipientStatus(
        status: string
    ): CampaignRecipientStatus | null {
        if (status === "sent") {
            return CampaignRecipientStatus.SENT;
        }

        if (status === "delivered") {
            return CampaignRecipientStatus.DELIVERED;
        }

        if (status === "read") {
            return CampaignRecipientStatus.READ;
        }

        if (status === "failed") {
            return CampaignRecipientStatus.FAILED;
        }

        return null;
    }







}

