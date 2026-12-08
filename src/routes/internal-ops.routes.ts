import { Router, Request, Response, NextFunction } from "express";
import rateLimit from "express-rate-limit";
import { createHash, timingSafeEqual } from "node:crypto";
import { PlanActivationSource, PlanSubscriptionStatus, ProductPlan } from "@prisma/client";
import { z } from "zod";

import { prisma } from "../config/prisma";
import { LogLevel, LogModule } from "@prisma/client";
import { LogService } from "../services/log.service";

const router = Router();
router.use(rateLimit({ windowMs: 60_000, max: 30, standardHeaders: true, legacyHeaders: false }));

function authorize(req: Request, res: Response, next: NextFunction) {
    const expected = process.env.OPS_API_TOKEN || "";
    const provided = req.header("authorization")?.replace(/^Bearer\s+/i, "") || "";
    if (expected.length < 32 || provided.length < 32) return res.sendStatus(503);
    const a = createHash("sha256").update(expected).digest();
    const b = createHash("sha256").update(provided).digest();
    if (!timingSafeEqual(a, b)) return res.sendStatus(401);
    next();
}

router.use(authorize);

const planSchema = z.enum(["AUTOSERVICIO", "NEGOCIO", "PRO"]);
const activateSchema = z.object({
    plan: planSchema,
    amountMxnCents: z.number().int().positive(),
    reference: z.string().trim().min(3).max(120),
    recordedBy: z.string().trim().min(2).max(120),
    months: z.number().int().min(1).max(24),
    aiRepliesLimit: z.number().int().min(1).max(1_000_000),
    callMinutesLimit: z.number().int().min(0).max(1_000_000),
    receivedAt: z.string().datetime().optional(),
    internalNote: z.string().trim().max(1000).optional()
});

function planEntitlements(plan: ProductPlan) {
    if (plan === ProductPlan.AUTOSERVICIO) return { maxUsers: 2, maxNumbers: 1, campaignsEnabled: false, callsEnabled: false, advancedReportsEnabled: false };
    if (plan === ProductPlan.NEGOCIO) return { maxUsers: 6, maxNumbers: 1, campaignsEnabled: true, callsEnabled: true, advancedReportsEnabled: false };
    return { maxUsers: 16, maxNumbers: 5, campaignsEnabled: true, callsEnabled: true, advancedReportsEnabled: true };
}

function addMonthsClamped(date: Date, months: number): Date {
    const result = new Date(date);
    const day = result.getUTCDate();
    result.setUTCDate(1);
    result.setUTCMonth(result.getUTCMonth() + months);
    const finalDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
    result.setUTCDate(Math.min(day, finalDay));
    return result;
}

router.get("/workspaces/:slug", async (req, res) => {
    const workspace = await prisma.workspace.findUnique({
        where: { slug: req.params.slug },
        select: {
            id: true, slug: true, name: true,
            subscription: { include: { payments: { orderBy: { receivedAt: "desc" }, take: 12 } } },
            _count: { select: { users: true, whatsappAccounts: true } }
        }
    });
    if (!workspace) return res.sendStatus(404);
    return res.json(workspace);
});

