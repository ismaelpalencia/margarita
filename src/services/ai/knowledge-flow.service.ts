import { AiMode } from "@prisma/client";

import { appConfig } from "../../config/app.config";
import { prisma } from "../../config/prisma";
import { KnowledgeService } from "./knowledge";
import { AiSettingsService } from "./settings.service";

/** Resuelve únicamente asociaciones explícitas FAQ → Flow de la WABA activa. */
export class AiKnowledgeFlowService {
    static async hasMappedAction(params: {
        workspaceId: string;
        whatsappNumberId: string;
        text: string;
        numberEnabled: boolean;
    }): Promise<boolean> {
        if (!params.numberEnabled || !params.text.trim() || !appConfig.ai.enabled) return false;
        const settings = await AiSettingsService.get(params.workspaceId);
        if (!settings.enabled || settings.mode === AiMode.OFF) return false;

        const number = await prisma.whatsAppNumber.findFirst({
            where: {
                id: params.whatsappNumberId,
                isActive: true,
                aiEnabled: true,
                whatsappAccount: { workspaceId: params.workspaceId, isActive: true }
            },
            select: { whatsappAccountId: true, ragEnabled: true }
        });
        if (!number || (number.ragEnabled && appConfig.ai.rag.enabled)) return false;

        const entries = await KnowledgeService.rank(
            params.workspaceId,
            params.text,
            appConfig.ai.maxKnowledgeEntries
        );
        if (entries.length !== 1) return false;

        const mapping = await prisma.aiKnowledgeFlow.findFirst({
            where: {
                workspaceId: params.workspaceId,
                knowledgeEntryId: entries[0].id,
                whatsappAccountId: number.whatsappAccountId
            },
            select: { id: true }
        });
        return Boolean(mapping);
    }
}
