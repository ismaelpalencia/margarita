import axios from "axios";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Prisma } from "@prisma/client";

function toPrismaJson(value: unknown): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}
import {
    ConversationOperationalStatus,
    ConversationStatus,
    LogLevel,
    LogModule,
    MediaScanStatus,
    MessageDirection,
    MessageSource,
    MessageStatus,
    MessageType,
    UserRole
} from "@prisma/client";

import { prisma } from "../config/prisma";
import { appConfig } from "../config/app.config";
import { SendLocalMessageInput } from "../validations/message.validation";
import { AiUsageService } from "./aiUsage.service";
import { SendTemplateMessageInput } from "../validations/template-message.validation";
import { SendFreeTextMessageInput } from "../validations/free-text-message.validation";
import {
    buildTemplateMessagePayload,
    missingTemplateVariables,
    normalizeTemplateVariables,
    renderTemplatePreview
} from "../utils/template";
import { isConversationWindowOpen } from "../utils/conversation-window";
import {
    InteractiveButton,
    InteractiveButtonMessage,
    InteractiveListMessage,
    interactiveListPayload,
    interactivePayload
} from "../utils/interactive-message";
import { fitFlowButtonTitle, FlowButton, FlowList } from "../utils/flow";
import { decryptSecret } from "../utils/crypto";
import { describeMetaError } from "../utils/meta-error";
import {
    buildMediaMessagePayload,
    classifyUpload,
    validateStaticWebpSticker
} from "../utils/media-message";
import { emitToWorkspaceAndUsers } from "../sockets";
import { LogService } from "./log.service";
import { SendPolicyService } from "./send-policy.service";
import { PlanUsageService } from "./plan-usage.service";
import { assignedAgentConversationWhere } from "./agent-number-access.service";
import { AiAutoReplyService } from "./ai/auto-reply.service";
import { uploadMediaToMeta } from "./media.service";
import { scanMediaBuffer, type CleanMediaScan } from "./media-scan.service";
import {
    NumberCredentials,
    WhatsAppNumberService
} from "./whatsapp-number.service";
import { WhatsAppCloudOperationsService } from "./whatsapp-cloud-operations.service";
import {
    buildMediaRelativePath,
    extensionFromMime,
    sanitizeFilename,
    storeMediaFile
} from "./media-storage.service";

type SendLocalMessageParams = {
    workspaceId: string;
    conversationId: string;
    userId: string;
    role: UserRole;
    input: SendLocalMessageInput;
};

type SendTemplateMessageParams = {
    workspaceId: string;
    conversationId: string;
    userId: string;
    role: UserRole;
    input: SendTemplateMessageInput;
};

type SendFreeTextMessageParams = {
    workspaceId: string;
    conversationId: string;
    userId: string;
    role: UserRole;
    input: SendFreeTextMessageInput;
};

/**
 * Envío del sistema (modo automático acotado). No hay `userId`: no lo manda
 * una persona, lo manda la decisión registrada en `aiSuggestionId`.
 */
type SendAutomaticReplyParams = {
    workspaceId: string;
    conversationId: string;
    body: string;
    buttons?: InteractiveButton[] | null;
    aiSuggestionId?: string;
    welcomeInboundMessageId?: string;
    aiModel: string | null;
    flow?: { id: string; name: string; cta: string } | null;
};

type SendMediaMessageParams = {
    workspaceId: string;
    conversationId: string;
    userId: string;
    role: UserRole;
    file: {
        path: string;
        originalname: string;
        mimetype: string;
        size: number;
    };
    caption?: string | null;
    voiceNote?: boolean;
};

const execFileAsync = promisify(execFile);

async function encodeWhatsAppAudio(file: SendMediaMessageParams["file"]) {
    const outputPath = `${file.path}.whatsapp.m4a`;
    try {
        await execFileAsync("ffmpeg", [
            "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
            "-i", file.path,
            "-map", "0:a:0", "-vn", "-ac", "1", "-ar", "44100",
            "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart",
            "-f", "ipod", outputPath
        ], { timeout: 60_000, maxBuffer: 1024 * 1024 });
        const stats = await fs.promises.stat(outputPath);
        if (!stats.size) throw new Error("empty_audio");
        return {
            ...file,
            path: outputPath,
            originalname: `${path.parse(file.originalname).name || "audio"}.m4a`,
            mimetype: "audio/mp4",
            size: stats.size
        };
    } catch {
        await fs.promises.unlink(outputPath).catch(() => undefined);
        throw new Error("No se pudo procesar la nota de voz. Inténtalo de nuevo.");
    }
}

function requiresWhatsAppAudioConversion(file: SendMediaMessageParams["file"]): boolean {
    const mimeType = String(file.mimetype || "").split(";")[0].trim().toLowerCase();
    const extension = path.extname(file.originalname).toLowerCase();
    return ["audio/ogg", "audio/opus", "audio/webm"].includes(mimeType) ||
        [".ogg", ".opus", ".webm"].includes(extension);
}

export class MessageService {
    static async createCallEventNote(params: { workspaceId: string; conversationId: string; body: string }) {
        const conversation = await prisma.conversation.findFirst({
            where: { id: params.conversationId, workspaceId: params.workspaceId },
            select: {
                id: true,
                assignedUserId: true,
                contact: { select: { id: true, customName: true, profileName: true, phone: true } }
            }
        });
        if (!conversation) return null;

        const message = await prisma.message.create({
            data: {
                workspaceId: params.workspaceId,
                conversationId: conversation.id,
                direction: MessageDirection.OUT,
                type: MessageType.TEXT,
                status: MessageStatus.CREATED,
                source: MessageSource.MANUAL,
                isInternalNote: true,
                body: params.body
            }
        });
        this.emitOutgoingMessage(params.workspaceId, conversation, message);
        return message;
    }

    static async sendLocalMessage(params: SendLocalMessageParams) {
        const conversation = await this.getConversationForSending(
            params.workspaceId,
            params.conversationId,
            params.userId,
            params.role
        );

        const message = await prisma.message.create({
            data: {
                workspaceId: params.workspaceId,
                conversationId: conversation.id,
                sentByUserId: params.userId,
                direction: MessageDirection.OUT,
                type: MessageType.TEXT,
                status: MessageStatus.CREATED,
                source: MessageSource.MANUAL,
                /** Nota interna: se ve en el panel y no sale a WhatsApp. */
                isInternalNote: true,
                body: params.input.body
            }
        });

        await this.touchConversationAfterOutgoingMessage(
            conversation.id,
            message.createdAt,
            conversation.assignedUserId
        );

        this.emitOutgoingMessage(params.workspaceId, conversation, message);

        return message;
    }