router.post("/workspaces/:slug/activate", async (req, res) => {
    const parsed = activateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Datos de activación inválidos.", details: parsed.error.flatten() });
    const workspace = await prisma.workspace.findUnique({ where: { slug: req.params.slug }, select: { id: true, slug: true } });
    if (!workspace) return res.sendStatus(404);
    const value = parsed.data;
    const paymentReceivedAt = value.receivedAt ? new Date(value.receivedAt) : new Date();
    let end = new Date(paymentReceivedAt);
    const entitlements = planEntitlements(value.plan as ProductPlan);

    try {
        const subscription = await prisma.$transaction(async (tx) => {
            const previousSubscription = await tx.workspaceSubscription.findUnique({
                where: { workspaceId: workspace.id }, select: { periodEndsAt: true }
            });
            const start = previousSubscription?.periodEndsAt && previousSubscription.periodEndsAt > paymentReceivedAt
                ? previousSubscription.periodEndsAt
                : paymentReceivedAt;
            end = addMonthsClamped(start, value.months);
            await tx.workspaceSubscription.upsert({
                where: { workspaceId: workspace.id },
                create: {
                    workspaceId: workspace.id, plan: value.plan as ProductPlan,
                    status: PlanSubscriptionStatus.ACTIVE,
                    activationSource: PlanActivationSource.MANUAL_TRANSFER,
                    periodStartedAt: start, periodEndsAt: end,
                    aiRepliesLimit: value.aiRepliesLimit, callMinutesLimit: value.callMinutesLimit,
                    internalNote: value.internalNote, ...entitlements
                },
                update: {
                    plan: value.plan as ProductPlan, status: PlanSubscriptionStatus.ACTIVE,
                    activationSource: PlanActivationSource.MANUAL_TRANSFER,
                    periodStartedAt: start, periodEndsAt: end, graceEndsAt: null,
                    aiRepliesLimit: value.aiRepliesLimit, callMinutesLimit: value.callMinutesLimit,
                    internalNote: value.internalNote, ...entitlements
                }
            });
            await tx.manualPlanPayment.create({
                data: {
                    workspaceId: workspace.id, amountMxnCents: value.amountMxnCents,
                    reference: value.reference, receivedAt: paymentReceivedAt, periodStartsAt: start,
                    periodEndsAt: end, recordedBy: value.recordedBy
                }
            });
            await tx.workspace.update({ where: { id: workspace.id }, data: { status: "ACTIVE" } });
            return tx.workspaceSubscription.findUnique({ where: { workspaceId: workspace.id } });
        });
        await LogService.create({ workspaceId: workspace.id, level: LogLevel.INFO, module: LogModule.SYSTEM,
            action: "PLAN_ACTIVATED_BY_OPERATOR", message: `Plan ${value.plan} activado desde la herramienta interna.`,
            payload: { plan: value.plan, periodEndsAt: end.toISOString(), reference: value.reference, recordedBy: value.recordedBy }
        }).catch(() => undefined);
        return res.json(subscription);
    } catch (error) {
        if (String(error).includes("ManualPlanPayment_workspaceId_reference_key")) return res.status(409).json({ error: "La referencia de pago ya está registrada." });
        throw error;
    }
});

router.post("/workspaces/:slug/status", async (req, res) => {
    const parsed = z.object({ status: z.enum(["GRACE_PERIOD", "SUSPENDED", "CANCELLED", "ACTIVE"]), graceEndsAt: z.string().datetime().optional(), internalNote: z.string().trim().max(1000).optional() }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Estado inválido." });
    const workspace = await prisma.workspace.findUnique({ where: { slug: req.params.slug }, select: { id: true } });
    if (!workspace) return res.sendStatus(404);
    const subscription = await prisma.workspaceSubscription.update({
        where: { workspaceId: workspace.id },
        data: { status: parsed.data.status as PlanSubscriptionStatus, graceEndsAt: parsed.data.graceEndsAt ? new Date(parsed.data.graceEndsAt) : null, internalNote: parsed.data.internalNote }
    });
    if (parsed.data.status === "SUSPENDED" || parsed.data.status === "CANCELLED") {
        await prisma.workspace.update({ where: { id: workspace.id }, data: { status: "SUSPENDED" } });
    } else if (parsed.data.status === "ACTIVE" || parsed.data.status === "GRACE_PERIOD") {
        await prisma.workspace.update({ where: { id: workspace.id }, data: { status: "ACTIVE" } });
    }
    await LogService.create({ workspaceId: workspace.id, level: LogLevel.WARN, module: LogModule.SYSTEM, action: "PLAN_STATUS_CHANGED_BY_OPERATOR", message: `Estado comercial actualizado a ${parsed.data.status}.` }).catch(() => undefined);
    return res.json(subscription);
});

export default router;
