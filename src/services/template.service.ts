import axios from "axios";
import { LogLevel, LogModule, Prisma } from "@prisma/client";

import { prisma } from "../config/prisma";
import { decryptSecret } from "../utils/crypto";
import { appConfig } from "../config/app.config";
import { LogService } from "./log.service";
import {
    buildTemplateComponents,
    NewTemplateInput
} from "../utils/template";
import { WhatsAppAccountContextService } from "./whatsapp-account-context.service";

type MetaTemplate = {
    id?: string;
    name?: string;
    language?: string;
    category?: string;
    status?: string;
    components?: unknown;
    quality_score?: string | { score?: string };
};

function toPrismaJson(value: unknown): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

async function accountFor(workspaceId: string, whatsappAccountId?: string) {
    if (!whatsappAccountId) return WhatsAppAccountContextService.requireSingleActiveAccount(workspaceId);
    const account = await prisma.whatsAppAccount.findFirst({
        where: { id: whatsappAccountId, workspaceId, isActive: true }
    });
    if (!account) throw new Error("La cuenta de WhatsApp seleccionada no está disponible.");
    return account;
}

export class TemplateService {
    static async getTemplateQuality(workspaceId: string, whatsappAccountId?: string) {
        const account = await accountFor(workspaceId, whatsappAccountId);
        const accessToken = decryptSecret(account.accessToken);
        const response = await axios.get(
            `${appConfig.graphBaseUrl}/${account.apiVersion}/${account.businessAccountId}/message_templates`,
            { params: { fields: "id,name,language,status,quality_score", limit: 100 }, headers: { Authorization: `Bearer ${accessToken}` }, timeout: 15000 }
        );
        const templates = Array.isArray(response.data?.data) ? response.data.data as MetaTemplate[] : [];
        return templates.filter((template) => template.name && template.language).map((template) => ({
            name: template.name!,
            language: template.language!,
            status: template.status || "UNKNOWN",
            qualityScore: typeof template.quality_score === "string" ? template.quality_score : template.quality_score?.score || "UNKNOWN"
        }));
    }

    static async listTemplates(workspaceId: string, whatsappAccountId?: string) {
        const account = await accountFor(workspaceId, whatsappAccountId);
        return prisma.template.findMany({
            where: {
                workspaceId,
                whatsappAccountId: account.id,
                status: { not: "NOT_FOUND" }
            },
            orderBy: [
                {
                    status: "asc"
                },
                {
                    name: "asc"
                }
            ]
        });
    }

    static async listApprovedTemplates(workspaceId: string, whatsappAccountId?: string) {
        const account = await accountFor(workspaceId, whatsappAccountId);
        return this.listApprovedTemplatesForAccount(workspaceId, account.id);
    }

    static async listApprovedTemplatesForConversation(workspaceId: string, conversationId: string) {
        const conversation = await prisma.conversation.findFirst({
            where: { id: conversationId, workspaceId },
            select: { whatsappNumberId: true }
        });
        if (!conversation) throw new Error("Conversación no encontrada.");

        const number = await prisma.whatsAppNumber.findFirst({
            where: {
                id: conversation.whatsappNumberId,
                whatsappAccount: { workspaceId, isActive: true }
            },
            select: { whatsappAccountId: true }
        });
        if (!number) throw new Error("La conversación no tiene una cuenta de WhatsApp activa.");

        return this.listApprovedTemplatesForAccount(workspaceId, number.whatsappAccountId);
    }

    static async listApprovedTemplatesForNumber(workspaceId: string, whatsappNumberId: string) {
        const number = await prisma.whatsAppNumber.findFirst({
            where: {
                id: whatsappNumberId,
                whatsappAccount: { workspaceId, isActive: true }
            },
            select: { whatsappAccountId: true }
        });
        if (!number) throw new Error("Número de WhatsApp no encontrado o inactivo.");

        return this.listApprovedTemplatesForAccount(workspaceId, number.whatsappAccountId);
    }

