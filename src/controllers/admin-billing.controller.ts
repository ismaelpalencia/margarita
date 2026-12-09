import { Request, Response } from "express";
import { LogLevel, LogModule, ProductPlan, PlanSubscriptionStatus } from "@prisma/client";
import { randomUUID } from "node:crypto";

import { prisma } from "../config/prisma";
import { StripeApiError, StripeBillingService } from "../services/stripe-billing.service";
import { LogService } from "../services/log.service";

function isProductPlan(value: unknown): value is ProductPlan {
    return typeof value === "string" && Object.values(ProductPlan).includes(value as ProductPlan);
}

export class AdminBillingController {
    static async createTrialCheckout(req: Request, res: Response) {
        if (!StripeBillingService.isConfigured()) {
            return res.status(503).json({ error: "La prueba con tarjeta todavía no está configurada." });
        }
        if (!isProductPlan(req.body?.plan)) {
            return res.status(400).json({ error: "Selecciona un plan válido." });
        }
        if (req.body?.acceptedTrialTerms !== true) {
            return res.status(400).json({ error: "Confirma que el plan se cobrará automáticamente al terminar los 14 días de prueba." });
        }

        const workspaceId = req.user!.workspaceId;
        const [subscription, activeNumbers] = await Promise.all([
            prisma.workspaceSubscription.findUnique({
                where: { workspaceId },
                select: {
                    plan: true, status: true, trialStartedAt: true,
                    billingSubscriptionId: true, trialCheckoutKey: true, billingCheckoutPlan: true
                }
            }),
            prisma.whatsAppNumber.count({
                where: { isActive: true, whatsappAccount: { workspaceId, isActive: true } }
            })
        ]);
        if (!subscription) return res.status(409).json({ error: "El negocio no tiene un plan preparado." });
        if (activeNumbers < 1) {
            return res.status(409).json({ error: "Conecta primero un número de WhatsApp para iniciar la prueba." });
        }
        if (subscription.trialStartedAt || subscription.billingSubscriptionId) {
            return res.status(409).json({ error: "Este negocio ya inició una prueba o tiene una suscripción de pago." });
        }
        if (subscription.status !== PlanSubscriptionStatus.PENDING_PAYMENT) {
            return res.status(409).json({ error: "El estado del plan no permite iniciar una prueba nueva." });
        }
        if (subscription.trialCheckoutKey && subscription.billingCheckoutPlan !== req.body.plan) {
            return res.status(409).json({ error: "Hay un checkout pendiente para otro plan. Termínalo o espera a que expire." });
        }

        let priceId: string;
        try {
            priceId = await StripeBillingService.validatedPriceForPlan(req.body.plan);
        } catch {
            return res.status(503).json({ error: "El precio de Stripe no está configurado correctamente para este plan." });
        }

        const checkoutKey = subscription.trialCheckoutKey || randomUUID();
        if (!subscription.trialCheckoutKey) {
            const claimed = await prisma.workspaceSubscription.updateMany({
                where: {
                    workspaceId,
                    status: PlanSubscriptionStatus.PENDING_PAYMENT,
                    trialStartedAt: null,
                    billingSubscriptionId: null,
                    trialCheckoutKey: null
                },
                data: { trialCheckoutKey: checkoutKey, billingCheckoutPlan: req.body.plan }
            });
            if (!claimed.count) {
                return res.status(409).json({ error: "El plan cambió mientras iniciabas el checkout. Actualiza la página." });
            }
        }

        try {
            const checkout = await StripeBillingService.createTrialCheckout({
                workspaceId,
                checkoutKey,
                plan: req.body.plan,
                priceId
            });
            await LogService.create({
                workspaceId,
                level: LogLevel.INFO,
                module: LogModule.SYSTEM,
                action: "TRIAL_CHECKOUT_CREATED",
                message: "Se creó un checkout de prueba de Stripe para el workspace.",
                payload: { plan: req.body.plan, checkoutSessionId: checkout.id, expiresAt: checkout.expiresAt.toISOString() }
            }).catch(() => undefined);
            return res.json({ url: checkout.url, expiresAt: checkout.expiresAt.toISOString() });
        } catch (error) {
            // No se reenvía la operación con otra clave. El mismo intento puede
            // consultarse otra vez con la clave idempotente persistida.
            if (error instanceof StripeApiError && error.status >= 400 && error.status < 500) {
                await prisma.workspaceSubscription.updateMany({
                    where: { workspaceId, status: PlanSubscriptionStatus.PENDING_PAYMENT, trialCheckoutKey: checkoutKey },
                    data: { trialCheckoutKey: null, billingCheckoutPlan: null }
                }).catch(() => undefined);
            }
            return res.status(502).json({ error: "No se pudo abrir el checkout. Intenta de nuevo en un momento." });
        }
    }

    static async createPortalSession(req: Request, res: Response) {
        if (!StripeBillingService.isConfigured()) {
            return res.status(503).json({ error: "La administración de pagos todavía no está configurada." });
        }
        const subscription = await prisma.workspaceSubscription.findUnique({
            where: { workspaceId: req.user!.workspaceId },
            select: { billingCustomerId: true }
        });
        if (!subscription?.billingCustomerId) {
            return res.status(409).json({ error: "No hay una tarjeta o suscripción de Stripe asociada a este negocio." });
        }
        try {
            const url = await StripeBillingService.createPortalSession(subscription.billingCustomerId);
            return res.json({ url });
        } catch {
            return res.status(502).json({ error: "No se pudo abrir la administración de pagos." });
        }
    }
}