    static async sendTemplateMessage(params: SendTemplateMessageParams) {
        const conversation = await this.getConversationForSending(
            params.workspaceId,
            params.conversationId,
            params.userId,
            params.role
        );

        await SendPolicyService.assertCanSendManually({
            userId: params.userId,
            role: params.role,
            contact: conversation.contact
        });

        const [credentials, template] = await Promise.all([
            this.getSendingCredentials(conversation),
            prisma.template.findFirst({
                where: {
                    id: params.input.templateId,
                    workspaceId: params.workspaceId
                }
            })
        ]);

        if (!template) {
            throw new Error("Plantilla no encontrada.");
        }

        if (template.whatsappAccountId !== credentials.whatsappAccountId) {
            throw new Error("La plantilla pertenece a otra cuenta de WhatsApp.");
        }

        if (template.status !== "APPROVED") {
            throw new Error("Solo se pueden enviar plantillas aprobadas.");
        }

        const variables = [
            params.input.variable1,
            params.input.variable2,
            params.input.variable3
        ];

        /**
         * Se ajusta lo escrito a lo que la plantilla pide: cuerpo, encabezado y
         * el valor del botón de enlace (si los tiene).
         */
        const used = normalizeTemplateVariables(template.components, {
            body: variables,
            header: params.input.headerVariable,
            button: params.input.buttonVariable
        });

        const missing = missingTemplateVariables(template.components, used);

        if (missing.length > 0) {
            throw new Error(
                `Faltan valores para: ${missing.join(", ")}. Revisa la plantilla.`
            );
        }

        const previewBody = renderTemplatePreview(
            template.components,
            used.body
        );

        /** Lo que se ve en el hilo: el encabezado arriba y luego el cuerpo. */
        const previewText = used.header
            ? `${used.header}\n\n${previewBody}`
            : previewBody;

        const quotaReservation = await PlanUsageService.reserveTemplateMessage(params.workspaceId);
        let localMessage: Awaited<ReturnType<typeof prisma.message.create>>;
        try {
            localMessage = await prisma.message.create({
                data: {
                    workspaceId: params.workspaceId,
                    conversationId: conversation.id,
                    sentByUserId: params.userId,
                    direction: MessageDirection.OUT,
                    type: MessageType.TEMPLATE,
                    status: MessageStatus.SENDING,
                    source: MessageSource.MANUAL,
                    body: previewText,
                    metaPayload: {
                        templateId: template.id,
                        templateName: template.name,
                        language: template.language,
                        variables: used.body,
                        headerVariable: used.header || null,
                        buttonVariable: used.button || null
                    }
                }
            });
        } catch (error) {
            await PlanUsageService.release(quotaReservation).catch(() => undefined);
            throw error;
        }

        const payload = buildTemplateMessagePayload({
            to: conversation.contact.phone,
            name: template.name,
            language: template.language,
            variables: used.body,
            header: used.header,
            button: used.button
        });

        let acceptedByMeta = false;
        try {
            const response = await axios.post(
                `${appConfig.graphBaseUrl}/${credentials.apiVersion}/${credentials.phoneNumberId}/messages`,
                payload,
                {
                    params: {
                        access_token: credentials.accessToken
                    },
                    timeout: 15000
                }
            );
            acceptedByMeta = true;

            const wamid =
                Array.isArray(response.data?.messages) &&
                response.data.messages[0]?.id
                    ? String(response.data.messages[0].id)
                    : null;

            const updatedMessage = await prisma.message.update({
                where: {
                    id: localMessage.id
                },
                data: {
                    status: MessageStatus.SENT,
                    wamid,
                    metaResponse: response.data
                }
            });

            await this.touchConversationAfterOutgoingMessage(
                conversation.id,
                updatedMessage.createdAt,
                conversation.assignedUserId
            );

            this.emitOutgoingMessage(
                params.workspaceId,
                conversation,
                updatedMessage
            );

            return updatedMessage;
        } catch (error) {
            // Un timeout es ambiguo: Meta pudo aceptar el mensaje antes de
            // perderse la respuesta. Solo se reembolsa cuota ante rechazo HTTP
            // explícito, para no permitir reintentos que excedan el límite.
            if (!acceptedByMeta && axios.isAxiosError(error) && error.response) {
                await PlanUsageService.release(quotaReservation).catch(() => undefined);
            }
            const errorPayload =
                axios.isAxiosError(error)
                    ? {
                          status: error.response?.status,
                          data: error.response?.data,
                          message: error.message
                      }
                    : {
                          message:
                              error instanceof Error
                                  ? error.message
                                  : "Error desconocido"
                      };

            const failedMessage = await prisma.message.update({
                where: {
                    id: localMessage.id
                },
                data: {
                    status: MessageStatus.FAILED,
                    metaResponse: errorPayload
                }
            });

            await this.touchConversationAfterOutgoingMessage(
                conversation.id,
                failedMessage.createdAt,
                conversation.assignedUserId
            );

            this.emitOutgoingMessage(
                params.workspaceId,
                conversation,
                failedMessage
            );

            throw new Error("No se pudo enviar la plantilla a Meta.");
        }
    }

    static async sendFreeTextMessage(params: SendFreeTextMessageParams) {
        const conversation = await this.getConversationForSending(
            params.workspaceId,
            params.conversationId,
            params.userId,
            params.role
        );

        await SendPolicyService.assertCanSendManually({
            userId: params.userId,
            role: params.role,
            contact: conversation.contact
        });

        if (!isConversationWindowOpen(conversation.lastIncomingMessageAt)) {
            throw new Error(
                "La ventana de 24 horas está cerrada. Usa una plantilla aprobada."
            );
        }

        const credentials = await this.getSendingCredentials(conversation);
        const contextMessageId = params.input.contextMessageId || undefined;
        const contextMessage = contextMessageId
            ? await prisma.message.findFirst({
                  where: {
                      id: contextMessageId,
                      workspaceId: params.workspaceId,
                      conversationId: conversation.id,
                      isInternalNote: false,
                      deletedAt: null,
                      wamid: { not: null }
                  },
                  select: { id: true, wamid: true }
              })
            : null;
        if (contextMessageId && !contextMessage) {
            throw new Error("No se puede responder a ese mensaje.");
        }

        const localMessage = await prisma.message.create({
            data: {
                workspaceId: params.workspaceId,
                conversationId: conversation.id,
                sentByUserId: params.userId,
                direction: MessageDirection.OUT,
                type: MessageType.TEXT,
                status: MessageStatus.SENDING,
                source: MessageSource.MANUAL,
                body: params.input.body,
                metaPayload: {
                    type: "text",
                    body: params.input.body,
                    ...(contextMessage ? { replyToMessageId: contextMessage.id } : {})
                }
            }
        });

        const payload = {
            messaging_product: "whatsapp",
            recipient_type: "individual",
            to: conversation.contact.phone,
            type: "text",
            text: {
                preview_url: false,
                body: params.input.body
            },
            ...(contextMessage?.wamid ? { context: { message_id: contextMessage.wamid } } : {})
        };

        try {
            const response = await axios.post(
                `${appConfig.graphBaseUrl}/${credentials.apiVersion}/${credentials.phoneNumberId}/messages`,
                payload,
                {
                    params: {
                        access_token: credentials.accessToken
                    },
                    timeout: 15000
                }
            );

            const wamid =
                Array.isArray(response.data?.messages) &&
                response.data.messages[0]?.id
                    ? String(response.data.messages[0].id)
                    : null;

            const updatedMessage = await prisma.message.update({
                where: {
                    id: localMessage.id
                },
                data: {
                    status: MessageStatus.SENT,
                    wamid,
                    metaResponse: response.data
                }
            });

            await this.touchConversationAfterOutgoingMessage(
                conversation.id,
                updatedMessage.createdAt,
                conversation.assignedUserId
            );

            this.emitOutgoingMessage(
                params.workspaceId,
                conversation,
                updatedMessage
            );

            return updatedMessage;
        } catch (error) {
            const errorPayload =
                axios.isAxiosError(error)
                    ? {
                          status: error.response?.status,
                          data: error.response?.data,
                          message: error.message
                      }
                    : {
                          message:
                              error instanceof Error
                                  ? error.message
                                  : "Error desconocido"
                      };

            const failedMessage = await prisma.message.update({
                where: {
                    id: localMessage.id
                },
                data: {
                    status: MessageStatus.FAILED,
                    metaResponse: errorPayload
                }
            });

            await this.touchConversationAfterOutgoingMessage(
                conversation.id,
                failedMessage.createdAt,
                conversation.assignedUserId
            );

            this.emitOutgoingMessage(
                params.workspaceId,
                conversation,
                failedMessage
            );

            throw new Error("No se pudo enviar el mensaje de texto a Meta.");
        }
    }

