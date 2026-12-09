import { Router, Request, Response, NextFunction } from "express";
import rateLimit from "express-rate-limit";
import { createHash, timingSafeEqual } from "node:crypto";
import { PlanActivationSource, PlanSubscriptionStatus, ProductPlan, WorkspaceProfile, Prisma } from "@prisma/client";
import { z } from "zod";

import { prisma } from "../config/prisma";
import { LogLevel, LogModule } from "@prisma/client";
import { LogService } from "../services/log.service";
import { PRODUCT_PRICING } from "../content/pricing";
import { PlatformTenantService } from "../services/platform-tenant.service";
import { passwordSchema } from "../validations/password.validation";
import { MetaWabaSubscriptionService } from "../services/meta-waba-subscription.service";
import { isOverPlanCapacity, isPlanDowngrade, planEntitlements } from "../services/plan-catalog";

const router = Router();
router.use(rateLimit({ windowMs: 60_000, max: 30, standardHeaders: true, legacyHeaders: false }));

function authorize(req: Request, res: Response, next: NextFunction) {
    const expected = process.env.PLATFORM_OPS_TOKEN || process.env.OPS_API_TOKEN || "";
    const provided = req.header("authorization")?.replace(/^Bearer\s+/i, "") || "";
    if (expected.length < 32 || provided.length < 32) return res.sendStatus(503);
    const a = createHash("sha256").update(expected).digest();
    const b = createHash("sha256").update(provided).digest();
    if (!timingSafeEqual(a, b)) return res.sendStatus(401);
    next();
}

router.use(authorize);

const provisionTenantSchema = z.object({
    name: z.string().trim().min(2).max(120),
    slug: z.string().trim().toLowerCase().min(2).max(60).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
    profile: z.enum(["COMERCIO", "SERVICIOS", "GENERICO"]).default("GENERICO"),
    adminName: z.string().trim().min(2).max(120),
    adminEmail: z.string().trim().email().toLowerCase().max(254),
    adminPassword: passwordSchema,
    operator: z.string().trim().min(2).max(120)
});

router.get("/workspaces", async (req, res) => {
    const limitValue = Number(req.query.limit ?? 50);
    const limit = Number.isInteger(limitValue) ? Math.min(100, Math.max(1, limitValue)) : 50;
    const cursor = typeof req.query.cursor === "string" ? req.query.cursor : undefined;
    return res.json(await PlatformTenantService.list(limit, cursor));
});

router.post("/workspaces", async (req, res) => {
    const parsed = provisionTenantSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Datos de alta inválidos.", details: parsed.error.flatten() });
    try {
        const tenant = await PlatformTenantService.provision({
            ...parsed.data,
            profile: parsed.data.profile as WorkspaceProfile
        });
        return res.status(201).json({ ...tenant, status: "ACTIVE", subscriptionStatus: "PENDING_PAYMENT" });
    } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
            return res.status(409).json({ error: "El slug o el correo administrador ya está registrado." });
        }
        if (error instanceof Error && error.message.includes("correo administrador")) {
            return res.status(409).json({ error: error.message });
        }
        throw error;
    }
});

router.get("/workspaces/:slug/meta/subscriptions", async (req, res) => {
    const workspace = await prisma.workspace.findUnique({ where: { slug: req.params.slug }, select: { id: true } });
    if (!workspace) return res.sendStatus(404);
    const accounts = await prisma.whatsAppAccount.findMany({
        where: { workspaceId: workspace.id, isActive: true },
        select: { id: true, displayName: true, businessAccountId: true },
        orderBy: { createdAt: "asc" }
    });
    const subscriptions = await Promise.all(accounts.map(async (account) => {
        try {
            return await MetaWabaSubscriptionService.list(workspace.id, account.id);
        } catch (error) {
            return {
                accountId: account.id,
                displayName: account.displayName,
                businessAccountId: account.businessAccountId,
                expectedAppId: process.env.META_APP_ID?.trim() || null,
                apps: [],
                subscribed: false,
                error: error instanceof Error ? error.message : "No se pudo consultar la suscripción."
            };
        }
    }));
    return res.json({ workspace: req.params.slug, subscriptions });
});