    private static listApprovedTemplatesForAccount(workspaceId: string, whatsappAccountId: string) {
        return prisma.template.findMany({
            where: {
                workspaceId,
                whatsappAccountId,
                status: "APPROVED"
            },
            orderBy: {
                name: "asc"
            }
        });
    }

    /**
     * Alias para mantener compatibilidad con tu AdminTemplatesController actual.
     */
    static async syncTemplates(workspaceId: string, whatsappAccountId?: string) {
        return this.syncTemplatesFromMeta(workspaceId, whatsappAccountId);
    }

    static async createTemplate(workspaceId: string, input: NewTemplateInput, whatsappAccountId?: string) {
        const account = await accountFor(workspaceId, whatsappAccountId);

        const components = buildTemplateComponents(input);

        try {
            const response = await axios.post(
                `${appConfig.graphBaseUrl}/${account.apiVersion}/${account.businessAccountId}/message_templates`,
                {
                    name: input.name,
                    language: input.language,
                    category: input.category,
                    components
                },
                {
                    params: { access_token: decryptSecret(account.accessToken) },
                    timeout: 15000
                }
            );

            const template = await prisma.template.upsert({
                where: {
                    whatsappAccountId_name_language: {
                        whatsappAccountId: account.id,
                        name: input.name,
                        language: input.language
                    }
                },
                update: {
                    metaTemplateId: response.data?.id || null,
                    category: response.data?.category || input.category,
                    status: response.data?.status || "PENDING",
                    components: toPrismaJson(response.data?.components || components),
                    lastSyncedAt: new Date()
                },
                create: {
                    workspaceId,
                    whatsappAccountId: account.id,
                    metaTemplateId: response.data?.id || null,
                    name: input.name,
                    language: input.language,
                    category: response.data?.category || input.category,
                    status: response.data?.status || "PENDING",
                    components: toPrismaJson(response.data?.components || components),
                    lastSyncedAt: new Date()
                }
            });

            await LogService.create({
                workspaceId,
                level: LogLevel.INFO,
                module: LogModule.META,
                action: "TEMPLATE_CREATED",
                message: "Se creó una plantilla en Meta.",
                payload: { templateId: template.id, name: template.name }
            }).catch(() => undefined);

            return template;
        } catch (error) {
            const message = axios.isAxiosError(error)
                ? error.response?.data?.error?.message || error.message
                : error instanceof Error
                  ? error.message
                  : "No se pudo crear la plantilla.";

            throw new Error(message);
        }
    }

    static async deleteTemplate(workspaceId: string, templateId: string, whatsappAccountId?: string) {
        const template = await prisma.template.findFirst({
            where: { id: templateId, workspaceId, ...(whatsappAccountId ? { whatsappAccountId } : {}) },
            include: { whatsappAccount: true }
        });

        if (!template) {
            throw new Error("Plantilla no encontrada.");
        }

        if (template.whatsappAccount?.isActive) {
            await axios.delete(
                `${appConfig.graphBaseUrl}/${template.whatsappAccount.apiVersion}/${template.whatsappAccount.businessAccountId}/message_templates`,
                {
                    params: {
                        access_token: decryptSecret(template.whatsappAccount.accessToken),
                        name: template.name
                    },
                    timeout: 15000
                }
            );
        }

        await prisma.template.delete({ where: { id: template.id } });

        await LogService.create({
            workspaceId,
            level: LogLevel.WARN,
            module: LogModule.META,
            action: "TEMPLATE_DELETED",
            message: "Se eliminó una plantilla.",
            payload: { templateId: template.id, name: template.name }
        }).catch(() => undefined);
    }

