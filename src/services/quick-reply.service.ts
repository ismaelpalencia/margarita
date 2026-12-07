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

async function contentFor(workspaceId: string, input: CreateQuickReplyInput | UpdateQuickReplyInput, whatsappAccountId: string | undefined, scope: "ACCOUNT" | "SHARED") {
    if (input.type !== "FLOW") {
        if (scope === "SHARED") return { ...quickReplyContent(input), whatsappAccountId: null, scopeKey: "SHARED" };
        if (!whatsappAccountId) throw new Error("Selecciona una WABA para esta respuesta rápida.");
        return { ...quickReplyContent(input), whatsappAccountId, scopeKey: whatsappAccountId };
    }
    if (scope !== "ACCOUNT") throw new Error("Los WhatsApp Flows pertenecen a una WABA y no se pueden compartir entre cuentas.");
    if (!whatsappAccountId) throw new Error("Selecciona un número de WhatsApp para asociar este Flow.");
    const flow = (await WhatsAppCloudOperationsService.listPublishedFlows(workspaceId, whatsappAccountId))
        .find(({ id }) => id === input.flowId);
    if (!flow) throw new Error("El WhatsApp Flow ya no está publicado o no pertenece a esta cuenta.");
    return {
        type: input.type,
        body: input.body,
        whatsappAccountId,
        scopeKey: whatsappAccountId,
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
    static async accountLabel(workspaceId: string, whatsappAccountId?: string) {
        if (!whatsappAccountId) return null;
        return prisma.whatsAppAccount.findFirst({
            where: { id: whatsappAccountId, workspaceId },
            select: { displayName: true }
        });
    }

    static async listAll(workspaceId: string) {
        return prisma.quickReply.findMany({
            where: {
                workspaceId
            },
            include: { whatsappAccount: { select: { displayName: true } } },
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
    static async listActive(workspaceId: string, whatsappAccountId?: string) {
        return prisma.quickReply.findMany({
            where: {
                workspaceId,
                isActive: true,
                OR: whatsappAccountId
                    ? [{ whatsappAccountId: null }, { whatsappAccountId }]
                    : [{ whatsappAccountId: null }]
            },
            orderBy: {
                title: "asc"
            }
        });
    }

    static async listActiveForConversation(workspaceId: string, conversationId: string) {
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

        return prisma.quickReply.findMany({
            where: {
                workspaceId,
                isActive: true,
                OR: [
                    { whatsappAccountId: null },
                    { whatsappAccountId: number.whatsappAccountId }
                ]
            },
            orderBy: { title: "asc" }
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
        input: CreateQuickReplyInput,
        whatsappAccountId?: string
    ) {
        const scope = input.scope ?? (input.type === "FLOW" ? "ACCOUNT" : "SHARED");
        const content = await contentFor(workspaceId, input, whatsappAccountId, scope);
        const existing = await prisma.quickReply.findUnique({
            where: { workspaceId_scopeKey_title: { workspaceId, scopeKey: content.scopeKey, title: input.title } }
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
        input: UpdateQuickReplyInput,
        whatsappAccountId?: string
    ) {
        const existing = await this.getById(workspaceId, quickReplyId);
        if (existing.whatsappAccountId && existing.whatsappAccountId !== whatsappAccountId) {
            throw new Error("Esta respuesta pertenece a otra WABA. Cambia el número activo antes de editarla.");
        }
        const scope = input.scope ?? (existing.whatsappAccountId ? "ACCOUNT" : "SHARED");
        const content = await contentFor(workspaceId, input, whatsappAccountId, scope);
        const clash = await prisma.quickReply.findUnique({
            where: { workspaceId_scopeKey_title: { workspaceId, scopeKey: content.scopeKey, title: input.title } }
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