    /**
     * Respuesta automática acotada.
     *
     * Es el único camino por el que la IA puede mandar un mensaje. Repite
     * las compuertas críticas antes de tocar la Graph API (ventana, baja,
     * pausa) porque el trabajo pudo esperar en la cola. La idempotencia la
     * da `Message.aiSuggestionId` único: reintentar no manda dos veces.
     */
    static async sendAutomaticReply(params: SendAutomaticReplyParams) {
        const conversation = await prisma.conversation.findFirst({
            where: {
                id: params.conversationId,
                workspaceId: params.workspaceId
            },
            include: {
                contact: true
            }
        });

        if (!conversation) {
            throw new Error("Conversación no encontrada.");
        }

        /** Un reintento del worker devuelve el envío que ya existía. */
        const alreadySent = params.aiSuggestionId
            ? await prisma.message.findUnique({ where: { aiSuggestionId: params.aiSuggestionId } })
            : params.welcomeInboundMessageId
              ? await prisma.message.findUnique({ where: { aiWelcomeInboundMessageId: params.welcomeInboundMessageId } })
              : null;

        if (alreadySent) {
            return alreadySent;
        }

        if (params.aiSuggestionId) {
            const timezone = await SendPolicyService.timezoneFor(params.workspaceId);
            if (!(await AiUsageService.canSendAutomaticReply(params.workspaceId, timezone))) {
                throw new Error("Se alcanzó el límite mensual de respuestas de IA de este plan.");
            }
        }

        if (conversation.status !== ConversationStatus.OPEN) {
            throw new Error("La conversación está cerrada.");
        }

        if (conversation.contact.optOutAt || conversation.contact.pausedAt) {
            throw new Error("El contacto no admite mensajes.");
        }

        if (conversation.whatsappBlockedAt) {
            throw new Error("Este contacto está bloqueado para mensajes de WhatsApp.");
        }

        /**
         * La bienvenida configurada por número no es una respuesta de IA.
         * Conserva los bloqueos de contacto, WhatsApp y ventana, pero no la
         * pausa que detiene únicamente la automatización de IA de este hilo.
         */
        if (conversation.aiPausedAt && !params.welcomeInboundMessageId) {
            throw new Error("La IA está en pausa en esta conversación.");
        }

        if (!isConversationWindowOpen(conversation.lastIncomingMessageAt)) {
            throw new Error(
                "La ventana de 24 horas está cerrada. No se envía texto libre."
            );
        }

        const credentials = await this.getSendingCredentials(conversation);
        const body = params.body.trim();

        if (body.length === 0) {
            throw new Error("La respuesta automática está vacía.");
        }

        const buttons = params.buttons ?? [];
        /** Meta limita el cuerpo de un interactivo a 1024 caracteres. */
        const flow = params.flow ?? null;
        if (flow && body.length > 1024) {
            throw new Error("La respuesta supera el límite de 1024 caracteres para enviarla junto con un Flow.");
        }
        const useFlow = Boolean(flow && body.length <= 1024);
        const useButtons = !useFlow && buttons.length > 0 && body.length <= 1024;
        let flowPayload: Record<string, unknown> | null = null;
        if (useFlow && flow) {
            const published = await WhatsAppCloudOperationsService.listPublishedFlows(
                params.workspaceId,
                credentials.whatsappAccountId
            );
            const publishedFlow = published.find((item) => item.id === flow.id);
            if (!publishedFlow) throw new Error("El Flow configurado ya no está publicado en la cuenta de este número.");
            flowPayload = {
                messaging_product: "whatsapp",
                recipient_type: "individual",
                to: conversation.contact.phone,
                type: "interactive",
                interactive: {
                    type: "flow",
                    body: { text: body },
                    action: {
                        name: "flow",
                        parameters: {
                            flow_message_version: "3",
                            flow_id: publishedFlow.id,
                            flow_cta: flow.cta
                        }
                    }
                }
            };
        }

        const localMessage = await prisma.message.create({
            data: {
                workspaceId: params.workspaceId,
                conversationId: conversation.id,
                sentByUserId: null,
                direction: MessageDirection.OUT,
                type: useFlow || useButtons ? MessageType.INTERACTIVE : MessageType.TEXT,
                status: MessageStatus.SENDING,
                source: MessageSource.AUTOMATIC,
                body,
                aiSuggestionId: params.aiSuggestionId,
                aiWelcomeInboundMessageId: params.welcomeInboundMessageId,
                aiModel: params.aiModel,
                interactiveType: useFlow ? "flow" : null,
                metaPayload: useFlow
                    ? { type: "interactive", body, flowId: flow?.id, flowName: flow?.name, flowCta: flow?.cta, automatic: true, payload: flowPayload }
                    : useButtons
                    ? {
                          type: "interactive",
                          body,
                          buttons,
                          automatic: true
                      }
                    : {
                          type: "text",
                          body,
                          automatic: true
                      }
            }
        });

        const payload = useFlow && flowPayload
            ? flowPayload
            : useButtons
            ? interactivePayload({
                  to: conversation.contact.phone,
                  message: {
                      body,
                      footer: null,
                      buttons
                  }
              })
            : {
                  messaging_product: "whatsapp",
                  recipient_type: "individual",
                  to: conversation.contact.phone,
                  type: "text",
                  text: {
                      preview_url: false,
                      body
                  }
              };

        try {
            const response = await axios.post(
                `${appConfig.graphBaseUrl}/${credentials.apiVersion}/${credentials.phoneNumberId}/messages`,
                payload,
                {
                    params: {
                        access_token: credentials.accessToken
                    },
                    timeout: 15000
                }
            );

            const wamid =
                Array.isArray(response.data?.messages) &&
                response.data.messages[0]?.id
                    ? String(response.data.messages[0].id)
                    : null;

            const updatedMessage = await prisma.message.update({
                where: {
                    id: localMessage.id
                },
                data: {
                    status: MessageStatus.SENT,
                    wamid,
                    metaResponse: response.data
                }
            });

            await this.touchConversationAfterOutgoingMessage(
                conversation.id,
                updatedMessage.createdAt,
                conversation.assignedUserId
            );

            this.emitOutgoingMessage(
                params.workspaceId,
                conversation,
                updatedMessage
            );

            await LogService.create({
                workspaceId: params.workspaceId,
                level: LogLevel.INFO,
                module: LogModule.AI,
                action: "AI_AUTO_REPLY_SENT",
                message: "La IA respondió automáticamente dentro de los límites.",
                payload: {
                    conversationId: conversation.id,
                    messageId: updatedMessage.id,
                    suggestionId: params.aiSuggestionId,
                    model: params.aiModel
                }
            }).catch(() => undefined);

            /**
             * Contador mensual del plan. Va después del envío real y de la
             * guardia por aiSuggestionId, así un reintento no suma doble.
             */
            if (params.aiSuggestionId) {
                try {
                    const timezone = await SendPolicyService.timezoneFor(
                        params.workspaceId
                    );
                    await AiUsageService.incrementAutoReply(
                        params.workspaceId,
                        timezone
                    );
                } catch {
                    /** El contador no debe tumbar un envío que ya salió. */
                }
            }

            return updatedMessage;
        } catch (error) {
            const errorPayload = axios.isAxiosError(error)
                ? {
                      status: error.response?.status,
                      data: error.response?.data,
                      message: error.message
                  }
                : {
                      message:
                          error instanceof Error
                              ? error.message
                              : "Error desconocido"
                  };

            const failedMessage = await prisma.message.update({
                where: {
                    id: localMessage.id
                },
                data: {
                    status: MessageStatus.FAILED,
                    metaResponse: errorPayload
                }
            });

            await this.touchConversationAfterOutgoingMessage(
                conversation.id,
                failedMessage.createdAt,
                conversation.assignedUserId
            );

            this.emitOutgoingMessage(
                params.workspaceId,
                conversation,
                failedMessage
            );

            await LogService.create({
                workspaceId: params.workspaceId,
                level: LogLevel.ERROR,
                module: LogModule.AI,
                action: "AI_AUTO_REPLY_FAILED",
                message: "No se pudo enviar la respuesta automática a Meta.",
                payload: {
                    conversationId: conversation.id,
                    messageId: failedMessage.id,
                    suggestionId: params.aiSuggestionId,
                    error: errorPayload
                }
            }).catch(() => undefined);

            throw new Error("No se pudo enviar la respuesta automática a Meta.");
        }
    }

