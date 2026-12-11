import { Request, Response } from "express";
import {
    LogLevel,
    LogModule,
    MessageDirection,
    MessageSource
} from "@prisma/client";

import { appConfig } from "../config/app.config";
import { prisma } from "../config/prisma";
import { aiProviderLabel, isProviderConfigured } from "../services/ai/provider";
import { AiSettingsService } from "../services/ai/settings.service";
import { AiUsageService } from "../services/aiUsage.service";
import { KnowledgeService } from "../services/ai/knowledge";
import { parseKnowledgeButtons } from "../services/ai/knowledge-buttons";
import { normalizeKeywordTrigger } from "../services/ai/keyword-trigger";
import { keywordTriggerMatches } from "../services/ai/keyword-trigger";
import { normalizeWelcomeTrigger } from "../services/ai/welcome-flow.service";
import { AiSuggestionService } from "../services/ai/suggestion.service";
import { LogService } from "../services/log.service";
import { SendPolicyService } from "../services/send-policy.service";
import { WhatsAppCloudOperationsService } from "../services/whatsapp-cloud-operations.service";
import { getRequiredParam } from "../utils/request";
import { InteractiveButton } from "../utils/interactive-message";
import { startOfMonthIn, startOfTodayIn } from "../utils/date";
import { matchesOptOutKeyword } from "../utils/opt-out";
import {
    aiSettingsSchema,
    aiKeywordFlowSchema,
    aiTestSchema,
    createKnowledgeEntrySchema,
    splitKeywords,
    updateKnowledgeEntrySchema
} from "../validations/ai.validation";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

function toStringArray(value: unknown): string[] {
    if (Array.isArray(value)) {
        return value.map((item) => String(item));
    }

    return typeof value === "string" ? [value] : [];
}

const EMPTY_STATS = {
    total: 0,
    pending: 0,
    accepted: 0,
    edited: 0,
    discarded: 0,
    acceptanceRate: null as number | null,
    calls: 0,
    promptTokens: 0,
    completionTokens: 0,
    superseded: 0,
    autoSent: 0,
    handoffs: 0,
    costMicros: 0
};

