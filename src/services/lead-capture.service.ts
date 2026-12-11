import crypto from "node:crypto";
import { LeadStatus, LogLevel, LogModule, Prisma } from "@prisma/client";

import { appConfig } from "../config/app.config";
import { prisma } from "../config/prisma";
import { LeadService } from "./lead.service";
import { LogService } from "./log.service";

const LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function tokenFor(pageId: string, inboundMessageId: string): string {
    return crypto.createHmac("sha256", appConfig.jwtSecret)
        .update(`lead-capture:${pageId}:${inboundMessageId}`)
        .digest("base64url");
}

function hashToken(token: string): string {
    return crypto.createHash("sha256").update(token).digest("hex");
}

function publicLink(slug: string, token: string): string {
    // El token va en el fragmento: el navegador no lo envía al servidor en
    // GET ni lo incluye en el Referer o en los access logs del proxy.
    return new URL(`/solicitar/${encodeURIComponent(slug)}#t=${encodeURIComponent(token)}`, appConfig.appUrl).toString();
}

export class LeadCaptureService {
    static async adminData(workspaceId: string) {
        const [numbers, pages] = await Promise.all([
            prisma.whatsAppNumber.findMany({
                where: { isActive: true, whatsappAccount: { workspaceId, isActive: true } },
                select: { id: true, displayName: true, phoneNumber: true, whatsappAccount: { select: { displayName: true } } },
                orderBy: { displayName: "asc" }
            }),
            prisma.leadCapturePage.findMany({ where: { workspaceId }, orderBy: { updatedAt: "desc" } })
        ]);
        return { numbers, pages };
    }

    static async savePage(input: {
        workspaceId: string;
        whatsappNumberId: string;
        title: string;
        description: string;
        services: string[];
        isActive: boolean;
    }) {
        const services = [...new Set(input.services.map((service) => service.trim()).filter(Boolean))];
        if (!services.length || services.length > 12) throw new Error("Agrega de uno a doce servicios distintos.");
        const number = await prisma.whatsAppNumber.findFirst({
            where: { id: input.whatsappNumberId, isActive: true, whatsappAccount: { workspaceId: input.workspaceId, isActive: true } },
            select: { id: true }
        });
        if (!number) throw new Error("Selecciona un número activo de este negocio.");
        const current = await prisma.leadCapturePage.findUnique({ where: { whatsappNumberId: number.id } });
        const slug = current?.slug || `solicitud-${crypto.randomBytes(6).toString("hex")}`;
        return prisma.$transaction(async (tx) => {
            const page = await tx.leadCapturePage.upsert({
                where: { whatsappNumberId: number.id },
                create: {
                    workspaceId: input.workspaceId,
                    whatsappNumberId: number.id,
                    slug,
                    title: input.title,
                    description: input.description,
                    services,
                    isActive: input.isActive
                },
                update: {
                    title: input.title,
                    description: input.description,
                    services,
                    isActive: input.isActive
                }
            });
            if (!input.isActive) {
                await tx.aiKeywordFlow.updateMany({ where: { leadCapturePageId: page.id }, data: { isActive: false, leadCapturePageId: null } });
                await tx.leadCaptureLink.updateMany({ where: { pageId: page.id, submittedAt: null }, data: { expiresAt: new Date() } });
            }
            return page;
        });
    }

    static async createLink(input: {
        workspaceId: string;
        pageId: string;
        conversationId: string;
        inboundMessageId: string;
    }): Promise<string> {
        const page = await prisma.leadCapturePage.findFirst({
            where: { id: input.pageId, workspaceId: input.workspaceId, isActive: true }
        });
        if (!page) throw new Error("La página de solicitud está apagada o ya no existe.");
        const conversation = await prisma.conversation.findFirst({
            where: { id: input.conversationId, workspaceId: input.workspaceId, whatsappNumberId: page.whatsappNumberId },
            select: { id: true }
        });
        if (!conversation) throw new Error("La página no pertenece al número de esta conversación.");
        const inbound = await prisma.message.findFirst({
            where: { id: input.inboundMessageId, conversationId: input.conversationId, direction: "IN" },
            select: { id: true }
        });
        if (!inbound) throw new Error("No se pudo asociar el enlace con el mensaje entrante.");

        const token = tokenFor(page.id, inbound.id);
        const tokenHash = hashToken(token);
        const prior = await prisma.leadCaptureLink.findUnique({ where: { inboundMessageId: inbound.id } });
        if (prior) {
            const priorPage = await prisma.leadCapturePage.findUnique({ where: { id: prior.pageId }, select: { slug: true } });
            if (!priorPage) throw new Error("La página original de la solicitud ya no existe.");
            return publicLink(priorPage.slug, tokenFor(prior.pageId, inbound.id));
        }
        try {
            await prisma.leadCaptureLink.create({
                data: {
                    workspaceId: input.workspaceId,
                    pageId: page.id,
                    conversationId: input.conversationId,
                    inboundMessageId: inbound.id,
                    tokenHash,
                    expiresAt: new Date(Date.now() + LINK_TTL_MS)
                }
            });
        } catch (error) {
            // Meta puede entregar dos veces el mismo mensaje de entrada en paralelo.
            // El índice único hace que ambos intentos reutilicen el mismo enlace.
            const concurrent = await prisma.leadCaptureLink.findUnique({ where: { inboundMessageId: inbound.id } });
            if (!concurrent) throw error;
            const concurrentPage = await prisma.leadCapturePage.findUnique({ where: { id: concurrent.pageId }, select: { slug: true } });
            if (!concurrentPage) throw new Error("La página original de la solicitud ya no existe.");
            return publicLink(concurrentPage.slug, tokenFor(concurrent.pageId, inbound.id));
        }
        return publicLink(page.slug, token);
    }