    static sendOffHoursReply(params: {
        workspaceId: string;
        conversationId: string;
        body: string;
    }) {
        return this.sendAutomaticTextReply({ ...params, kind: "OFF_HOURS" });
    }

    /**
     * Envía texto automático de horario o ausencia dentro de la ventana de
     * 24 horas. La persona que opera el panel no figura como remitente.
     */
    static async sendAutomaticTextReply(params: {
        workspaceId: string;
        conversationId: string;
        body: string;
        kind: "OFF_HOURS" | "AGENT_ABSENCE";
    }) {
        const conversation = await prisma.conversation.findFirst({
            where: {
                id: params.conversationId,
                workspaceId: params.workspaceId
            },
            include: { contact: true }
        });

        if (!conversation) {
            throw new Error("Conversación no encontrada.");
        }

        if (conversation.status !== ConversationStatus.OPEN) {
            throw new Error("La conversación está cerrada.");
        }

        if (conversation.contact.optOutAt || conversation.contact.pausedAt) {
            throw new Error("El contacto no admite mensajes.");
        }

        if (!isConversationWindowOpen(conversation.lastIncomingMessageAt)) {
            throw new Error(
                "La ventana de 24 horas está cerrada. No se envía texto libre."
            );
        }

        const credentials = await this.getSendingCredentials(conversation);
        const body = params.body.trim();

        if (body.length === 0) {
            throw new Error("La respuesta automática está vacía.");
        }

        const localMessage = await prisma.message.create({
            data: {
                workspaceId: params.workspaceId,
                conversationId: conversation.id,
                sentByUserId: null,
                direction: MessageDirection.OUT,
                type: MessageType.TEXT,
                status: MessageStatus.SENDING,
                source: MessageSource.AUTOMATIC,
                body,
                metaPayload: {
                    type: "text",
                    body,
                    ...(params.kind === "AGENT_ABSENCE"
                        ? { agentAbsence: true }
                        : { offHours: true })
                }
            }
        });

        const payload = {
            messaging_product: "whatsapp",
            recipient_type: "individual",
            to: conversation.contact.phone,
            type: "text",
            text: {
                preview_url: false,
                body
            }
        };

        try {
            const response = await axios.post(
                `${appConfig.graphBaseUrl}/${credentials.apiVersion}/${credentials.phoneNumberId}/messages`,
                payload,
                {
                    params: { access_token: credentials.accessToken },
                    timeout: 15000
                }
            );

            const wamid =
                Array.isArray(response.data?.messages) &&
                response.data.messages[0]?.id
                    ? String(response.data.messages[0].id)
                    : null;

            const updatedMessage = await prisma.message.update({
                where: { id: localMessage.id },
                data: {
                    status: MessageStatus.SENT,
                    wamid,
                    metaResponse: response.data
                }
            });

            await this.touchConversationAfterOutgoingMessage(
                conversation.id,
                updatedMessage.createdAt,
                conversation.assignedUserId
            );

            this.emitOutgoingMessage(
                params.workspaceId,
                conversation,
                updatedMessage
            );

            return updatedMessage;
        } catch (error) {
            const errorPayload = axios.isAxiosError(error)
                ? {
                      status: error.response?.status,
                      data: error.response?.data,
                      message: error.message
                  }
                : {
                      message:
                          error instanceof Error
                              ? error.message
                              : "Error desconocido"
                  };

            const failedMessage = await prisma.message.update({
                where: { id: localMessage.id },
                data: {
                    status: MessageStatus.FAILED,
                    metaResponse: errorPayload
                }
            });

            await this.touchConversationAfterOutgoingMessage(
                conversation.id,
                failedMessage.createdAt,
                conversation.assignedUserId
            );

            this.emitOutgoingMessage(
                params.workspaceId,
                conversation,
                failedMessage
            );

            throw new Error("No se pudo enviar la respuesta automática a Meta.");
        }
    }

    /**
     * Mensaje con botones (dentro de la ventana de 24 horas).
     *
     * Es la misma ruta que el texto libre —mismos permisos, mismo tope, misma
     * ventana— con el cuerpo `interactive` de la Graph API. Los botones no
     * abren conversaciones: solo se pueden mandar cuando el cliente ya escribió.
     */
    static async sendInteractiveMessage(params: {
        workspaceId: string;
        conversationId: string;
        userId: string;
        role: UserRole;
        message: InteractiveButtonMessage;
    }) {
        const conversation = await this.getConversationForSending(
            params.workspaceId,
            params.conversationId,
            params.userId,
            params.role
        );

        await SendPolicyService.assertCanSendManually({
            userId: params.userId,
            role: params.role,
            contact: conversation.contact
        });

        if (!isConversationWindowOpen(conversation.lastIncomingMessageAt)) {
            throw new Error(
                "La ventana de 24 horas está cerrada. Los botones solo se pueden mandar cuando el cliente ya escribió."
            );
        }

        const credentials = await this.getSendingCredentials(conversation);
        const payload = interactivePayload({
            to: conversation.contact.phone,
            message: params.message
        });

        const localMessage = await prisma.message.create({
            data: {
                workspaceId: params.workspaceId,
                conversationId: conversation.id,
                sentByUserId: params.userId,
                direction: MessageDirection.OUT,
                type: MessageType.INTERACTIVE,
                status: MessageStatus.SENDING,
                source: MessageSource.MANUAL,
                body: params.message.body,
                interactiveType: "buttons",
                metaPayload: payload
            }
        });

        try {
            const response = await axios.post(
                `${appConfig.graphBaseUrl}/${credentials.apiVersion}/${credentials.phoneNumberId}/messages`,
                payload,
                {
                    params: { access_token: credentials.accessToken },
                    timeout: 15000
                }
            );

            const wamid =
                Array.isArray(response.data?.messages) &&
                response.data.messages[0]?.id
                    ? String(response.data.messages[0].id)
                    : null;

            const updatedMessage = await prisma.message.update({
                where: { id: localMessage.id },
                data: {
                    status: MessageStatus.SENT,
                    wamid,
                    metaResponse: response.data
                }
            });

            await this.touchConversationAfterOutgoingMessage(
                conversation.id,
                updatedMessage.createdAt,
                conversation.assignedUserId
            );

            this.emitOutgoingMessage(
                params.workspaceId,
                conversation,
                updatedMessage
            );

            return updatedMessage;
        } catch (error) {
            const errorPayload = axios.isAxiosError(error)
                ? {
                      status: error.response?.status,
                      data: error.response?.data,
                      message: error.message
                  }
                : {
                      message:
                          error instanceof Error ? error.message : "Error desconocido"
                  };

            const failedMessage = await prisma.message.update({
                where: { id: localMessage.id },
                data: {
                    status: MessageStatus.FAILED,
                    metaResponse: errorPayload
                }
            });

            await this.touchConversationAfterOutgoingMessage(
                conversation.id,
                failedMessage.createdAt,
                conversation.assignedUserId
            );

            this.emitOutgoingMessage(
                params.workspaceId,
                conversation,
                failedMessage
            );

            throw new Error("No se pudo enviar el mensaje con botones a Meta.");
        }
    }