export class AdminAiController {
    static async simulateAutomation(req: Request, res: Response) {
        const workspaceId = req.user!.workspaceId;
        const numberId = typeof req.body?.whatsappNumberId === "string" ? req.body.whatsappNumberId : "";
        const text = typeof req.body?.text === "string" ? req.body.text.trim().slice(0, 500) : "";
        const isFirstInbound = req.body?.isFirstInbound === true;
        const isWithinHours = req.body?.isWithinHours !== false;
        const activeGuidedFlow = req.body?.activeGuidedFlow === true;
        const welcomeAlreadySent = req.body?.welcomeAlreadySent === true;
        const interactiveReply = req.body?.interactiveReply === true;
        const isOptOut = matchesOptOutKeyword(text, appConfig.optOutKeywords);
        if (!numberId || !text) return res.status(400).json({ error: "Selecciona un número y escribe un mensaje de prueba." });
        const number = await prisma.whatsAppNumber.findFirst({
            where: { id: numberId, isActive: true, whatsappAccount: { workspaceId, isActive: true } },
            select: { id: true, phoneNumber: true, displayName: true, whatsappAccountId: true, whatsappAccount: { select: { displayName: true } } }
        });
        if (!number) return res.status(404).json({ error: "El número no pertenece a este negocio o está inactivo." });
        if (isOptOut) return res.json({ route: "OPT_OUT", label: "Solicitud de baja", detail: "La baja tiene prioridad y detiene las respuestas automáticas." });
        if (!isWithinHours) return res.json({ route: "OFF_HOURS", label: "Respuesta fuera de horario", detail: "Las reglas de campaña y la bienvenida no se evalúan fuera del horario configurado." });
        if (activeGuidedFlow) return res.json({ route: "GUIDED_FLOW", label: "Flow guiado en curso", detail: "La conversación continúa el Flow que ya estaba activo." });
        if (interactiveReply) return res.json({ route: "INTERACTIVE_REPLY", label: "Respuesta a botón o Flow", detail: "Se omiten las reglas por palabra y la bienvenida; continúa el manejo de la respuesta interactiva." });

        if (isFirstInbound) {
            const rules = await prisma.aiKeywordFlow.findMany({
                where: { workspaceId, whatsappNumberId: number.id, isActive: true },
                select: { trigger: true, normalizedTrigger: true, flowName: true, message: true },
                orderBy: [{ normalizedTrigger: "asc" }]
            });
            const matchingRule = rules.filter(rule => keywordTriggerMatches(text, rule.normalizedTrigger))
                .sort((a, b) => b.normalizedTrigger.length - a.normalizedTrigger.length || a.normalizedTrigger.localeCompare(b.normalizedTrigger, "es"))[0];
            if (matchingRule) return res.json({ route: "KEYWORD_FLOW", label: `Regla: ${matchingRule.trigger}`, detail: `${matchingRule.message} · Flow: ${matchingRule.flowName}` });
        }
        const welcome = await prisma.aiWelcomeFlow.findFirst({ where: { workspaceId, whatsappNumberId: number.id, isActive: true } });
        const welcomeMatches = !welcomeAlreadySent && welcome?.triggerKeywords.some(trigger => normalizeWelcomeTrigger(trigger) === normalizeWelcomeTrigger(text));
        if (welcomeMatches && welcome) return res.json({ route: "WELCOME_FLOW", label: "Bienvenida con Flow", detail: `${welcome.message} · Flow: ${welcome.flowName}` });
        return res.json({ route: "CONTINUE", label: "Sin regla coincidente", detail: isFirstInbound ? "El webhook continúa con conocimiento/Flow asociado, ausencia o IA según la configuración." : "La regla por palabra y la bienvenida se limitan al primer mensaje de entrada (o a un reinicio de prueba)." });
    }

    static async flowOptions(req: Request, res: Response) {
        const whatsappAccountId = typeof req.query.whatsappAccountId === "string" ? req.query.whatsappAccountId : "";
        const account = await prisma.whatsAppAccount.findFirst({
            where: { id: whatsappAccountId, workspaceId: req.user!.workspaceId, isActive: true },
            select: { id: true, displayName: true }
        });
        if (!account) return res.status(404).json({ error: "La cuenta de WhatsApp no está disponible." });
        try {
            const flows = await WhatsAppCloudOperationsService.listPublishedFlows(req.user!.workspaceId, account.id);
            return res.json({ account, flows });
        } catch {
            return res.status(502).json({ error: "No se pudieron cargar los Flows publicados de esta WABA." });
        }
    }

    static async welcomeFlows(req: Request, res: Response) {
        const workspaceId = req.user!.workspaceId;
        const [numbers, configs] = await Promise.all([
            prisma.whatsAppNumber.findMany({
                where: { isActive: true, whatsappAccount: { workspaceId, isActive: true } },
                select: { id: true, displayName: true, phoneNumber: true, whatsappAccountId: true, whatsappAccount: { select: { displayName: true } } },
                orderBy: { displayName: "asc" }
            }),
            prisma.aiWelcomeFlow.findMany({ where: { workspaceId } })
        ]);
        return res.json({ numbers, configs });
    }