    static async resolvePublic(slug: string, token: string) {
        if (!token || token.length > 100) return null;
        const link = await prisma.leadCaptureLink.findFirst({
            where: { tokenHash: hashToken(token), expiresAt: { gt: new Date() }, page: { slug, isActive: true } },
            include: { page: true }
        });
        if (!link) return null;
        return { link, page: link.page, submitted: Boolean(link.submittedAt) };
    }

    static async publicPage(slug: string) {
        return prisma.leadCapturePage.findFirst({ where: { slug, isActive: true }, select: { id: true, slug: true, title: true, description: true, services: true } });
    }

    static async submit(input: {
        slug: string;
        token: string;
        name: string;
        service: string;
        date: string;
        time: string;
        notes: string;
    }) {
        const resolved = await this.resolvePublic(input.slug, input.token);
        if (!resolved) throw new Error("Este enlace venció o ya no está disponible. Pide uno nuevo por WhatsApp.");
        if (resolved.submitted) return { alreadySubmitted: true };
        const services = Array.isArray(resolved.page.services) ? resolved.page.services.filter((item): item is string => typeof item === "string") : [];
        if (!services.includes(input.service)) throw new Error("Selecciona uno de los servicios disponibles.");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || Number.isNaN(Date.parse(`${input.date}T00:00:00Z`)) || new Date(`${input.date}T00:00:00Z`).toISOString().slice(0, 10) !== input.date || !["Mañana", "Mediodía", "Tarde", "Noche"].includes(input.time)) throw new Error("Revisa la fecha y el horario preferidos.");

        const lead = await prisma.$transaction(async (tx) => {
            const claimed = await tx.leadCaptureLink.updateMany({
                where: { id: resolved.link.id, submittedAt: null, expiresAt: { gt: new Date() } },
                data: { submittedAt: new Date() }
            });
            if (!claimed.count) return null;
            const conversation = await tx.conversation.findFirst({
                where: { id: resolved.link.conversationId, workspaceId: resolved.link.workspaceId, whatsappNumberId: resolved.page.whatsappNumberId },
                select: { id: true, contactId: true, contact: { select: { phone: true } } }
            });
            if (!conversation) throw new Error("La conversación asociada ya no está disponible.");
            const data: Prisma.LeadCreateInput = {
                workspace: { connect: { id: resolved.link.workspaceId } },
                conversation: { connect: { id: conversation.id } },
                ...(conversation.contactId ? { contact: { connect: { id: conversation.contactId } } } : {}),
                whatsappNumber: { connect: { id: resolved.page.whatsappNumberId } },
                name: input.name.trim(),
                phone: conversation.contact.phone,
                interest: input.service,
                notes: input.notes.trim() || null,
                fields: { servicio: input.service, fechaPreferida: input.date, horarioPreferido: input.time },
                source: "PUBLIC_APPOINTMENT_REQUEST",
                status: LeadStatus.NUEVO
            };
            const created = await tx.lead.create({ data });
            await tx.leadCaptureLink.update({ where: { id: resolved.link.id }, data: { leadId: created.id } });
            return created;
        });
        if (!lead) return { alreadySubmitted: true };
        await LogService.create({
            workspaceId: resolved.link.workspaceId,
            level: LogLevel.INFO,
            module: LogModule.CONTACT,
            action: "APPOINTMENT_REQUEST_CAPTURED",
            message: "Se recibió una solicitud de cita desde el formulario público.",
            payload: { leadId: lead.id, conversationId: resolved.link.conversationId, whatsappNumberId: resolved.page.whatsappNumberId }
        }).catch(() => undefined);
        await LeadService.deliverWebhook(resolved.link.workspaceId, lead.id).catch(() => undefined);
        await LeadService.deliverSheetsWebhook(resolved.link.workspaceId, lead.id).catch(() => undefined);
        return { alreadySubmitted: false };
    }
}