    /**
     * Mensaje con lista (menú de hasta 10 opciones) dentro de la ventana de
     * 24 horas. Misma ruta que los botones —permisos, tope y ventana— con el
     * cuerpo interactive type "list".
     */
    static async sendInteractiveList(params: {
        workspaceId: string;
        conversationId: string;
        userId: string;
        role: UserRole;
        message: InteractiveListMessage;
    }) {
        const conversation = await this.getConversationForSending(
            params.workspaceId,
            params.conversationId,
            params.userId,
            params.role
        );

        await SendPolicyService.assertCanSendManually({
            userId: params.userId,
            role: params.role,
            contact: conversation.contact
        });

        if (!isConversationWindowOpen(conversation.lastIncomingMessageAt)) {
            throw new Error(
                "La ventana de 24 horas está cerrada. La lista solo se puede mandar cuando el cliente ya escribió."
            );
        }

        const credentials = await this.getSendingCredentials(conversation);
        const payload = interactiveListPayload({
            to: conversation.contact.phone,
            message: params.message
        });

        const localMessage = await prisma.message.create({
            data: {
                workspaceId: params.workspaceId,
                conversationId: conversation.id,
                sentByUserId: params.userId,
                direction: MessageDirection.OUT,
                type: MessageType.INTERACTIVE,
                status: MessageStatus.SENDING,
                source: MessageSource.MANUAL,
                body: params.message.body,
                interactiveType: "list",
                metaPayload: payload
            }
        });

        try {
            const response = await axios.post(
                `${appConfig.graphBaseUrl}/${credentials.apiVersion}/${credentials.phoneNumberId}/messages`,
                payload,
                {
                    params: { access_token: credentials.accessToken },
                    timeout: 15000
                }
            );

            const wamid =
                Array.isArray(response.data?.messages) &&
                response.data.messages[0]?.id
                    ? String(response.data.messages[0].id)
                    : null;

            const updatedMessage = await prisma.message.update({
                where: { id: localMessage.id },
                data: {
                    status: MessageStatus.SENT,
                    wamid,
                    metaResponse: response.data
                }
            });

            await this.touchConversationAfterOutgoingMessage(
                conversation.id,
                updatedMessage.createdAt,
                conversation.assignedUserId
            );

            this.emitOutgoingMessage(
                params.workspaceId,
                conversation,
                updatedMessage
            );

            return updatedMessage;
        } catch (error) {
            const errorPayload = axios.isAxiosError(error)
                ? {
                      status: error.response?.status,
                      data: error.response?.data,
                      message: error.message
                  }
                : {
                      message:
                          error instanceof Error ? error.message : "Error desconocido"
                  };

            const failedMessage = await prisma.message.update({
                where: { id: localMessage.id },
                data: {
                    status: MessageStatus.FAILED,
                    metaResponse: errorPayload
                }
            });

            await this.touchConversationAfterOutgoingMessage(
                conversation.id,
                failedMessage.createdAt,
                conversation.assignedUserId
            );

            this.emitOutgoingMessage(
                params.workspaceId,
                conversation,
                failedMessage
            );

            throw new Error("No se pudo enviar la lista a Meta.");
        }
    }

    /**
     * Respuesta automática de un flujo precargado. La manda el sistema: source
     * AUTOMATIC y sin userId. Lleva texto, botones o lista según el flujo.
     */
    static async sendFlowReply(params: {
        workspaceId: string;
        conversationId: string;
        body: string;
        buttons: FlowButton[] | null;
        list: FlowList | null;
    }) {
        const conversation = await prisma.conversation.findFirst({
            where: {
                id: params.conversationId,
                workspaceId: params.workspaceId
            },
            include: { contact: true }
        });

        if (!conversation) {
            throw new Error("Conversación no encontrada.");
        }

        if (conversation.status !== ConversationStatus.OPEN) {
            throw new Error("La conversación está cerrada.");
        }

        if (conversation.contact.optOutAt || conversation.contact.pausedAt) {
            throw new Error("El contacto no admite mensajes.");
        }

        if (!isConversationWindowOpen(conversation.lastIncomingMessageAt)) {
            throw new Error("La ventana de 24 horas está cerrada.");
        }

        const credentials = await this.getSendingCredentials(conversation);
        const body = params.body.trim();

        if (body.length === 0) {
            throw new Error("La respuesta del flujo está vacía.");
        }

        const flowButtons = (params.buttons ?? []).map((button) => ({
            ...button,
            title: fitFlowButtonTitle(button.title)
        }));
        const hasButtons = flowButtons.length > 0;
        const hasList = Boolean(params.list && params.list.rows?.length > 0);

        let type: MessageType = MessageType.TEXT;
        let interactiveType: string | null = null;
        let payload: object;

        if (hasButtons) {
            type = MessageType.INTERACTIVE;
            interactiveType = "buttons";
            payload = interactivePayload({
                to: conversation.contact.phone,
                message: {
                    body,
                    footer: null,
                    buttons: flowButtons as InteractiveButtonMessage["buttons"]
                }
            });
        } else if (hasList) {
            type = MessageType.INTERACTIVE;
            interactiveType = "list";
            const list = params.list as FlowList;
            payload = interactiveListPayload({
                to: conversation.contact.phone,
                message: {
                    body,
                    footer: null,
                    buttonLabel: list.buttonLabel,
                    sectionTitle: list.sectionTitle || "Opciones",
                    rows: list.rows.map((row) => ({
                        id: row.id,
                        title: row.title,
                        description: row.description || null
                    }))
                } as InteractiveListMessage
            });
        } else {
            payload = {
                messaging_product: "whatsapp",
                recipient_type: "individual",
                to: conversation.contact.phone,
                type: "text",
                text: { preview_url: false, body }
            };
        }

        const localMessage = await prisma.message.create({
            data: {
                workspaceId: params.workspaceId,
                conversationId: conversation.id,
                sentByUserId: null,
                direction: MessageDirection.OUT,
                type,
                status: MessageStatus.SENDING,
                source: MessageSource.AUTOMATIC,
                body,
                interactiveType,
                metaPayload: toPrismaJson(payload)
            }
        });

        try {
            const response = await axios.post(
                `${appConfig.graphBaseUrl}/${credentials.apiVersion}/${credentials.phoneNumberId}/messages`,
                payload,
                {
                    params: { access_token: credentials.accessToken },
                    timeout: 15000
                }
            );

            const wamid =
                Array.isArray(response.data?.messages) &&
                response.data.messages[0]?.id
                    ? String(response.data.messages[0].id)
                    : null;

            const updatedMessage = await prisma.message.update({
                where: { id: localMessage.id },
                data: {
                    status: MessageStatus.SENT,
                    wamid,
                    metaResponse: response.data
                }
            });

            await this.touchConversationAfterOutgoingMessage(
                conversation.id,
                updatedMessage.createdAt,
                conversation.assignedUserId
            );

            this.emitOutgoingMessage(
                params.workspaceId,
                conversation,
                updatedMessage
            );

            return updatedMessage;
        } catch (error) {
            const errorPayload = axios.isAxiosError(error)
                ? {
                      status: error.response?.status,
                      data: error.response?.data,
                      message: error.message
                  }
                : {
                      message:
                          error instanceof Error ? error.message : "Error desconocido"
                  };

            const failedMessage = await prisma.message.update({
                where: { id: localMessage.id },
                data: {
                    status: MessageStatus.FAILED,
                    metaResponse: errorPayload
                }
            });

            await this.touchConversationAfterOutgoingMessage(
                conversation.id,
                failedMessage.createdAt,
                conversation.assignedUserId
            );

            this.emitOutgoingMessage(
                params.workspaceId,
                conversation,
                failedMessage
            );

            throw new Error("No se pudo enviar la respuesta del flujo a Meta.");
        }
    }