    static async saveWelcomeFlow(req: Request, res: Response) {
        const workspaceId = req.user!.workspaceId;
        const numberId = String(req.body?.whatsappNumberId || "");
        const flowId = String(req.body?.flowId || "");
        const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
        const cta = typeof req.body?.flowCta === "string" ? req.body.flowCta.trim() : "";
        const triggerKeywords = typeof req.body?.triggerKeywords === "string"
            ? req.body.triggerKeywords.split(",").map((value: string) => value.trim()).filter(Boolean).slice(0, 20)
            : [];
        const enabled = req.body?.enabled === true;
        if (message.length < 2 || message.length > 1024 || cta.length < 1 || cta.length > 20 || !flowId || !triggerKeywords.length || triggerKeywords.some((value: string) => value.length > 60)) {
            return res.status(400).json({ error: "Completa el mensaje, el Flow y un botón de hasta 20 caracteres." });
        }
        const number = await prisma.whatsAppNumber.findFirst({
            where: { id: numberId, isActive: true, whatsappAccount: { workspaceId, isActive: true } },
            select: { id: true, whatsappAccountId: true }
        });
        if (!number) return res.status(404).json({ error: "El número no pertenece a este negocio o está inactivo." });
        try {
            const flows = await WhatsAppCloudOperationsService.listPublishedFlows(workspaceId, number.whatsappAccountId);
            const flow = flows.find((item) => item.id === flowId);
            if (!flow) return res.status(400).json({ error: "Selecciona un Flow publicado en la WABA de este número." });
            const config = await prisma.aiWelcomeFlow.upsert({
                where: { whatsappNumberId: number.id },
                create: { workspaceId, whatsappNumberId: number.id, whatsappAccountId: number.whatsappAccountId, message, triggerKeywords, flowId: flow.id, flowName: flow.name, flowCta: cta, isActive: enabled },
                update: { whatsappAccountId: number.whatsappAccountId, message, triggerKeywords, flowId: flow.id, flowName: flow.name, flowCta: cta, isActive: enabled }
            });
            return res.json({ config: { ...config, message } });
        } catch (error) {
            return res.status(502).json({ error: error instanceof Error ? error.message : "No se pudo guardar la bienvenida." });
        }
    }

    static async keywordFlows(req: Request, res: Response) {
        const workspaceId = req.user!.workspaceId;
        const [numbers, rules] = await Promise.all([
            prisma.whatsAppNumber.findMany({
                where: { isActive: true, whatsappAccount: { workspaceId, isActive: true } },
                select: { id: true, displayName: true, phoneNumber: true, whatsappAccountId: true, whatsappAccount: { select: { displayName: true } } },
                orderBy: { displayName: "asc" }
            }),
            prisma.aiKeywordFlow.findMany({
                where: { workspaceId },
                include: { whatsappNumber: { select: { displayName: true, phoneNumber: true } }, whatsappAccount: { select: { displayName: true } }, leadCapturePage: { select: { id: true, title: true, slug: true, isActive: true } } },
                orderBy: [{ isActive: "desc" }, { updatedAt: "desc" }]
            })
        ]);
        return res.json({ numbers, rules });
    }

