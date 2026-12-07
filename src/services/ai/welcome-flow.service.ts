import { LogLevel, LogModule, MessageDirection } from "@prisma/client";

import { prisma } from "../../config/prisma";
import { LogService } from "../log.service";
import { MessageService } from "../message.service";

/** Envía una sola bienvenida, solo al primer mensaje entrante de la conversación. */
export class AiWelcomeFlowService {
    static async trySend(params: {
        workspaceId: string;
        whatsappNumberId: string;
        conversationId: string;
        inboundMessageId: string;
        text: string;
    }): Promise<boolean> {
        const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[¡!¿?.,;:]/g, " ").replace(/\s+/g, " ").trim();
        const incoming = normalize(params.text);
        if (!incoming) return false;
        const priorInbound = await prisma.message.findFirst({
            where: {
                conversationId: params.conversationId,
                direction: MessageDirection.IN,
                id: { not: params.inboundMessageId }
            },
            select: { id: true }
        });
        if (priorInbound) return false;

        const config = await prisma.aiWelcomeFlow.findFirst({
            where: {
                workspaceId: params.workspaceId,
                whatsappNumberId: params.whatsappNumberId,
                isActive: true,
                whatsappNumber: {
                    isActive: true,
                    whatsappAccount: { isActive: true }
                }
            }
        });
        if (!config) return false;
        if (!config.triggerKeywords.some((trigger) => normalize(trigger) === incoming)) return false;

        try {
            await MessageService.sendAutomaticReply({
                workspaceId: params.workspaceId,
                conversationId: params.conversationId,
                body: config.message,
                welcomeInboundMessageId: params.inboundMessageId,
                aiModel: null,
                flow: { id: config.flowId, name: config.flowName, cta: config.flowCta }
            });
        } catch (error) {
            /** Si ya existe registro local, Meta pudo recibirlo: no lanzar una segunda respuesta. */
            const attempted = await prisma.message.findUnique({
                where: { aiWelcomeInboundMessageId: params.inboundMessageId },
                select: { id: true }
            });
            if (!attempted) throw error;
            await LogService.create({
                workspaceId: params.workspaceId,
                level: LogLevel.ERROR,
                module: LogModule.AI,
                action: "AI_WELCOME_FLOW_SEND_FAILED",
                message: "El envío de bienvenida falló después de crear su registro; no se envió otra respuesta para evitar duplicados.",
                payload: { conversationId: params.conversationId, messageId: attempted.id, flowId: config.flowId }
            }).catch(() => undefined);
            return true;
        }

        await LogService.create({
            workspaceId: params.workspaceId,
            level: LogLevel.INFO,
            module: LogModule.AI,
            action: "AI_WELCOME_FLOW_SENT",
            message: "Se envió el mensaje de bienvenida con Flow.",
            payload: {
                conversationId: params.conversationId,
                whatsappNumberId: params.whatsappNumberId,
                flowId: config.flowId
            }
        }).catch(() => undefined);
        return true;
    }
}