    static async sendWhatsAppFlowMessage(params: {
        workspaceId: string;
        conversationId: string;
        userId: string;
        role: UserRole;
        aiSuggestionId?: string;
        input: { flowId: string; body: string; cta: string; footer?: string };
    }) {
        const conversation = await this.getConversationForSending(
            params.workspaceId,
            params.conversationId,
            params.userId,
            params.role
        );
        await SendPolicyService.assertCanSendManually({
            userId: params.userId,
            role: params.role,
            contact: conversation.contact
        });
        if (params.aiSuggestionId) {
            const previous = await prisma.message.findUnique({ where: { aiSuggestionId: params.aiSuggestionId } });
            if (previous) return previous;
        }
        if (conversation.whatsappBlockedAt) throw new Error("Este contacto está bloqueado para mensajes de WhatsApp.");
        if (!isConversationWindowOpen(conversation.lastIncomingMessageAt)) {
            throw new Error("La ventana de 24 horas está cerrada. Usa una plantilla aprobada.");
        }

        const credentials = await this.getSendingCredentials(conversation);
        const publishedFlows = await WhatsAppCloudOperationsService.listPublishedFlows(
            params.workspaceId,
            credentials.whatsappAccountId
        );
        const flow = publishedFlows.find(({ id }) => id === params.input.flowId);
        if (!flow) throw new Error("El Flow ya no está publicado o no pertenece a esta cuenta de WhatsApp.");

        const body = params.input.body.trim();
        const cta = params.input.cta.trim();
        const footer = params.input.footer?.trim();
        if (!body || !cta) throw new Error("Completa el texto del mensaje y el botón.");
        const payload = {
            messaging_product: "whatsapp",
            recipient_type: "individual",
            to: conversation.contact.phone,
            type: "interactive",
            interactive: {
                type: "flow",
                ...(footer ? { footer: { text: footer } } : {}),
                body: { text: body },
                action: {
                    name: "flow",
                    parameters: {
                        flow_message_version: "3",
                        flow_id: flow.id,
                        flow_cta: cta
                    }
                }
            }
        };
        const localMessage = await prisma.message.create({
            data: {
                workspaceId: params.workspaceId,
                conversationId: conversation.id,
                sentByUserId: params.userId,
                direction: MessageDirection.OUT,
                type: MessageType.INTERACTIVE,
                status: MessageStatus.SENDING,
                source: MessageSource.MANUAL,
                aiSuggestionId: params.aiSuggestionId,
                aiModel: params.aiSuggestionId
                    ? (await prisma.aiSuggestion.findUnique({ where: { id: params.aiSuggestionId }, select: { model: true } }))?.model
                    : null,
                body,
                interactiveType: "flow",
                metaPayload: toPrismaJson({ flowId: flow.id, flowName: flow.name, payload })
            }
        });

        try {
            const response = await axios.post(
                `${appConfig.graphBaseUrl}/${credentials.apiVersion}/${credentials.phoneNumberId}/messages`,
                payload,
                { params: { access_token: credentials.accessToken }, timeout: 15000 }
            );
            const wamid = Array.isArray(response.data?.messages) && response.data.messages[0]?.id
                ? String(response.data.messages[0].id)
                : null;
            const sentMessage = await prisma.message.update({
                where: { id: localMessage.id },
                data: { status: MessageStatus.SENT, wamid, metaResponse: response.data }
            });
            await this.touchConversationAfterOutgoingMessage(conversation.id, sentMessage.createdAt, conversation.assignedUserId);
            this.emitOutgoingMessage(params.workspaceId, conversation, sentMessage);
            return sentMessage;
        } catch (error) {
            const errorPayload = axios.isAxiosError(error)
                ? { status: error.response?.status, data: error.response?.data, message: error.message }
                : { message: error instanceof Error ? error.message : "Error desconocido" };
            const failedMessage = await prisma.message.update({
                where: { id: localMessage.id },
                data: { status: MessageStatus.FAILED, metaResponse: errorPayload }
            });
            await this.touchConversationAfterOutgoingMessage(conversation.id, failedMessage.createdAt, conversation.assignedUserId);
            this.emitOutgoingMessage(params.workspaceId, conversation, failedMessage);
            throw new Error("No se pudo enviar el Flow a Meta.");
        }
    }