    static async saveKeywordFlow(req: Request, res: Response) {
        const workspaceId = req.user!.workspaceId;
        const parsed = aiKeywordFlowSchema.safeParse(req.body);
        if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Revisa los datos de la regla." });
        const { id, whatsappNumberId: numberId, trigger, message, flowId, flowCta: cta, enabled, leadCapturePageId } = parsed.data;
        const normalizedTrigger = normalizeKeywordTrigger(trigger);
        if (!normalizedTrigger) return res.status(400).json({ error: "La palabra o frase debe incluir letras o números." });
        const [number, existing] = await Promise.all([
            prisma.whatsAppNumber.findFirst({
                where: { id: numberId, isActive: true, whatsappAccount: { workspaceId, isActive: true } },
                select: { id: true, whatsappAccountId: true }
            }),
            id ? prisma.aiKeywordFlow.findFirst({ where: { id, workspaceId }, select: { id: true } }) : Promise.resolve(null)
        ]);
        if (!number) return res.status(404).json({ error: "El número no pertenece a este negocio o está inactivo." });
        if (id && !existing) return res.status(404).json({ error: "La regla ya no existe." });

        const capturePage = leadCapturePageId
            ? await prisma.leadCapturePage.findFirst({ where: { id: leadCapturePageId, workspaceId, whatsappNumberId: number.id }, select: { id: true, slug: true, isActive: true } })
            : null;
        if (leadCapturePageId && !capturePage) return res.status(400).json({ error: "La página de solicitud debe pertenecer al número seleccionado." });
        if (capturePage && !capturePage.isActive) return res.status(400).json({ error: "Publica la página de solicitud antes de asociarla a una regla." });
        if (capturePage) {
            const sampleLink = new URL(`/solicitar/${encodeURIComponent(capturePage.slug)}?t=${"x".repeat(43)}`, appConfig.appUrl).toString();
            if (message.length + "\n\nCompleta tu solicitud aquí: ".length + sampleLink.length > 1024) return res.status(400).json({ error: "Acorta el mensaje para que quepa junto con el enlace del formulario dentro del límite de WhatsApp." });
        }

        const duplicate = await prisma.aiKeywordFlow.findFirst({
            where: { workspaceId, whatsappNumberId: number.id, normalizedTrigger, ...(id ? { id: { not: id } } : {}) },
            select: { id: true }
        });
        if (duplicate) return res.status(409).json({ error: "Ya existe una regla con esa palabra o frase para este número." });

        try {
            const flow = (await WhatsAppCloudOperationsService.listPublishedFlows(workspaceId, number.whatsappAccountId)).find((item) => item.id === flowId);
            if (!flow) return res.status(400).json({ error: "Selecciona un Flow publicado en la WABA del número elegido." });
            const values = {
                workspaceId,
                whatsappNumberId: number.id,
                whatsappAccountId: number.whatsappAccountId,
                trigger,
                normalizedTrigger,
                message,
                flowId: flow.id,
                flowName: flow.name,
                flowCta: cta,
                leadCapturePageId: capturePage?.id ?? null,
                isActive: enabled
            };
            const rule = id
                ? await prisma.aiKeywordFlow.update({ where: { id }, data: values })
                : await prisma.aiKeywordFlow.create({ data: values });
            await LogService.create({
                workspaceId,
                level: LogLevel.INFO,
                module: LogModule.AI,
                action: id ? "AI_KEYWORD_FLOW_UPDATED" : "AI_KEYWORD_FLOW_CREATED",
                message: id ? "Se actualizó una regla de campaña con WhatsApp Flow." : "Se creó una regla de campaña con WhatsApp Flow.",
                payload: { ruleId: rule.id, whatsappNumberId: number.id, whatsappAccountId: number.whatsappAccountId, trigger, flowId: flow.id }
            }).catch(() => undefined);
            return res.json({ rule: { ...rule, message } });
        } catch (error) {
            if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
                return res.status(409).json({ error: "Ya existe una regla con esa palabra o frase para este número." });
            }
            return res.status(502).json({ error: error instanceof Error ? error.message : "No se pudo guardar la regla." });
        }
    }

    static async toggleKeywordFlow(req: Request, res: Response) {
        const workspaceId = req.user!.workspaceId;
        const id = String(req.params.id || "");
        const rule = await prisma.aiKeywordFlow.findFirst({ where: { id, workspaceId } });
        if (!rule) return res.status(404).json({ error: "La regla no existe." });
        const updated = await prisma.aiKeywordFlow.update({ where: { id }, data: { isActive: !rule.isActive } });
        await LogService.create({
            workspaceId,
            level: LogLevel.INFO,
            module: LogModule.AI,
            action: updated.isActive ? "AI_KEYWORD_FLOW_ENABLED" : "AI_KEYWORD_FLOW_DISABLED",
            message: updated.isActive ? "Se activó una regla de campaña." : "Se pausó una regla de campaña.",
            payload: { ruleId: id, whatsappNumberId: rule.whatsappNumberId, trigger: rule.trigger }
        }).catch(() => undefined);
        return res.json({ rule: updated });
    }

    static async deleteKeywordFlow(req: Request, res: Response) {
        const workspaceId = req.user!.workspaceId;
        const id = String(req.params.id || "");
        const rule = await prisma.aiKeywordFlow.findFirst({ where: { id, workspaceId }, select: { id: true, whatsappNumberId: true, trigger: true } });
        if (!rule) return res.status(404).json({ error: "La regla no existe." });
        await prisma.aiKeywordFlow.delete({ where: { id: rule.id } });
        await LogService.create({
            workspaceId,
            level: LogLevel.INFO,
            module: LogModule.AI,
            action: "AI_KEYWORD_FLOW_DELETED",
            message: "Se eliminó una regla de campaña.",
            payload: { ruleId: rule.id, whatsappNumberId: rule.whatsappNumberId, trigger: rule.trigger }
        }).catch(() => undefined);
        return res.json({ deleted: true });
    }

    static async knowledgeFlows(req: Request, res: Response) {
        const workspaceId = req.user!.workspaceId;
        const mappings = await prisma.aiKnowledgeFlow.findMany({
            where: { workspaceId },
            include: { whatsappAccount: { select: { displayName: true } }, knowledgeEntry: { select: { question: true } } }
        });
        return res.json({ mappings });
    }

    static async saveKnowledgeFlow(req: Request, res: Response) {
        const workspaceId = req.user!.workspaceId;
        const knowledgeEntryId = String(req.body?.knowledgeEntryId || "");
        const whatsappAccountId = String(req.body?.whatsappAccountId || "");
        const flowId = String(req.body?.flowId || "");
        const cta = typeof req.body?.flowCta === "string" ? req.body.flowCta.trim() : "";
        const [entry, account] = await Promise.all([
            prisma.knowledgeEntry.findFirst({ where: { id: knowledgeEntryId, workspaceId, isActive: true }, select: { id: true } }),
            prisma.whatsAppAccount.findFirst({ where: { id: whatsappAccountId, workspaceId, isActive: true }, select: { id: true } })
        ]);
        if (!entry || !account) return res.status(404).json({ error: "La entrada o la WABA no pertenece a este negocio." });
        if (!flowId) {
            await prisma.aiKnowledgeFlow.deleteMany({ where: { workspaceId, knowledgeEntryId, whatsappAccountId } });
            return res.json({ removed: true });
        }
        if (!cta || cta.length > 20) return res.status(400).json({ error: "El texto del botón debe tener entre 1 y 20 caracteres." });
        try {
            const flow = (await WhatsAppCloudOperationsService.listPublishedFlows(workspaceId, account.id)).find((item) => item.id === flowId);
            if (!flow) return res.status(400).json({ error: "El Flow debe estar publicado en la WABA seleccionada." });
            const mapping = await prisma.aiKnowledgeFlow.upsert({
                where: { knowledgeEntryId_whatsappAccountId: { knowledgeEntryId, whatsappAccountId } },
                create: { workspaceId, knowledgeEntryId, whatsappAccountId, flowId: flow.id, flowName: flow.name, flowCta: cta },
                update: { flowId: flow.id, flowName: flow.name, flowCta: cta }
            });
            return res.json({ mapping });
        } catch {
            return res.status(502).json({ error: "No se pudo validar o guardar el Flow." });
        }
    }

    private static async loadIndexData(req: Request) {
        const workspaceId = req.user!.workspaceId;

        try {
            const timezone = await SendPolicyService.timezoneFor(workspaceId);

            const [
                settings,
                entries,
                stats,
                monthlyRepliesUsed,
                suggestionsToday,
                aiUsage,
                aiUsageReport,
                ragNumbers
            ] = await Promise.all([
                    AiSettingsService.get(workspaceId),
                    KnowledgeService.list(workspaceId),
                    AiSuggestionService.stats(
                        workspaceId,
                        new Date(Date.now() - THIRTY_DAYS_MS)
                    ),
                    prisma.message.count({
                        where: {
                            workspaceId,
                            direction: MessageDirection.OUT,
                            source: MessageSource.AUTOMATIC,
                            aiSuggestionId: { not: null },
                            createdAt: { gte: startOfMonthIn(timezone) }
                        }
                    }),
                    prisma.aiSuggestion.count({
                        where: {
                            workspaceId,
                            createdAt: { gte: startOfTodayIn(timezone) }
                        }
                    }),
                    AiUsageService.getCurrentMonthUsage(workspaceId, timezone),
                    AiUsageService.getMonthlyReport(workspaceId, 12),
                    prisma.whatsAppNumber.findMany({
                        where: {
                            isActive: true,
                            whatsappAccount: { workspaceId, isActive: true }
                        },
                        select: {
                            id: true,
                            displayName: true,
                            phoneNumber: true,
                            ragEnabled: true,
                            whatsappAccountId: true,
                            whatsappAccount: { select: { displayName: true } }
                        },
                        orderBy: { displayName: "asc" }
                    })
                ]);

            return {
                settings,
                entries,
                stats,
                monthlyRepliesUsed,
                suggestionsToday,
                aiUsage,
                aiUsageReport,
                ragNumbers,
                aiMaxSuggestionsPerDay: appConfig.aiMaxSuggestionsPerDay,
                providerLabel: aiProviderLabel(),
                providerReady: isProviderConfigured(),
                globalEnabled: appConfig.ai.enabled,
                defaultModel: appConfig.ai.model,
                schemaReady: true
            };
        } catch {
            /**
             * Si la migración de IA todavía no se aplicó, la pantalla debe
             * abrir igual y decirlo, no tumbar el panel de administración.
             */
            return {
                settings: AiSettingsService.defaults(),
                entries: [],
                stats: EMPTY_STATS,
                monthlyRepliesUsed: 0,
                suggestionsToday: 0,
                aiUsage: null,
                aiUsageReport: [],
                ragNumbers: [],
                aiMaxSuggestionsPerDay: appConfig.aiMaxSuggestionsPerDay,
                providerLabel: aiProviderLabel(),
                providerReady: isProviderConfigured(),
                globalEnabled: appConfig.ai.enabled,
                defaultModel: appConfig.ai.model,
                schemaReady: false
            };
        }
    }

    static async index(req: Request, res: Response) {
        /** Se nombra la clase a propósito: Express llama al handler sin `this`. */
        const data = await AdminAiController.loadIndexData(req);

        const workspace = await prisma.workspace.findUnique({
            where: { id: req.user!.workspaceId },
            select: { aiMultilangLanguages: true }
        });

        const response = {
            multilangLanguages: workspace?.aiMultilangLanguages ?? [],
            aiLimitsHidden: appConfig.aiLimitsHidden,
            ...data,
            success: req.query.success || null,
            error: req.query.error || null
        };
        if (req.accepts("json") && !req.accepts("html")) {
            return res.json({ ...response, entries: data.entries.map(({ id, question, answer, buttons, keywords, priority, isActive }) => ({ id, question, answer, buttons, keywords, priority, isActive })) });
        }
        return res.redirect("/panel/admin/ai");
    }

    /** Idiomas de respuesta de la IA: español siempre; inglés/portugués opt-in. */
    static async resetSettings(req: Request, res: Response) {
        try {
            await AiSettingsService.reset(
                req.user!.workspaceId,
                req.user!.id
            );
            return res.redirect("/panel/admin/ai?success=reset");
        } catch {
            return res.redirect("/panel/admin/ai?error=settings");
        }
    }

    static async saveLanguages(req: Request, res: Response) {
        const languages: string[] = [];

        if (req.body?.english === "true") {
            languages.push("en");
        }

        if (req.body?.portuguese === "true") {
            languages.push("pt");
        }

        await prisma.workspace.update({
            where: { id: req.user!.workspaceId },
            data: { aiMultilangLanguages: languages }
        });

        return res.redirect("/panel/admin/ai?success=languages");
    }

    static async saveSettings(req: Request, res: Response) {
        const parsed = aiSettingsSchema.safeParse(req.body);

        if (!parsed.success) {
            return res.redirect("/panel/admin/ai?error=validation");
        }

        try {
            await AiSettingsService.save(
                req.user!.workspaceId,
                req.user!.id,
                {
                    enabled: parsed.data.enabled,
                    mode: parsed.data.mode,
                    systemPrompt: parsed.data.systemPrompt,
                    tone: parsed.data.tone,
                    language: parsed.data.language,
                    confidenceMin: parsed.data.confidenceMin,
                    maxRepliesPerDay: parsed.data.maxRepliesPerDay,
                    maxRepliesPerThread: parsed.data.maxRepliesPerThread,
                    monthlyBudgetCents: parsed.data.monthlyBudgetCents,
                    handoffKeywords: splitKeywords(parsed.data.handoffKeywords),
                    model: parsed.data.model
                }
            );

            await LogService.create({
                workspaceId: req.user!.workspaceId,
                level: LogLevel.INFO,
                module: LogModule.AI,
                action: "AI_SETTINGS_UPDATED",
                message: "Se actualizaron los ajustes de IA.",
                payload: {
                    enabled: parsed.data.enabled,
                    mode: parsed.data.mode,
                    confidenceMin: parsed.data.confidenceMin,
                    maxRepliesPerDay: parsed.data.maxRepliesPerDay,
                    maxRepliesPerThread: parsed.data.maxRepliesPerThread,
                    monthlyBudgetCents: parsed.data.monthlyBudgetCents,
                    model: parsed.data.model || null
                }
            });

            return res.redirect("/panel/admin/ai?success=settings");
        } catch {
            return res.redirect("/panel/admin/ai?error=settings");
        }
    }

    static async createEntry(req: Request, res: Response) {
        const parsed = createKnowledgeEntrySchema.safeParse(req.body);

        if (!parsed.success) {
            return res.redirect("/panel/admin/ai?error=validation");
        }

        let buttons: InteractiveButton[] | null;

        try {
            buttons = parseKnowledgeButtons(
                toStringArray(req.body?.buttonTitle)
            );
        } catch {
            return res.redirect("/panel/admin/ai?error=buttons");
        }

        try {
            const entry = await KnowledgeService.create(
                req.user!.workspaceId,
                req.user!.id,
                {
                    question: parsed.data.question,
                    answer: parsed.data.answer,
                    buttons,
                    keywords: splitKeywords(parsed.data.keywords),
                    priority: parsed.data.priority
                }
            );

            await LogService.create({
                workspaceId: req.user!.workspaceId,
                level: LogLevel.INFO,
                module: LogModule.AI,
                action: "AI_KNOWLEDGE_CREATED",
                message: "Se creó una entrada de la base de conocimiento.",
                payload: { entryId: entry.id }
            });

            return res.redirect("/panel/admin/ai?success=knowledge");
        } catch {
            return res.redirect("/panel/admin/ai?error=knowledge");
        }
    }

    static async showEditEntry(req: Request, res: Response) {
        const entryId = getRequiredParam(req, "id");

        try {
            const entry = await KnowledgeService.getById(
                req.user!.workspaceId,
                entryId
            );

            if (req.accepts("json") && !req.accepts("html")) {
                return res.json({ entry: { id: entry.id, question: entry.question, answer: entry.answer, buttons: entry.buttons, keywords: entry.keywords, priority: entry.priority, isActive: entry.isActive } });
            }
            return res.redirect(`/panel/admin/ai/knowledge/${encodeURIComponent(entryId)}${req.query.error ? `?error=${encodeURIComponent(String(req.query.error))}` : ""}`);
        } catch {
            return res.redirect("/panel/admin/ai?error=knowledge");
        }
    }

    static async updateEntry(req: Request, res: Response) {
        const entryId = getRequiredParam(req, "id");
        const parsed = updateKnowledgeEntrySchema.safeParse(req.body);

        if (!parsed.success) {
            const entry = await KnowledgeService.getById(
                req.user!.workspaceId,
                entryId
            ).catch(() => null);

            if (!entry) {
                return res.redirect("/panel/admin/ai?error=knowledge");
            }

            return res.redirect(`/panel/admin/ai/knowledge/${encodeURIComponent(entryId)}?error=validation`);
        }

        let buttons: InteractiveButton[] | null;

        try {
            buttons = parseKnowledgeButtons(
                toStringArray(req.body?.buttonTitle)
            );
        } catch {
            return res.redirect(`/panel/admin/ai/knowledge/${encodeURIComponent(entryId)}?error=buttons`);
        }

        try {
            await KnowledgeService.update(
                req.user!.workspaceId,
                entryId,
                {
                    question: parsed.data.question,
                    answer: parsed.data.answer,
                    buttons,
                    keywords: splitKeywords(parsed.data.keywords),
                    priority: parsed.data.priority
                }
            );

            await LogService.create({
                workspaceId: req.user!.workspaceId,
                level: LogLevel.INFO,
                module: LogModule.AI,
                action: "AI_KNOWLEDGE_UPDATED",
                message: "Se actualizó una entrada de la base de conocimiento.",
                payload: { entryId }
            });

            return res.redirect("/panel/admin/ai?success=knowledge");
        } catch {
            return res.redirect("/panel/admin/ai?error=knowledge");
        }
    }

    static async setEntryActive(req: Request, res: Response) {
        const entryId = getRequiredParam(req, "id");
        const isActive = req.body?.isActive === "true";

        try {
            await KnowledgeService.setActive(
                req.user!.workspaceId,
                entryId,
                isActive
            );

            return res.redirect("/panel/admin/ai?success=knowledge");
        } catch {
            return res.redirect("/panel/admin/ai?error=knowledge");
        }
    }

    static async deleteEntry(req: Request, res: Response) {
        const entryId = getRequiredParam(req, "id");

        try {
            const entry = await KnowledgeService.getById(
                req.user!.workspaceId,
                entryId
            );

            if (!entry) {
                return res.redirect("/panel/admin/ai?error=knowledge");
            }

            await KnowledgeService.remove(req.user!.workspaceId, entry.id);

            await LogService.create({
                workspaceId: req.user!.workspaceId,
                level: LogLevel.INFO,
                module: LogModule.AI,
                action: "KNOWLEDGE_DELETED",
                message: "Se eliminó una entrada de la base de conocimiento.",
                payload: { entryId: entry.id }
            }).catch(() => undefined);

            return res.redirect("/panel/admin/ai?success=knowledge_deleted");
        } catch {
            return res.redirect("/panel/admin/ai?error=knowledge");
        }
    }

    static async deleteAllKnowledge(req: Request, res: Response) {
        const confirmation = typeof req.body?.confirm === "string" ? req.body.confirm.trim().toUpperCase() : "";
        if (confirmation !== "BORRAR") {
            return res.redirect("/panel/admin/ai?error=confirm");
        }

        try {
            const deleted = await KnowledgeService.removeAll(req.user!.workspaceId);
            await LogService.create({
                workspaceId: req.user!.workspaceId,
                level: LogLevel.WARN,
                module: LogModule.AI,
                action: "KNOWLEDGE_DELETED_ALL",
                message: "Se eliminaron todas las entradas de conocimiento.",
                payload: { deleted: deleted.count }
            }).catch(() => undefined);
            return res.redirect(`/panel/admin/ai?success=knowledge_deleted_all&count=${deleted.count}`);
        } catch {
            return res.redirect("/panel/admin/ai?error=knowledge");
        }
    }

    static async test(req: Request, res: Response) {
        const parsed = aiTestSchema.safeParse(req.body);

        if (!parsed.success) {
            if (req.accepts("json") && !req.accepts("html")) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Pregunta inválida." });
            return res.redirect("/panel/admin/ai?error=test");
        }

        try {
            const testResult = await AiSuggestionService.preview({
                workspaceId: req.user!.workspaceId,
                question: parsed.data.question,
                phoneNumberId: parsed.data.phoneNumberId
            });

            if (req.accepts("json") && !req.accepts("html")) return res.json({ testResult });
            return res.redirect("/panel/admin/ai?success=test");
        } catch (error) {
            if (req.accepts("json") && !req.accepts("html")) return res.status(400).json({ error: error instanceof Error ? error.message : "No se pudo probar la IA." });
            return res.redirect("/panel/admin/ai?error=test");
        }
    }
}
