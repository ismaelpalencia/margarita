import { LogLevel, LogModule, Prisma } from "@prisma/client";

import { prisma } from "../config/prisma";
import {
    CreateQuickReplyInput,
    UpdateQuickReplyInput
} from "../validations/quick-reply.validation";
import { LogService } from "./log.service";
import { WhatsAppCloudOperationsService } from "./whatsapp-cloud-operations.service";

function quickReplyContent(input: CreateQuickReplyInput | UpdateQuickReplyInput) {
    if (input.type === "TEXT") return { type: input.type, body: input.body, interactiveData: Prisma.DbNull };
    if (input.type === "FLOW") return { type: input.type, body: input.body, interactiveData: Prisma.DbNull };
    if (input.type === "BUTTONS") {
        return { type: input.type, body: input.body, interactiveData: { footer: input.footer, buttons: input.buttons } as Prisma.InputJsonValue };
    }
    return {
        type: input.type,
        body: input.body,
        interactiveData: {
            footer: input.footer,
            buttonLabel: input.buttonLabel,
            sectionTitle: input.sectionTitle,
            rows: input.rows
        } as Prisma.InputJsonValue
    };
}

async function contentFor(workspaceId: string, input: CreateQuickReplyInput | UpdateQuickReplyInput) {
    if (input.type !== "FLOW") return quickReplyContent(input);
    const flow = (await WhatsAppCloudOperationsService.listPublishedFlows(workspaceId))
        .find(({ id }) => id === input.flowId);
    if (!flow) throw new Error("El WhatsApp Flow ya no está publicado o no pertenece a esta cuenta.");
    return {
        type: input.type,
        body: input.body,
        interactiveData: {
            flowId: flow.id,
            flowName: flow.name,
            cta: input.cta,
            footer: input.footer
        } as Prisma.InputJsonValue
    };
}

/**
 * Respuestas rápidas: textos guardados que el equipo inserta en el hilo
 * con un clic. Se marcan como inactivas en lugar de borrarse, para no
 * perder lo que alguien ya venía usando.
 */
export class QuickReplyService {
    static async listAll(workspaceId: string) {
        return prisma.quickReply.findMany({
            where: {
                workspaceId
            },
            orderBy: [
                {
                    isActive: "desc"
                },
                {
                    title: "asc"
                }
            ]
        });
    }

    /** Solo las activas: es lo que ve el agente en el compositor. */
    static async listActive(workspaceId: string) {
        return prisma.quickReply.findMany({
            where: {
                workspaceId,
                isActive: true
            },
            orderBy: {
                title: "asc"
            }
        });
    }

    static async getById(workspaceId: string, quickReplyId: string) {
        const quickReply = await prisma.quickReply.findFirst({
            where: {
                id: quickReplyId,
                workspaceId
            }
        });

        if (!quickReply) {
            throw new Error("Respuesta rápida no encontrada.");
        }

        return quickReply;
    }

    static async create(
        workspaceId: string,
        userId: string,
        input: CreateQuickReplyInput
    ) {
        const content = await contentFor(workspaceId, input);
        const existing = await prisma.quickReply.findUnique({
            where: {
                workspaceId_title: {
                    workspaceId,
                    title: input.title
                }
            }
        });

        if (existing) {
            /** Volver a crearla con el mismo título la reactiva y actualiza. */
            return prisma.quickReply.update({
                where: {
                    id: existing.id
                },
                data: {
                    title: input.title,
                    ...content,
                    isActive: true
                }
            });
        }

        const quickReply = await prisma.quickReply.create({
            data: {
                workspaceId,
                title: input.title,
                ...content,
                createdById: userId,
                isActive: true
            }
        });

        await LogService.create({
            workspaceId,
            level: LogLevel.INFO,
            module: LogModule.SYSTEM,
            action: "QUICK_REPLY_CREATED",
            message: "Se creó una respuesta rápida.",
            payload: {
                quickReplyId: quickReply.id,
                title: quickReply.title
            }
        });

        return quickReply;
    }

    static async update(
        workspaceId: string,
        quickReplyId: string,
        input: UpdateQuickReplyInput
    ) {
        await this.getById(workspaceId, quickReplyId);
        const content = await contentFor(workspaceId, input);

        const clash = await prisma.quickReply.findUnique({
            where: {
                workspaceId_title: {
                    workspaceId,
                    title: input.title
                }
            }
        });

        if (clash && clash.id !== quickReplyId) {
            throw new Error("Ya existe otra respuesta rápida con ese título.");
        }

        return prisma.quickReply.update({
            where: {
                id: quickReplyId
            },
            data: {
                title: input.title,
                ...content
            }
        });
    }

    static async setActive(
        workspaceId: string,
        quickReplyId: string,
        isActive: boolean
    ) {
        await this.getById(workspaceId, quickReplyId);

        return prisma.quickReply.update({
            where: {
                id: quickReplyId
            },
            data: {
                isActive
            }
        });
    }

    static async delete(workspaceId: string, quickReplyId: string) {
        const result = await prisma.quickReply.deleteMany({
            where: {
                id: quickReplyId,
                workspaceId
            }
        });

        if (result.count === 0) {
            throw new Error("Respuesta rápida no encontrada.");
        }

        await LogService.create({
            workspaceId,
            level: LogLevel.WARN,
            module: LogModule.SYSTEM,
            action: "QUICK_REPLY_DELETED",
            message: "Se eliminó una respuesta rápida.",
            payload: { quickReplyId }
        }).catch(() => undefined);
    }
}