    private static emitOutgoingMessage(
        workspaceId: string,
        conversation: {
            id: string;
            assignedUserId: string | null;
            contact: {
                id: string;
                customName: string | null;
                profileName: string | null;
                phone: string;
            };
        },
        message: {
            id: string;
            wamid: string | null;
            direction: MessageDirection;
            type: MessageType;
            status: MessageStatus;
            source: MessageSource;
            /** Quién lo mandó, si fue una persona. */
            sentByUserId?: string | null;
            /** Enlace con la decisión de IA, si lo envió el modo automático. */
            aiSuggestionId?: string | null;
            isInternalNote?: boolean;
            body: string | null;
            metaResponse: unknown;
            createdAt: Date;
        }
    ) {
        /**
         * Una persona tomó el hilo: la IA deja de responder sola aquí hasta
         * que alguien la reactive. No aplica a notas internas (no salen).
         */
        if (message.source === MessageSource.MANUAL && !message.isInternalNote) {
            void AiAutoReplyService.pauseAfterHumanReply({
                workspaceId,
                conversationId: conversation.id,
                userId: message.sentByUserId || null
            });
        }

        /**
         * La nota local nunca se envía a Meta: se avisa a los navegadores
         * pero no tiene sentido auditarla como envío.
         */
        if (message.status !== MessageStatus.CREATED) {
            const failed = message.status === MessageStatus.FAILED;
            const detail = describeMetaError(message.metaResponse);

            /**
             * Antes, un mensaje que fallaba solo cambiaba de estado en la
             * conversación y el motivo quedaba guardado en metaResponse,
             * invisible para el operador. Aquí queda en la bitácora.
             */
            void LogService.create({
                workspaceId,
                level: failed ? LogLevel.ERROR : LogLevel.INFO,
                module: LogModule.MESSAGE,
                action: failed ? "MESSAGE_FAILED" : "MESSAGE_SENT",
                message: failed
                    ? detail || "No se pudo enviar el mensaje a Meta."
                    : `Mensaje enviado a ${conversation.contact.phone}.`,
                payload: {
                    messageId: message.id,
                    type: message.type,
                    to: conversation.contact.phone,
                    wamid: message.wamid,
                    status: message.status,
                    error: detail
                }
            }).catch((error) => {
                console.error("No se pudo registrar el envío en la bitácora:", error);
            });
        }

        emitToWorkspaceAndUsers(
            workspaceId,
            [conversation.assignedUserId],
            "conversation:message",
            {
                conversationId: conversation.id,
                assignedUserId: conversation.assignedUserId,
                contact: {
                    id: conversation.contact.id,
                    name:
                        conversation.contact.customName ||
                        conversation.contact.profileName ||
                        conversation.contact.phone,
                    phone: conversation.contact.phone
                },
                message: {
                    id: message.id,
                    wamid: message.wamid,
                    direction: message.direction,
                    type: message.type,
                    status: message.status,
                    source: message.source,
                    aiSuggestionId: message.aiSuggestionId || null,
                    isInternalNote: Boolean(message.isInternalNote),
                    body: message.body,
                    createdAt: message.createdAt.toISOString()
                }
            }
        );
    }
    /**
     * Autoriza una acción sobre el hilo: el admin puede con cualquier
     * conversación de su workspace y el agente solo con las asignadas a él.
     */
    private static async getConversationForModeration(
        workspaceId: string,
        conversationId: string,
        actor: { id: string; role: UserRole }
    ) {
        const agentScope = actor.role === UserRole.AGENT
            ? await assignedAgentConversationWhere(workspaceId, actor.id)
            : {};
        const conversation = await prisma.conversation.findFirst({
            where: {
                id: conversationId,
                workspaceId,
                ...agentScope
            }
        });

        if (!conversation) {
            throw new Error("Conversación no encontrada.");
        }

        return conversation;
    }

    /**
     * Oculta un mensaje del hilo. No se borra de la base: el admin puede
     * verlo y restaurarlo.
     */
    static async deleteMessage(params: {
        workspaceId: string;
        conversationId: string;
        messageId: string;
        actor: { id: string; role: UserRole };
    }) {
        await this.getConversationForModeration(
            params.workspaceId,
            params.conversationId,
            params.actor
        );

        const message = await prisma.message.findFirst({
            where: {
                id: params.messageId,
                conversationId: params.conversationId,
                workspaceId: params.workspaceId
            }
        });

        if (!message) {
            throw new Error("Mensaje no encontrado.");
        }

        await prisma.message.update({
            where: {
                id: message.id
            },
            data: {
                deletedAt: new Date()
            }
        });

        await LogService.create({
            workspaceId: params.workspaceId,
            level: LogLevel.INFO,
            module: LogModule.MESSAGE,
            action: "MESSAGE_DELETED",
            message: "Mensaje oculto del chat (se puede restaurar).",
            payload: {
                messageId: message.id,
                conversationId: params.conversationId,
                actorId: params.actor.id,
                role: params.actor.role
            }
        });
    }

    static async restoreMessage(params: {
        workspaceId: string;
        conversationId: string;
        messageId: string;
        actor: { id: string; role: UserRole };
    }) {
        await this.getConversationForModeration(
            params.workspaceId,
            params.conversationId,
            params.actor
        );

        const message = await prisma.message.findFirst({
            where: {
                id: params.messageId,
                conversationId: params.conversationId,
                workspaceId: params.workspaceId
            }
        });

        if (!message) {
            throw new Error("Mensaje no encontrado.");
        }

        await prisma.message.update({
            where: {
                id: message.id
            },
            data: {
                deletedAt: null
            }
        });

        await LogService.create({
            workspaceId: params.workspaceId,
            level: LogLevel.INFO,
            module: LogModule.MESSAGE,
            action: "MESSAGE_RESTORED",
            message: "Mensaje restaurado en el chat.",
            payload: {
                messageId: message.id,
                conversationId: params.conversationId,
                actorId: params.actor.id
            }
        });
    }

    /**
     * Envía una imagen, video, audio o documento dentro de la ventana de
     * 24 horas.
     *
     * El archivo se guarda primero en el almacenamiento local para que
     * aparezca en el hilo aunque Meta falle, y después se sube a Meta para
     * obtener el `media id` con el que se envía.
     */
    static async sendMediaMessage(params: SendMediaMessageParams) {
        let convertedPath: string | null = null;
        try {
            const conversation = await this.getConversationForSending(
                params.workspaceId,
                params.conversationId,
                params.userId,
                params.role
            );
            await SendPolicyService.assertCanSendManually({
                userId: params.userId,
                role: params.role,
                contact: conversation.contact
            });
            if (!isConversationWindowOpen(conversation.lastIncomingMessageAt)) {
                throw new Error("La ventana de 24 horas está cerrada. Usa una plantilla aprobada.");
            }
            const originalStat = fs.statSync(params.file.path);
            if (originalStat.size > appConfig.mediaMaxBytes) {
                throw new Error("El archivo supera el límite de análisis de seguridad.");
            }
            const originalBuffer = fs.readFileSync(params.file.path);
            const originalScan = await scanMediaBuffer(originalBuffer);
            const normalizeAudio = params.voiceNote || requiresWhatsAppAudioConversion(params.file);
            const normalizedParams = normalizeAudio
                ? { ...params, file: await encodeWhatsAppAudio(params.file) }
                : params;
            if (normalizedParams.file.path !== params.file.path) {
                convertedPath = normalizedParams.file.path;
            }
            return await this.dispatchMediaMessage(
                normalizedParams,
                normalizedParams.file.path === params.file.path ? originalScan : undefined
            );
        } finally {
            /**
             * El temporal de multer se borra siempre, incluso cuando el
             * envío se rechaza antes de subir (ventana cerrada, formato
             * no permitido, archivo demasiado grande).
             */
            await Promise.all(
                [params.file.path, convertedPath]
                    .filter((filePath): filePath is string => Boolean(filePath))
                    .map((filePath) => fs.promises.unlink(filePath).catch(() => undefined))
            );
        }
    }