router.post("/workspaces/:slug/meta/:accountId/reconcile", async (req, res) => {
    const operator = z.string().trim().min(2).max(120).safeParse(req.body?.operator);
    if (!operator.success) return res.status(400).json({ error: "Indica el operador que inició la reconciliación." });
    const workspace = await prisma.workspace.findUnique({ where: { slug: req.params.slug }, select: { id: true, slug: true } });
    if (!workspace) return res.sendStatus(404);
    try {
        const result = await MetaWabaSubscriptionService.reconcile(workspace.id, req.params.accountId);
        await LogService.create({
            workspaceId: workspace.id,
            level: LogLevel.INFO,
            module: LogModule.WHATSAPP_ACCOUNT,
            action: "WABA_WEBHOOK_SUBSCRIPTION_CONFIRMED",
            message: "Se confirmó la suscripción de la aplicación central al webhook de la WABA.",
            payload: { operator: operator.data, accountId: result.accountId, businessAccountId: result.businessAccountId, appId: result.expectedAppId }
        });
        return res.json(result);
    } catch (error) {
        return res.status(502).json({ error: error instanceof Error ? error.message : "No se pudo confirmar la suscripción Meta." });
    }
});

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

function expectedBaseAmountMxnCents(plan: ProductPlan, months: number): number {
    const planName = plan === ProductPlan.AUTOSERVICIO ? "Autoservicio" : plan === ProductPlan.NEGOCIO ? "Negocio" : "Pro";
    const monthly = PRODUCT_PRICING.plans.find((item) => item.name === planName)?.monthly;
    return Math.round((monthly ?? 0) * months * 1.16 * 100);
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

router.get("/workspaces/:slug/payments/:reference", async (req, res) => {
    const workspace = await prisma.workspace.findUnique({ where: { slug: req.params.slug }, select: { id: true } });
    if (!workspace) return res.sendStatus(404);
    const payment = await prisma.manualPlanPayment.findUnique({
        where: { workspaceId_reference: { workspaceId: workspace.id, reference: req.params.reference } },
        select: { id: true, amountMxnCents: true, reference: true, receivedAt: true, periodStartsAt: true, periodEndsAt: true, recordedBy: true }
    });
    if (!payment) return res.sendStatus(404);
    return res.json(payment);
});

router.post("/workspaces/:slug/activate", async (req, res) => {
    const parsed = activateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Datos de activación inválidos.", details: parsed.error.flatten() });
    const workspace = await prisma.workspace.findUnique({ where: { slug: req.params.slug }, select: { id: true, slug: true } });
    if (!workspace) return res.sendStatus(404);
    const billingSource = await prisma.workspaceSubscription.findUnique({
        where: { workspaceId: workspace.id }, select: { activationSource: true }
    });
    if (billingSource?.activationSource === PlanActivationSource.STRIPE_BILLING) {
        return res.status(409).json({ error: "Este plan se cobra con Stripe. Cambia su precio en Stripe y deja que el webhook sincronice el cambio; no registres una transferencia manual." });
    }
    const value = parsed.data;
    const expectedAmount = expectedBaseAmountMxnCents(value.plan as ProductPlan, value.months);
    if (value.amountMxnCents < expectedAmount) {
        return res.status(400).json({ error: "El importe recibido está por debajo del precio base del plan más IVA.", expectedMinimumMxnCents: expectedAmount });
    }
    const paymentReceivedAt = value.receivedAt ? new Date(value.receivedAt) : new Date();
    let end = new Date(paymentReceivedAt);
    const entitlements = planEntitlements(value.plan as ProductPlan);

    try {
        const subscription = await prisma.$transaction(async (tx) => {
            const previousSubscription = await tx.workspaceSubscription.findUnique({
                where: { workspaceId: workspace.id }, select: { plan: true, periodEndsAt: true }
            });
            const start = previousSubscription?.periodEndsAt && previousSubscription.periodEndsAt > paymentReceivedAt
                ? previousSubscription.periodEndsAt
                : paymentReceivedAt;
            end = addMonthsClamped(start, value.months);
            const scheduleDowngrade = Boolean(
                previousSubscription?.periodEndsAt &&
                previousSubscription.periodEndsAt > paymentReceivedAt &&
                isPlanDowngrade(previousSubscription.plan, value.plan as ProductPlan)
            );
            if (scheduleDowngrade) {
                const [activeUsers, activeNumbers] = await Promise.all([
                    tx.user.count({ where: { workspaceId: workspace.id, isActive: true } }),
                    tx.whatsAppNumber.count({
                        where: { isActive: true, whatsappAccount: { workspaceId: workspace.id, isActive: true } }
                    })
                ]);
                if (isOverPlanCapacity({ activeUsers, activeNumbers, entitlements })) {
                    const limits = [
                        activeUsers > entitlements.maxUsers ? `${activeUsers} usuarios activos; el plan permite ${entitlements.maxUsers}` : null,
                        activeNumbers > entitlements.maxNumbers ? `${activeNumbers} números activos; el plan permite ${entitlements.maxNumbers}` : null
                    ].filter(Boolean).join("; ");
                    throw new Error(`PLAN_DOWNGRADE_CAPACITY:${limits}`);
                }
            }
            await tx.workspaceSubscription.upsert({
                where: { workspaceId: workspace.id },
                create: {
                    workspaceId: workspace.id, plan: value.plan as ProductPlan,
                    status: PlanSubscriptionStatus.ACTIVE,
                    activationSource: PlanActivationSource.MANUAL_TRANSFER,
                    periodStartedAt: start, periodEndsAt: end,
                    internalNote: value.internalNote, ...entitlements
                },
                update: {
                    ...(scheduleDowngrade ? {} : { plan: value.plan as ProductPlan, ...entitlements }),
                    status: PlanSubscriptionStatus.ACTIVE,
                    activationSource: PlanActivationSource.MANUAL_TRANSFER,
                    periodStartedAt: start, periodEndsAt: end, graceEndsAt: null,
                    pendingPlan: scheduleDowngrade ? value.plan as ProductPlan : null,
                    pendingPlanEffectiveAt: scheduleDowngrade ? start : null,
                    internalNote: value.internalNote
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
        const isScheduled = Boolean(subscription?.pendingPlan);
        await LogService.create({ workspaceId: workspace.id, level: LogLevel.INFO, module: LogModule.SYSTEM,
            action: isScheduled ? "PLAN_DOWNGRADE_SCHEDULED_BY_OPERATOR" : "PLAN_ACTIVATED_BY_OPERATOR",
            message: isScheduled
                ? `Plan ${value.plan} programado para el siguiente periodo.`
                : `Plan ${value.plan} activado desde la herramienta interna.`,
            payload: {
                plan: value.plan,
                effectiveAt: subscription?.pendingPlanEffectiveAt?.toISOString() ?? null,
                periodEndsAt: end.toISOString(),
                reference: value.reference,
                recordedBy: value.recordedBy
            }
        }).catch(() => undefined);
        return res.json(subscription);
    } catch (error) {
        if (error instanceof Error && error.message.startsWith("PLAN_DOWNGRADE_CAPACITY:")) {
            return res.status(409).json({
                error: "Antes de programar la baja, desactiva usuarios o números para ajustarte al nuevo plan.",
                details: error.message.slice("PLAN_DOWNGRADE_CAPACITY:".length)
            });
        }
        if (String(error).includes("ManualPlanPayment_workspaceId_reference_key")) return res.status(409).json({ error: "La referencia de pago ya está registrada." });
        throw error;
    }
});

router.post("/workspaces/:slug/status", async (req, res) => {
    const parsed = z.object({ status: z.enum(["GRACE_PERIOD", "SUSPENDED", "CANCELLED"]), graceEndsAt: z.string().datetime().optional(), internalNote: z.string().trim().max(1000).optional() }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Estado inválido." });
    const workspace = await prisma.workspace.findUnique({ where: { slug: req.params.slug }, select: { id: true } });
    if (!workspace) return res.sendStatus(404);
    if (parsed.data.status === "GRACE_PERIOD") {
        const current = await prisma.workspaceSubscription.findUnique({ where: { workspaceId: workspace.id }, select: { status: true } });
        if (!current) return res.status(409).json({ error: "No hay suscripción que pueda pasar a periodo de gracia." });
        if (current.status !== "ACTIVE" && current.status !== "GRACE_PERIOD") {
            return res.status(409).json({ error: "La gracia no reactiva instalaciones suspendidas o canceladas. Registra un pago para reactivarla." });
        }
        if (!parsed.data.graceEndsAt || new Date(parsed.data.graceEndsAt).getTime() <= Date.now()) {
            return res.status(400).json({ error: "Indica una fecha futura para terminar el periodo de gracia." });
        }
    }
    const subscription = await prisma.workspaceSubscription.update({
        where: { workspaceId: workspace.id },
        data: { status: parsed.data.status as PlanSubscriptionStatus, graceEndsAt: parsed.data.graceEndsAt ? new Date(parsed.data.graceEndsAt) : null, internalNote: parsed.data.internalNote }
    });
    if (parsed.data.status === "SUSPENDED" || parsed.data.status === "CANCELLED") {
        await prisma.workspace.update({ where: { id: workspace.id }, data: { status: "SUSPENDED" } });
    } else if (parsed.data.status === "GRACE_PERIOD") {
        await prisma.workspace.update({ where: { id: workspace.id }, data: { status: "ACTIVE" } });
    }
    await LogService.create({ workspaceId: workspace.id, level: LogLevel.WARN, module: LogModule.SYSTEM, action: "PLAN_STATUS_CHANGED_BY_OPERATOR", message: `Estado comercial actualizado a ${parsed.data.status}.` }).catch(() => undefined);
    return res.json(subscription);
});

export default router;
