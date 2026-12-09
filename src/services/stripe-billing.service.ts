import { createHmac, timingSafeEqual } from "node:crypto";
import { ProductPlan } from "@prisma/client";

import { appConfig } from "../config/app.config";

const STRIPE_API = "https://api.stripe.com/v1";
const PRICE_ENV: Record<ProductPlan, string> = {
    [ProductPlan.AUTOSERVICIO]: "STRIPE_PRICE_ID_AUTOSERVICIO",
    [ProductPlan.NEGOCIO]: "STRIPE_PRICE_ID_NEGOCIO",
    [ProductPlan.PRO]: "STRIPE_PRICE_ID_PRO"
};
const EXPECTED_MONTHLY_MXN_CENTS: Record<ProductPlan, number> = {
    [ProductPlan.AUTOSERVICIO]: 49_900,
    [ProductPlan.NEGOCIO]: 199_000,
    [ProductPlan.PRO]: 490_000
};

export class StripeApiError extends Error {
    constructor(message: string, readonly status: number) {
        super(message);
        this.name = "StripeApiError";
    }
}

export type StripeSubscriptionSnapshot = {
    id: string;
    customer: string | { id: string } | null;
    status: string;
    current_period_start?: number;
    current_period_end?: number;
    trial_start?: number | null;
    trial_end?: number | null;
    cancel_at_period_end?: boolean;
    metadata?: Record<string, string>;
    items?: { data?: Array<{ price?: { id?: string } }> };
};

export class StripeBillingService {
    static isConfigured(): boolean {
        return Boolean(
            process.env.STRIPE_SECRET_KEY?.trim() &&
            process.env.STRIPE_WEBHOOK_SECRET?.trim()
        );
    }

    static priceId(plan: ProductPlan): string {
        const id = process.env[PRICE_ENV[plan]]?.trim();
        if (!id) throw new Error(`Falta configurar ${PRICE_ENV[plan]}.`);
        return id;
    }

    static planForPrice(priceId: string): ProductPlan | null {
        for (const plan of Object.values(ProductPlan)) {
            if (process.env[PRICE_ENV[plan]]?.trim() === priceId) return plan;
        }
        return null;
    }

    static async validatedPriceForPlan(plan: ProductPlan): Promise<string> {
        const priceId = this.priceId(plan);
        const price = await this.request<{
            id: string;
            active: boolean;
            currency: string;
            unit_amount: number | null;
            tax_behavior: string | null;
            recurring?: { interval: string; interval_count: number } | null;
        }>(`/prices/${encodeURIComponent(priceId)}`);
        if (
            price.id !== priceId || !price.active || price.currency !== "mxn" ||
            price.unit_amount !== EXPECTED_MONTHLY_MXN_CENTS[plan] ||
            price.tax_behavior !== "exclusive" || price.recurring?.interval !== "month" ||
            price.recurring.interval_count !== 1
        ) {
            throw new Error("El Price de Stripe no coincide con el importe mensual en MXN aprobado para este plan.");
        }
        return priceId;
    }

    static async createTrialCheckout(params: {
        workspaceId: string;
        checkoutKey: string;
        plan: ProductPlan;
        priceId: string;
    }): Promise<{ id: string; url: string; expiresAt: Date }> {
        if (params.priceId !== this.priceId(params.plan)) throw new Error("El precio validado ya no coincide con la configuración de Stripe.");
        const origin = new URL(appConfig.appUrl).origin;
        const body = new URLSearchParams({
            mode: "subscription",
            "line_items[0][price]": params.priceId,
            "line_items[0][quantity]": "1",
            payment_method_collection: "always",
            billing_address_collection: "required",
            "automatic_tax[enabled]": "true",
            "tax_id_collection[enabled]": "true",
            client_reference_id: params.workspaceId,
            "metadata[workspaceId]": params.workspaceId,
            "metadata[plan]": params.plan,
            "metadata[checkoutKey]": params.checkoutKey,
            "subscription_data[trial_period_days]": "14",
            "subscription_data[trial_settings][end_behavior][missing_payment_method]": "cancel",
            "subscription_data[metadata][workspaceId]": params.workspaceId,
            "subscription_data[metadata][plan]": params.plan,
            "subscription_data[metadata][checkoutKey]": params.checkoutKey,
            success_url: `${origin}/panel/admin/system?billing=trial-started`,
            cancel_url: `${origin}/panel/admin/system?billing=checkout-cancelled`
        });
        const result = await this.request<{
            id: string;
            url: string | null;
            expires_at: number;
        }>("/checkout/sessions", { method: "POST", body, idempotencyKey: params.checkoutKey });
        if (!result.url) throw new Error("Stripe no devolvió el enlace seguro de pago.");
        return {
            id: result.id,
            url: result.url,
            expiresAt: new Date(result.expires_at * 1000)
        };
    }

    static async getSubscription(id: string): Promise<StripeSubscriptionSnapshot> {
        return this.request<StripeSubscriptionSnapshot>(`/subscriptions/${encodeURIComponent(id)}`);
    }

    static async createPortalSession(customerId: string): Promise<string> {
        const configuration = process.env.STRIPE_PORTAL_CONFIGURATION_ID?.trim();
        if (!configuration) throw new Error("Falta configurar STRIPE_PORTAL_CONFIGURATION_ID.");
        const origin = new URL(appConfig.appUrl).origin;
        const body = new URLSearchParams({
            customer: customerId,
            configuration,
            return_url: `${origin}/panel/admin/system`
        });
        const result = await this.request<{ url: string }>("/billing_portal/sessions", {
            method: "POST", body
        });
        return result.url;
    }

    static verifyWebhookSignature(rawBody: string, signature: string | undefined): boolean {
        const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
        if (!secret || !signature) return false;
        const parts = signature.split(",").map((item) => item.split("=", 2));
        const timestamp = parts.find(([key]) => key === "t")?.[1];
        const signatures = parts.filter(([key]) => key === "v1").map(([, value]) => value);
        if (!timestamp || signatures.length === 0) return false;
        const signedAt = Number(timestamp);
        if (!Number.isInteger(signedAt) || Math.abs(Date.now() / 1000 - signedAt) > 300) return false;
        const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest();
        return signatures.some((candidate) => {
            if (!/^[a-f0-9]{64}$/i.test(candidate)) return false;
            const provided = Buffer.from(candidate, "hex");
            return provided.length === expected.length && timingSafeEqual(expected, provided);
        });
    }

    private static async request<T>(
        path: string,
        options: { method?: "GET" | "POST"; body?: URLSearchParams; idempotencyKey?: string } = {}
    ): Promise<T> {
        const secret = process.env.STRIPE_SECRET_KEY?.trim();
        if (!secret) throw new Error("Stripe Billing no está configurado.");
        const response = await fetch(`${STRIPE_API}${path}`, {
            method: options.method || "GET",
            headers: {
                Authorization: `Bearer ${secret}`,
                ...(options.body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
                ...(options.idempotencyKey ? { "Idempotency-Key": options.idempotencyKey } : {})
            },
            ...(options.body ? { body: options.body } : {}),
            signal: AbortSignal.timeout(15_000)
        });
        const data = await response.json().catch(() => null) as
            | (T & { error?: { message?: string } })
            | null;
        if (!response.ok || !data) {
            throw new StripeApiError(data?.error?.message || "Stripe no pudo completar la operación.", response.status);
        }
        return data;
    }
}