    private static async dispatchMediaMessage(params: SendMediaMessageParams, priorScan?: CleanMediaScan) {
        const conversation = await this.getConversationForSending(
            params.workspaceId,
            params.conversationId,
            params.userId,
            params.role
        );

        await SendPolicyService.assertCanSendManually({
            userId: params.userId,
            role: params.role,
            contact: conversation.contact
        });

        if (!isConversationWindowOpen(conversation.lastIncomingMessageAt)) {
            throw new Error(
                "La ventana de 24 horas está cerrada. Usa una plantilla aprobada."
            );
        }

        const classified = classifyUpload({
            mimeType: params.file.mimetype,
            filename: sanitizeFilename(params.file.originalname, "archivo")
        });

        if (!classified.ok) {
            throw new Error(classified.reason);
        }

        const upload = classified.value;
        const buffer = fs.readFileSync(params.file.path);

        if (buffer.length > upload.maxBytes) {
            throw new Error(
                `El archivo pesa ${(buffer.length / 1024 / 1024).toFixed(1)} MB y el límite para ` +
                    `${upload.type.toLowerCase()} es ${Math.round(upload.maxBytes / 1024 / 1024)} MB.`
            );
        }

        if (upload.type === MessageType.STICKER) {
            const filename = sanitizeFilename(params.file.originalname, "sticker.webp");
            if (!filename.toLowerCase().endsWith(".webp")) {
                throw new Error("El sticker debe ser un archivo WebP.");
            }
            const stickerValidation = validateStaticWebpSticker(buffer);
            if (!stickerValidation.ok) throw new Error(stickerValidation.reason);
        }

        const scan = priorScan || await scanMediaBuffer(buffer);

        const credentials = await this.getSendingCredentials(conversation);

        const caption = upload.type === MessageType.STICKER ? null : params.caption?.trim() || null;

        const localMessage = await prisma.message.create({
            data: {
                workspaceId: params.workspaceId,
                conversationId: conversation.id,
                sentByUserId: params.userId,
                direction: MessageDirection.OUT,
                type: upload.type,
                status: MessageStatus.SENDING,
                source: MessageSource.MANUAL,
                body: caption || `[${upload.type}]`,
                mimeType: upload.mimeType,
                mediaFilename: upload.filename,
                mediaScanStatus: MediaScanStatus.CLEAN,
                mediaScannedAt: new Date(),
                mediaSha256: scan.sha256
            }
        });

        const extension =
            extensionFromMime(upload.mimeType) ||
            path.extname(upload.filename).toLowerCase();

        const relativePath = buildMediaRelativePath({
            workspaceId: params.workspaceId,
            messageId: localMessage.id,
            extension
        });

        await storeMediaFile(relativePath, buffer);

        await prisma.message.update({
            where: {
                id: localMessage.id
            },
            data: {
                mediaPath: relativePath,
                mediaSize: buffer.length,
                mediaDownloadedAt: new Date()
            }
        });

        const failWith = async (error: unknown) => {
            const errorPayload = axios.isAxiosError(error)
                ? {
                      status: error.response?.status,
                      data: error.response?.data,
                      message: error.message
                  }
                : {
                      message:
                          error instanceof Error
                              ? error.message
                              : "Error desconocido"
                  };

            const failedMessage = await prisma.message.update({
                where: {
                    id: localMessage.id
                },
                data: {
                    status: MessageStatus.FAILED,
                    metaResponse: toPrismaJson(errorPayload)
                }
            });

            await this.touchConversationAfterOutgoingMessage(
                conversation.id,
                failedMessage.createdAt,
                conversation.assignedUserId
            );

            this.emitOutgoingMessage(
                params.workspaceId,
                conversation,
                failedMessage
            );

            return failedMessage;
        };

        try {
            const mediaId = await uploadMediaToMeta({
                phoneNumberId: credentials.phoneNumberId,
                apiVersion: credentials.apiVersion,
                accessToken: credentials.accessToken,
                buffer,
                mimeType: upload.mimeType,
                filename: upload.filename
            });

            const payload = buildMediaMessagePayload({
                to: conversation.contact.phone,
                type: upload.type,
                mediaId,
                caption,
                filename: upload.filename,
                // El AAC en MP4 es un audio reproducible normal; WhatsApp
                // solo presenta como nota de voz los archivos OGG/Opus.
                voiceNote: false
            });

            const response = await axios.post(
                `${appConfig.graphBaseUrl}/${credentials.apiVersion}/${credentials.phoneNumberId}/messages`,
                payload,
                {
                    params: {
                        access_token: credentials.accessToken
                    },
                    timeout: 30000
                }
            );

            const wamid =
                Array.isArray(response.data?.messages) &&
                response.data.messages[0]?.id
                    ? String(response.data.messages[0].id)
                    : null;

            const updatedMessage = await prisma.message.update({
                where: {
                    id: localMessage.id
                },
                data: {
                    status: MessageStatus.SENT,
                    wamid,
                    mediaId,
                    metaResponse: toPrismaJson({
                        mediaId,
                        response: response.data
                    })
                }
            });

            await this.touchConversationAfterOutgoingMessage(
                conversation.id,
                updatedMessage.createdAt,
                conversation.assignedUserId
            );

            this.emitOutgoingMessage(
                params.workspaceId,
                conversation,
                updatedMessage
            );

            return updatedMessage;
        } catch (error) {
            await failWith(error);

            throw new Error(
                error instanceof Error
                    ? error.message
                    : "No se pudo enviar el archivo a Meta."
            );
        }
    }

    /**
     * Resuelve con qué número se envía en una conversación. El token sale
     * de la WABA y el `phone_number_id` del número asignado al hilo.
     */
    private static async getSendingCredentials(conversation: {
        workspaceId: string;
        whatsappNumberId: string;
    }): Promise<NumberCredentials> {
        const number = await WhatsAppNumberService.getById(
            conversation.workspaceId,
            conversation.whatsappNumberId
        );

        if (!number) {
            throw new Error(
                "El número de esta conversación ya no está disponible en la cuenta."
            );
        }

        if (!number.isActive) {
            throw new Error(
                "Este número está desactivado. Actívalo o usa otro para responder."
            );
        }

        return WhatsAppNumberService.credentialsFor(number);
    }

    private static async getConversationForSending(
        workspaceId: string,
        conversationId: string,
        userId: string,
        role: UserRole
    ) {
        const me =
            role === UserRole.AGENT
                ? await prisma.user.findUnique({
                      where: { id: userId },
                      select: { allowedNumberIds: true }
                  })
                : null;
        const allowedNumberIds = me?.allowedNumberIds ?? [];

        const conversation = await prisma.conversation.findFirst({
            where: {
                id: conversationId,
                workspaceId,
                ...(role === UserRole.AGENT
                    ? {
                          assignedUserId: userId,
                          ...(allowedNumberIds.length > 0
                              ? { whatsappNumberId: { in: allowedNumberIds } }
                              : {})
                      }
                    : {})
            },
            include: {
                contact: true
            }
        });

        if (!conversation) {
            throw new Error("Conversación no encontrada.");
        }

        if (conversation.status !== ConversationStatus.OPEN) {
            throw new Error("No puedes enviar mensajes en una conversación cerrada.");
        }

        return conversation;
    }

    private static async touchConversationAfterOutgoingMessage(
        conversationId: string,
        lastMessageAt: Date,
        assignedUserId: string | null
    ) {
        await prisma.conversation.update({
            where: {
                id: conversationId
            },
            data: {
                lastMessageAt,
                operationalStatus: assignedUserId
                    ? ConversationOperationalStatus.IN_PROGRESS
                    : ConversationOperationalStatus.UNASSIGNED
            }
        });
    }
}
