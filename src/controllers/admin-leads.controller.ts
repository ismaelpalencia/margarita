import { LeadStatus } from "@prisma/client";
import { Request, Response } from "express";

import { prisma } from "../config/prisma";
import { LeadService } from "../services/lead.service";
import { LeadAcquisitionMetricsService } from "../services/lead-acquisition-metrics.service";
import { getRequiredParam } from "../utils/request";
import { LEAD_CSV_COLUMNS, LeadCsvColumn } from "../utils/lead-csv";
import { LeadCaptureService } from "../services/lead-capture.service";
import { z } from "zod";
import { appConfig } from "../config/app.config";

const STATUSES = [LeadStatus.NUEVO, LeadStatus.CONTACTADO, LeadStatus.CONVERTIDO, LeadStatus.DESCARTADO] as const;

export class AdminLeadsController {
    static async capturePageData(req: Request, res: Response) {
        return res.json(await LeadCaptureService.adminData(req.user!.workspaceId));
    }

    static async saveCapturePage(req: Request, res: Response) {
        const schema = z.object({
            whatsappNumberId: z.string().trim().min(1).max(128),
            title: z.string().trim().min(3).max(100),
            description: z.string().trim().min(10).max(300),
            services: z.array(z.string().trim().min(2).max(80)).min(1).max(12),
            isActive: z.boolean()
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Revisa los datos de la página." });
        try {
            const page = await LeadCaptureService.savePage({ workspaceId: req.user!.workspaceId, ...parsed.data });
            const url = new URL(`/solicitar/${encodeURIComponent(page.slug)}`, appConfig.appUrl).toString();
            return res.json({ page, url });
        } catch (error) {
            return res.status(400).json({ error: error instanceof Error ? error.message : "No se pudo guardar la página." });
        }
    }

    static async index(req: Request, res: Response) {
        const requestedStatus = typeof req.query.status === "string" ? req.query.status : "ALL";
        const status = requestedStatus === "ALL" || (STATUSES as readonly string[]).includes(requestedStatus) ? requestedStatus : "ALL";
        const unassigned = req.query.scope === "unassigned";
        const scope = unassigned
            ? { unassigned: true }
            : { whatsappNumberId: req.activeNumber?.id };
        const [leads, unassignedLeadCount, flags, contacts, metrics] = await Promise.all([
            LeadService.list(req.user!.workspaceId, status, scope),
            LeadService.countUnassigned(req.user!.workspaceId),
            prisma.workspace.findUniqueOrThrow({
                where: { id: req.user!.workspaceId },
                select: {
                    leadsEnabled: true,
                    leadWebhookUrl: true,
                    leadWebhookSecret: true,
                    leadSheetsWebhookUrl: true,
                    leadSheetsWebhookSecret: true
                }
            }),
            prisma.contact.findMany({
                where: {
                    workspaceId: req.user!.workspaceId,
                    isActive: true,
                    conversations: {
                        some: req.activeNumber
                            ? { whatsappNumberId: req.activeNumber.id }
                            : {}
                    }
                },
                select: {
                    id: true,
                    profileName: true,
                    customName: true,
                    phone: true,
                    conversations: {
                        where: req.activeNumber
                            ? { whatsappNumberId: req.activeNumber.id }
                            : {},
                        select: { id: true },
                        orderBy: { lastMessageAt: "desc" },
                        take: 1
                    }
                },
                orderBy: { updatedAt: "desc" },
                take: 200
            }),
            req.activeNumber && !unassigned
                ? LeadAcquisitionMetricsService.get({
                      workspaceId: req.user!.workspaceId,
                      whatsappNumberId: req.activeNumber.id,
                      from: typeof req.query.from === "string" ? req.query.from : undefined,
                      to: typeof req.query.to === "string" ? req.query.to : undefined
                  })
                : Promise.resolve(null)
        ]);

        if (req.accepts("json") && !req.accepts("html")) {
            return res.json({
                leads: leads.map(({ id, contactId, conversationId, name, phone, email, interest, notes, fields, source, status, webhookSentAt, webhookFailedAt, webhookAttempts, createdAt }) => ({ id, contactId, conversationId, name, phone, email, interest, notes, fields, source, status, webhookSentAt, webhookFailedAt, webhookAttempts, createdAt })),
                statuses: STATUSES,
                currentStatus: status,
                settings: {
                    leadsEnabled: flags.leadsEnabled,
                    leadWebhookUrl: flags.leadWebhookUrl ?? "",
                    hasWebhookSecret: Boolean(flags.leadWebhookSecret),
                    leadSheetsWebhookUrl: flags.leadSheetsWebhookUrl ?? "",
                    hasSheetsSecret: Boolean(flags.leadSheetsWebhookSecret)
                },
                activeNumber: req.activeNumber
                    ? {
                          id: req.activeNumber.id,
                          displayName: req.activeNumber.displayName,
                          phoneNumber: req.activeNumber.phoneNumber
                      }
                    : null,
                scope: unassigned ? "unassigned" : "number",
                unassignedLeadCount,
                metrics,
                contacts: contacts.map((contact) => ({
                    id: contact.id,
                    profileName: contact.profileName,
                    customName: contact.customName,
                    phone: contact.phone,
                    conversationId: contact.conversations[0]?.id ?? null,
                    hasLead: leads.some((lead) => lead.contactId === contact.id)
                })),
                csvColumns: LEAD_CSV_COLUMNS
            });
        }

        const query = req.originalUrl.includes("?") ? req.originalUrl.slice(req.originalUrl.indexOf("?")) : "";
        return res.redirect(`/panel/admin/leads${query}`);
    }

    static async saveSettings(req: Request, res: Response) {
        const leadsEnabled = req.body?.leadsEnabled === "true";
        const leadWebhookUrl = String(req.body?.leadWebhookUrl || "").trim();
        const leadWebhookSecret = String(req.body?.leadWebhookSecret || "").trim();
        const leadSheetsWebhookUrl = String(
            req.body?.leadSheetsWebhookUrl || ""
        ).trim();
        const leadSheetsWebhookSecret = String(
            req.body?.leadSheetsWebhookSecret || ""
        ).trim();

        try {
            await prisma.workspace.update({
                where: { id: req.user!.workspaceId },
                data: {
                    leadsEnabled,
                    leadWebhookUrl: leadWebhookUrl || null,
                    leadSheetsWebhookUrl: leadSheetsWebhookUrl || null,
                    ...(leadWebhookSecret
                        ? { leadWebhookSecret }
                        : {}),
                    ...(leadSheetsWebhookSecret
                        ? { leadSheetsWebhookSecret }
                        : {})
                }
            });
        } catch {
            return res.redirect("/panel/admin/leads?error=settings");
        }

        return res.redirect("/panel/admin/leads?success=settings");
    }

    static async create(req: Request, res: Response) {
        const contactId = String(req.body?.contactId || "").trim();
        const email = String(req.body?.email || "").trim();
        const notes = String(req.body?.notes || "").trim();
        let name = String(req.body?.name || "").trim();
        let phone = String(req.body?.phone || "").trim();
        let conversationId: string | null = null;

        if (contactId) {
            const contact = await prisma.contact.findFirst({
                where: {
                    id: contactId,
                    workspaceId: req.user!.workspaceId,
                    ...(req.activeNumber
                        ? { conversations: { some: { whatsappNumberId: req.activeNumber.id } } }
                        : {})
                },
                select: {
                    id: true,
                    profileName: true,
                    customName: true,
                    phone: true,
                    conversations: {
                        where: req.activeNumber
                            ? { whatsappNumberId: req.activeNumber.id }
                            : {},
                        select: { id: true },
                        orderBy: { lastMessageAt: "desc" },
                        take: 1
                    }
                }
            });

            if (!contact) {
                return res.redirect("/panel/admin/leads?error=contact");
            }

            const existing = await prisma.lead.findFirst({
                where: {
                    workspaceId: req.user!.workspaceId,
                    contactId: contact.id,
                    ...(req.activeNumber
                        ? { whatsappNumberId: req.activeNumber.id }
                        : {})
                },
                select: { id: true }
            });

            if (existing) {
                return res.redirect("/panel/admin/leads?error=lead_exists");
            }

            name =
                contact.customName ||
                contact.profileName ||
                contact.phone ||
                name;
            phone = contact.phone || phone;
            conversationId = contact.conversations[0]?.id ?? null;
        }

        if (!name || !phone) {
            return res.redirect("/panel/admin/leads?error=name_phone");
        }

        try {
            await LeadService.capture({
                workspaceId: req.user!.workspaceId,
                whatsappNumberId: req.activeNumber?.id ?? null,
                contactId: contactId || null,
                conversationId,
                name,
                phone,
                email: email || null,
                interest: String(req.body?.interest || "").trim() || null,
                notes: notes || null,
                source: contactId ? "MANUAL_CONTACT" : "MANUAL"
            });
        } catch {
            return res.redirect("/panel/admin/leads?error=create");
        }

        return res.redirect("/panel/admin/leads?success=created");
    }

    static async updateStatus(req: Request, res: Response) {
        const id = getRequiredParam(req, "id");
        const status = String(req.body?.status || "") as LeadStatus;

        if (!(STATUSES as readonly string[]).includes(status)) {
            return res.redirect("/panel/admin/leads?error=status");
        }

        try {
            await LeadService.updateStatus(
                req.user!.workspaceId,
                id,
                status,
                req.body?.scope === "unassigned"
                    ? { unassigned: true }
                    : { whatsappNumberId: req.activeNumber?.id }
            );
        } catch {
            return res.redirect("/panel/admin/leads?error=status");
        }

        return res.redirect("/panel/admin/leads?success=status");
    }

    static async removeAll(req: Request, res: Response) {
        const confirmation = String(req.body?.confirm || "").trim();

        if (confirmation.toUpperCase() !== "BORRAR") {
            return res.redirect("/panel/admin/leads?error=delete_all_confirm");
        }

        try {
            const count = await LeadService.deleteAll(
                req.user!.workspaceId,
                req.body?.scope === "unassigned"
                    ? { unassigned: true }
                    : { whatsappNumberId: req.activeNumber?.id }
            );
            return res.redirect(
                `/panel/admin/leads?success=deleted_all&count=${count}`
            );
        } catch {
            return res.redirect("/panel/admin/leads?error=delete_all");
        }
    }

    static async remove(req: Request, res: Response) {
        const id = getRequiredParam(req, "id");

        try {
            await LeadService.delete(
                req.user!.workspaceId,
                id,
                req.body?.scope === "unassigned"
                    ? { unassigned: true }
                    : { whatsappNumberId: req.activeNumber?.id }
            );
            return res.redirect("/panel/admin/leads?success=deleted");
        } catch {
            return res.redirect("/panel/admin/leads?error=delete");
        }
    }

    static async retry(req: Request, res: Response) {
        const id = getRequiredParam(req, "id");

        try {
            await LeadService.retry(
                req.user!.workspaceId,
                id,
                req.body?.scope === "unassigned"
                    ? { unassigned: true }
                    : { whatsappNumberId: req.activeNumber?.id }
            );

            return res.redirect("/panel/admin/leads?success=retry");
        } catch {
            return res.redirect("/panel/admin/leads?error=retry");
        }
    }

    static async exportCsv(req: Request, res: Response) {
        const rawColumns = Array.isArray(req.query.columns)
            ? req.query.columns.join(",")
            : String(req.query.columns || "");
        const columns = rawColumns
            .split(",")
            .map((column) => column.trim())
            .filter((column): column is LeadCsvColumn =>
                (LEAD_CSV_COLUMNS as readonly string[]).includes(column)
            );

        const csv = await LeadService.exportCsv(req.user!.workspaceId, {
            columns: columns.length > 0 ? columns : undefined,
            includeFields: req.query.fields === "1",
            ...(req.query.scope === "unassigned"
                ? { unassigned: true }
                : { whatsappNumberId: req.activeNumber?.id })
        });

        res.setHeader("content-type", "text/csv; charset=utf-8");
        res.setHeader("content-disposition", "attachment; filename=leads.csv");

        return res.send(csv);
    }
}
