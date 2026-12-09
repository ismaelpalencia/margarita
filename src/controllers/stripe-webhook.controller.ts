import { Request, Response } from "express";
import { PlanActivationSource, PlanSubscriptionStatus, ProductPlan, Prisma } from "@prisma/client";

import { prisma } from "../config/prisma";
import { StripeBillingService, StripeSubscriptionSnapshot } from "../services/stripe-billing.service";
import { planEntitlements } from "../services/plan-catalog";

type StripeEvent = {
    id: string;
    type: string;
    data: { object: Record<string, unknown> & { id?: string; metadata?: Record<string, string> } };
};

function dateFromSeconds(value: unknown): Date | null {
    return typeof value === "number" && Number.isFinite(value) ? new Date(value * 1000) : null;
}

function planFromMetadata(value: unknown): ProductPlan | null {
    return typeof value === "string" && Object.values(ProductPlan).includes(value as ProductPlan)
        ? value as ProductPlan
        : null;
}

function stripeReferenceId(value: unknown): string | null {
    if (typeof value === "string") return value;
    if (value && typeof value === "object" && "id" in value) {
        const id = (value as { id?: unknown }).id;
        return typeof id === "string" ? id : null;
    }
    return null;
}

export class StripeWebhookController {
    static async receive(req: Request, res: Response) {
        const rawBody = (req as Request & { rawBody?: string }).rawBody;
        if (!rawBody || !StripeBillingService.verifyWebhookSignature(rawBody, req.header("stripe-signature"))) {
            return res.sendStatus(400);
        }

        let event: StripeEvent;
        try {
            event = JSON.parse(rawBody) as StripeEvent;
        } catch {
            return res.sendStatus(400);
        }
        if (!event.id || !event.type || !event.data?.object) return res.sendStatus(400);

        try {
            await prisma.billingWebhookEvent.create({
                data: {
                    provider: "STRIPE",
                    providerEventId: event.id,
                    eventType: event.type
                }
            });
        } catch (error) {
            if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
                const prior = await prisma.billingWebhookEvent.findUnique({
                    where: { provider_providerEventId: { provider: "STRIPE", providerEventId: event.id } },
                    select: { processedAt: true }
                });
                if (prior?.processedAt) return res.sendStatus(200);
                // Un evento sin procesar pudo interrumpirse en un reinicio.
                // Se vuelve a procesar idempotentemente.
            } else {
                throw error;
            }
        }

