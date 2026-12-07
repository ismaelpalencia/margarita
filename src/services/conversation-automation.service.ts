import { LogLevel, LogModule } from "@prisma/client";

import { prisma } from "../config/prisma";
import { LogService } from "./log.service";

export class ConversationAutomationService {
    /** Reabre la ventana de prueba de reglas y abandona cualquier flujo guiado en curso. */
    static async resetKeywordRules(workspaceId: string, conversationId: string): Promise<boolean> {
        const resetAt = new Date();
        const reset = await prisma.$transaction(async (tx) => {
            const updated = await tx.conversation.updateMany({
                where: { id: conversationId, workspaceId },
                data: { keywordFlowResetAt: resetAt }
            });
            if (!updated.count) return false;

            await tx.guidedFlowRun.deleteMany({ where: { workspaceId, conversationId } });
            return true;
        });
        if (!reset) return false;

        await LogService.create({
            workspaceId,
            level: LogLevel.INFO,
            module: LogModule.AI,
            action: "AI_KEYWORD_RULES_RESET",
            message: "Se reinició la prueba de reglas por palabra/frase para una conversación.",
            payload: { conversationId }
        }).catch(() => undefined);

        return true;
    }
}