    static async syncTemplatesFromMeta(workspaceId: string, whatsappAccountId?: string) {
        const account = await accountFor(workspaceId, whatsappAccountId);

        try {
            const endpoint = `${appConfig.graphBaseUrl}/${account.apiVersion}/${account.businessAccountId}/message_templates`;
            const accessToken = decryptSecret(account.accessToken);
            const templates: MetaTemplate[] = [];
            let after: string | undefined;
            let hasNextPage = true;

            while (hasNextPage) {
                const response = await axios.get(endpoint, {
                    params: {
                        fields: "id,name,language,category,status,components",
                        limit: 100,
                        ...(after ? { after } : {})
                    },
                    headers: { Authorization: `Bearer ${accessToken}` },
                    timeout: 15000
                });

                if (!Array.isArray(response.data?.data)) {
                    throw new Error("Meta devolvió una lista de plantillas con formato inválido.");
                }
                templates.push(...response.data.data as MetaTemplate[]);

                const next = response.data?.paging?.cursors?.after;
                hasNextPage = Boolean(response.data?.paging?.next);
                if (hasNextPage && (typeof next !== "string" || next.length === 0 || next === after)) {
                    throw new Error("No se pudo completar la paginación de plantillas en Meta.");
                }
                after = typeof next === "string" ? next : undefined;
            }

            const syncable = templates.filter(
                (template): template is MetaTemplate & { name: string; language: string } =>
                    typeof template.name === "string" && template.name.length > 0 &&
                    typeof template.language === "string" && template.language.length > 0
            );
            if (templates.length > 0 && syncable.length === 0) {
                throw new Error("Meta devolvió plantillas sin nombre o idioma; no se modificó la biblioteca local.");
            }
            const seen = new Set(syncable.map((template) => `${template.name}\u0000${template.language}`));
            const syncedAt = new Date();

            // Conservamos las filas retiradas para que las campañas históricas
            // sigan teniendo su relación, pero dejan de aparecer como plantilla vigente.
            const removed = await prisma.$transaction(async (tx) => {
                for (const template of syncable) {
                    await tx.template.upsert({
                        where: {
                            whatsappAccountId_name_language: {
                                whatsappAccountId: account.id,
                                name: template.name,
                                language: template.language
                            }
                        },
                        update: {
                            metaTemplateId: template.id || null,
                            category: template.category || null,
                            status: template.status || "UNKNOWN",
                            components: toPrismaJson(template.components || []),
                            lastSyncedAt: syncedAt
                        },
                        create: {
                            workspaceId,
                            whatsappAccountId: account.id,
                            metaTemplateId: template.id || null,
                            name: template.name,
                            language: template.language,
                            category: template.category || null,
                            status: template.status || "UNKNOWN",
                            components: toPrismaJson(template.components || []),
                            lastSyncedAt: syncedAt
                        }
                    });
                }

                const stored = await tx.template.findMany({
                    where: { workspaceId, whatsappAccountId: account.id },
                    select: { id: true, name: true, language: true, status: true }
                });
                const missing = stored.filter(
                    (template) => !seen.has(`${template.name}\u0000${template.language}`) && template.status !== "NOT_FOUND"
                );
                if (missing.length) {
                    await tx.template.updateMany({
                        where: { id: { in: missing.map(({ id }) => id) } },
                        data: { status: "NOT_FOUND", lastSyncedAt: syncedAt }
                    });
                }
                return missing.length;
            }, { maxWait: 10000, timeout: 30000 });

            await LogService.create({
                workspaceId,
                level: LogLevel.INFO,
                module: LogModule.META,
                action: "TEMPLATES_SYNC_SUCCESS",
                message: "Plantillas sincronizadas correctamente desde Meta.",
                payload: {
                    count: syncable.length,
                    removed
                }
            });

            return {
                count: syncable.length,
                removed
            };
        } catch (error) {
            const payload = axios.isAxiosError(error)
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

            await LogService.create({
                workspaceId,
                level: LogLevel.ERROR,
                module: LogModule.META,
                action: "TEMPLATES_SYNC_FAILED",
                message: "No se pudieron sincronizar las plantillas desde Meta.",
                payload
            });

            throw new Error("No se pudieron sincronizar las plantillas.");
        }
    }
}
