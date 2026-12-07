import { AiSuggestionStatus } from "@prisma/client";
import { Request, Response } from "express";

import { AiSuggestionService } from "../services/ai/suggestion.service";
import { MessageService } from "../services/message.service";
import { prisma } from "../config/prisma";
import { getRequiredParam } from "../utils/request";

/**
 * Decisiones sobre un borrador de IA desde la bandeja.
 *
 * Se comparte entre admin y agente porque la acción es la misma; lo único
 * que cambia es a dónde se regresa. Usar el borrador no envía nada: solo
 * lo marca y precarga el compositor para que una persona lo revise.
 */
export class AiSuggestionController {
    static sendFlow(basePath: string) {
        return async (req: Request, res: Response) => {
            const conversationId = getRequiredParam(req, "id");
            const suggestionId = getRequiredParam(req, "suggestionId");
            try {
                const suggestion = await prisma.aiSuggestion.findFirst({
                    where: { id: suggestionId, workspaceId: req.user!.workspaceId, conversationId, status: AiSuggestionStatus.PENDING }
                });
                if (!suggestion || suggestion.handoff || !suggestion.whatsappFlowId || !suggestion.whatsappFlowCta || !suggestion.body.trim()) {
                    throw new Error("Este borrador no tiene una respuesta con Flow disponible.");
                }
                if (suggestion.body.length > 1024) throw new Error("La respuesta supera el límite del mensaje interactivo. Usa el borrador como texto.");
                await MessageService.sendWhatsAppFlowMessage({
                    workspaceId: req.user!.workspaceId,
                    conversationId,
                    userId: req.user!.id,
                    role: req.user!.role,
                    aiSuggestionId: suggestion.id,
                    input: { flowId: suggestion.whatsappFlowId, body: suggestion.body, cta: suggestion.whatsappFlowCta }
                });
                await AiSuggestionService.markDecided({ workspaceId: req.user!.workspaceId, conversationId, suggestionId, status: "ACCEPTED", userId: req.user!.id });
                return res.redirect(`${basePath}/${conversationId}?success=ai_flow_sent`);
            } catch (error) {
                const query = error instanceof Error && error.message.includes("supera el límite") ? "ai_flow_length" : "ai_flow";
                return res.redirect(`${basePath}/${conversationId}?error=${query}`);
            }
        };
    }

    private static async decide(
        req: Request,
        res: Response,
        params: {
            basePath: string;
            status:
                | "ACCEPTED"
                | "DISCARDED";
        }
    ) {
        const conversationId = getRequiredParam(req, "id");
        const suggestionId = getRequiredParam(req, "suggestionId");

        try {
            await AiSuggestionService.markDecided({
                workspaceId: req.user!.workspaceId,
                conversationId,
                suggestionId,
                status: params.status,
                userId: req.user!.id
            });

            if (params.status === AiSuggestionStatus.DISCARDED) {
                return res.redirect(
                    `${params.basePath}/${conversationId}?success=ai_discarded`
                );
            }

            /**
             * El id viaja en la URL para precargar el compositor con el
             * texto exacto que se aprobó. No es información sensible y
             * evita guardar estado de sesión para algo tan corto.
             */
            return res.redirect(
                `${params.basePath}/${conversationId}?ai=${encodeURIComponent(
                    suggestionId
                )}`
            );
        } catch {
            return res.redirect(
                `${params.basePath}/${conversationId}?error=ai`
            );
        }
    }

    static use(basePath: string) {
        return (req: Request, res: Response) =>
            AiSuggestionController.decide(req, res, {
                basePath,
                status: AiSuggestionStatus.ACCEPTED
            });
    }

    static discard(basePath: string) {
        return (req: Request, res: Response) =>
            AiSuggestionController.decide(req, res, {
                basePath,
                status: AiSuggestionStatus.DISCARDED
            });
    }
}