        try {
            const workspaceId = await this.process(event);
            await prisma.billingWebhookEvent.update({
                where: { provider_providerEventId: { provider: "STRIPE", providerEventId: event.id } },
                data: { workspaceId, processedAt: new Date() }
            });
            return res.sendStatus(200);
        } catch {
            await prisma.billingWebhookEvent.deleteMany({
                where: { provider: "STRIPE", providerEventId: event.id, processedAt: null }
            }).catch(() => undefined);
            // Stripe reintentará eventos con respuesta 5xx.
            return res.sendStatus(500);
        }
    }

    private static async process(event: StripeEvent): Promise<string | null> {
        const object = event.data.object;
        if (event.type === "checkout.session.expired") {
            const workspaceId = typeof object.client_reference_id === "string" ? object.client_reference_id : null;
            const metadata = object.metadata as Record<string, string> | undefined;
            const checkoutKey = metadata?.checkoutKey;
            if (workspaceId && checkoutKey) {
                await prisma.workspaceSubscription.updateMany({
                    where: {
                        workspaceId,
                        status: PlanSubscriptionStatus.PENDING_PAYMENT,
                        trialStartedAt: null,
                        trialCheckoutKey: checkoutKey
                    },
                    data: { trialCheckoutKey: null, billingCheckoutPlan: null }
                });
            }
            return workspaceId;
        }

        let subscriptionId: string | null = null;
        let workspaceId: string | null = null;
        let eventSnapshot: StripeSubscriptionSnapshot | null = null;
        const metadata = object.metadata as Record<string, string> | undefined;

        if (event.type === "checkout.session.completed") {
            if (object.mode !== "subscription") return null;
            subscriptionId = stripeReferenceId(object.subscription);
            workspaceId = typeof object.client_reference_id === "string"
                ? object.client_reference_id
                : metadata?.workspaceId || null;
        } else if (event.type.startsWith("customer.subscription.")) {
            subscriptionId = typeof object.id === "string" ? object.id : null;
            workspaceId = metadata?.workspaceId || null;
            eventSnapshot = object as unknown as StripeSubscriptionSnapshot;
        } else if (event.type === "invoice.paid" || event.type === "invoice.payment_failed") {
            const parent = object.parent as { subscription_details?: { subscription?: unknown } } | undefined;
            const rawId = object.subscription ?? parent?.subscription_details?.subscription;
            subscriptionId = stripeReferenceId(rawId);
        } else {
            return null;
        }

        if (!subscriptionId) return null;
        const snapshot = event.type === "customer.subscription.deleted" && eventSnapshot
            ? eventSnapshot
            : await StripeBillingService.getSubscription(subscriptionId);
        const resolvedWorkspaceId = workspaceId || snapshot.metadata?.workspaceId || null;
        if (!resolvedWorkspaceId) return null;
        await this.applySubscription(resolvedWorkspaceId, snapshot);
        return resolvedWorkspaceId;
    }

    private static async applySubscription(
        workspaceId: string,
        snapshot: StripeSubscriptionSnapshot
    ): Promise<void> {
        const current = await prisma.workspaceSubscription.findUnique({
            where: { workspaceId },
            select: { trialStartedAt: true, graceEndsAt: true, trialCheckoutKey: true }
        });
        if (!current) return;

        const priceId = snapshot.items?.data?.[0]?.price?.id;
        const plan = planFromMetadata(snapshot.metadata?.plan)
            || (priceId ? StripeBillingService.planForPrice(priceId) : null);
        if (!plan) return;

        const customerId = typeof snapshot.customer === "string"
            ? snapshot.customer
            : snapshot.customer?.id || null;
        const trialing = snapshot.status === "trialing";
        const grace = snapshot.status === "past_due" || snapshot.status === "unpaid";
        const cancelled = snapshot.status === "canceled" || snapshot.status === "incomplete_expired";
        const status = trialing
            ? PlanSubscriptionStatus.TRIALING
            : grace
                ? PlanSubscriptionStatus.GRACE_PERIOD
                : cancelled
                    ? PlanSubscriptionStatus.CANCELLED
                    : snapshot.status === "active"
                        ? PlanSubscriptionStatus.ACTIVE
                        : PlanSubscriptionStatus.PENDING_PAYMENT;
        const periodStartedAt = dateFromSeconds(snapshot.current_period_start);
        const periodEndsAt = dateFromSeconds(snapshot.current_period_end);
        const trialStartedAt = dateFromSeconds(snapshot.trial_start) || (trialing ? current.trialStartedAt || new Date() : current.trialStartedAt);
        const trialEndsAt = dateFromSeconds(snapshot.trial_end);
        const graceEndsAt = grace
            ? current.graceEndsAt && current.graceEndsAt > new Date()
                ? current.graceEndsAt
                : new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
            : null;
        const entitlements = planEntitlements(plan);
        const checkoutKey = snapshot.metadata?.checkoutKey;

        await prisma.workspaceSubscription.update({
                where: { workspaceId },
                data: {
                    plan,
                    status,
                    activationSource: PlanActivationSource.STRIPE_BILLING,
                    periodStartedAt,
                    periodEndsAt,
                    trialStartedAt,
                    trialEndsAt,
                    graceEndsAt,
                    cancelAtPeriodEnd: Boolean(snapshot.cancel_at_period_end),
                    billingProvider: "STRIPE",
                    billingCustomerId: customerId,
                    billingSubscriptionId: snapshot.id,
                    pendingPlan: null,
                    pendingPlanEffectiveAt: null,
                    trialCheckoutKey: checkoutKey && checkoutKey === current.trialCheckoutKey
                        ? null
                        : current.trialCheckoutKey,
                    billingCheckoutPlan: checkoutKey && checkoutKey === current.trialCheckoutKey
                        ? null
                        : undefined,
                    ...entitlements
                }
            });
    }
}
