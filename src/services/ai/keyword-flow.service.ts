import { LogLevel, LogModule, MessageDirection } from "@prisma/client";

import { prisma } from "../../config/prisma";
import { LogService } from "../log.service";
import { MessageService } from "../message.service";
import { keywordTriggerMatches } from "./keyword-trigger";
import { LeadCaptureService } from "../lead-capture.service";

/** Ejecuta una sola regla en el primer mensaje entrante del hilo o desde su último reinicio de prueba. */
export class AiKeywordFlowService {
    static async trySend(params: {
        workspaceId: string;
        whatsappNumberId: string;
        conversationId: string;
        inboundMessageId: string;
        text: string;
    }): Promise<boolean> {
        if (!params.text.trim()) return false;

        const conversation = await prisma.conversation.findFirst({
            where: {
                id: params.conversationId,
                workspaceId: params.workspaceId,
                whatsappNumberId: params.whatsappNumberId
            },
            select: { keywordFlowResetAt: true }
        });
        if (!conversation) return false;

        const resetAt = conversation.keywordFlowResetAt;
        const firstInbound = await prisma.message.findFirst({
            where: {
                conversationId: params.conversationId,
                direction: MessageDirection.IN,
                ...(resetAt ? { webhookReceivedAt: { gt: resetAt } } : {})
            },
            orderBy: resetAt
                ? [{ webhookReceivedAt: "asc" }, { id: "asc" }]
                : [{ createdAt: "asc" }, { id: "asc" }],
            select: { id: true }
        });
        if (firstInbound?.id !== params.inboundMessageId) {
            if (resetAt) {
                await LogService.create({
                    workspaceId: params.workspaceId,
                    level: LogLevel.INFO,
                    module: LogModule.AI,
                    action: "AI_KEYWORD_RULES_TEST_SKIPPED",
                    message: "La prueba de reglas no procesó este mensaje porque no fue el primer mensaje recibido después del reinicio.",
                    payload: { conversationId: params.conversationId, whatsappNumberId: params.whatsappNumberId }
                }).catch(() => undefined);
            }
            return false;
        }

        const rules = await prisma.aiKeywordFlow.findMany({
            where: {
                workspaceId: params.workspaceId,
                whatsappNumberId: params.whatsappNumberId,
                isActive: true,
                whatsappNumber: {
                    isActive: true,
                    whatsappAccount: { isActive: true }
                }
            },
            orderBy: [{ normalizedTrigger: "asc" }, { id: "asc" }]
        });
        const matchingRule = rules
            .filter((rule) => keywordTriggerMatches(params.text, rule.normalizedTrigger))
            .sort((a, b) => b.normalizedTrigger.length - a.normalizedTrigger.length || a.normalizedTrigger.localeCompare(b.normalizedTrigger, "es") || a.id.localeCompare(b.id))[0];
        if (!matchingRule) {
            if (resetAt) {
                await LogService.create({
                    workspaceId: params.workspaceId,
                    level: LogLevel.INFO,
                    module: LogModule.AI,
                    action: "AI_KEYWORD_RULES_TEST_NO_MATCH",
                    message: "La prueba evaluó el primer mensaje después del reinicio y no encontró una regla activa coincidente.",
                    payload: { conversationId: params.conversationId, whatsappNumberId: params.whatsappNumberId, activeRuleCount: rules.length }
                }).catch(() => undefined);
            }
            return false;
        }

        try {
            const captureUrl = matchingRule.leadCapturePageId
                ? await LeadCaptureService.createLink({ workspaceId: params.workspaceId, pageId: matchingRule.leadCapturePageId, conversationId: params.conversationId, inboundMessageId: params.inboundMessageId })
                : null;
            const replyBody = captureUrl
                ? `${matchingRule.message}\n\nCompleta tu solicitud aquí: ${captureUrl}`
                : matchingRule.message;
            if (replyBody.length > 1024) throw new Error("El texto y el enlace de solicitud superan el límite de WhatsApp. Acorta el mensaje de la regla.");
            await MessageService.sendAutomaticReply({
                workspaceId: params.workspaceId,
                conversationId: params.conversationId,
                body: replyBody,
                welcomeInboundMessageId: params.inboundMessageId,
                aiModel: null,
                flow: { id: matchingRule.flowId, name: matchingRule.flowName, cta: matchingRule.flowCta }
            });
        } catch (error) {
            const attempted = await prisma.message.findUnique({
                where: { aiWelcomeInboundMessageId: params.inboundMessageId },
                select: { id: true }
            });
            await LogService.create({
                workspaceId: params.workspaceId,
                level: LogLevel.ERROR,
                module: LogModule.AI,
                action: "AI_KEYWORD_FLOW_SEND_FAILED",
                message: "Falló el envío de la respuesta de campaña; no se intentará otra ruta para este mensaje.",
                payload: { conversationId: params.conversationId, messageId: attempted?.id ?? null, ruleId: matchingRule.id, error: error instanceof Error ? error.message : String(error) }
            }).catch(() => undefined);
            return true;
        }

        await LogService.create({
            workspaceId: params.workspaceId,
            level: LogLevel.INFO,
            module: LogModule.AI,
            action: "AI_KEYWORD_FLOW_SENT",
            message: "Se envió la respuesta de campaña con WhatsApp Flow.",
            payload: {
                conversationId: params.conversationId,
                whatsappNumberId: params.whatsappNumberId,
                ruleId: matchingRule.id,
                trigger: matchingRule.trigger,
                flowId: matchingRule.flowId
            }
        }).catch(() => undefined);
        return true;
    }
}
