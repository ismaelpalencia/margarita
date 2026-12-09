import { ProductPlan } from "@prisma/client";

/**
 * Límites compartidos por todo el workspace, incluidos sus administradores.
 * Los cargos por mensajes de Meta y por tráfico TURN se facturan fuera de
 * Margarita y no se descuentan de estas cuotas. El presupuesto de IA equivale
 * inicialmente al 10 % del precio mensual antes de IVA; el costo de tokens se
 * mide por workspace y puede detener respuestas automáticas antes del límite
 * de conteo.
 */
export type PlanEntitlements = {
    maxUsers: number;
    maxNumbers: number;
    aiRepliesLimit: number;
    aiBudgetLimitMxnCents: number;
    templateMessagesLimit: number;
    campaignRecipientsLimit: number;
    callMinutesLimit: number;
    campaignsEnabled: boolean;
    callsEnabled: boolean;
    advancedReportsEnabled: boolean;
    ragEnabled: boolean;
};

export const PLAN_ENTITLEMENTS: Record<ProductPlan, PlanEntitlements> = {
    [ProductPlan.AUTOSERVICIO]: {
        maxUsers: 2,
        maxNumbers: 1,
        aiRepliesLimit: 300,
        aiBudgetLimitMxnCents: 4_990,
        templateMessagesLimit: 200,
        campaignRecipientsLimit: 0,
        callMinutesLimit: 0,
        campaignsEnabled: false,
        callsEnabled: false,
        advancedReportsEnabled: false,
        ragEnabled: false
    },
    [ProductPlan.NEGOCIO]: {
        maxUsers: 6,
        maxNumbers: 1,
        aiRepliesLimit: 2_000,
        aiBudgetLimitMxnCents: 19_900,
        templateMessagesLimit: 1_000,
        campaignRecipientsLimit: 1_000,
        callMinutesLimit: 100,
        campaignsEnabled: true,
        callsEnabled: true,
        advancedReportsEnabled: false,
        ragEnabled: false
    },
    [ProductPlan.PRO]: {
        maxUsers: 16,
        maxNumbers: 5,
        aiRepliesLimit: 8_000,
        aiBudgetLimitMxnCents: 49_000,
        templateMessagesLimit: 5_000,
        campaignRecipientsLimit: 5_000,
        callMinutesLimit: 500,
        campaignsEnabled: true,
        callsEnabled: true,
        advancedReportsEnabled: true,
        // No se ofrece hasta que RAG esté terminado y comercialmente validado.
        ragEnabled: false
    }
};

export function planEntitlements(plan: ProductPlan): PlanEntitlements {
    return PLAN_ENTITLEMENTS[plan];
}

const PLAN_RANK: Record<ProductPlan, number> = {
    [ProductPlan.AUTOSERVICIO]: 1,
    [ProductPlan.NEGOCIO]: 2,
    [ProductPlan.PRO]: 3
};

export function isPlanDowngrade(current: ProductPlan, next: ProductPlan): boolean {
    return PLAN_RANK[next] < PLAN_RANK[current];
}

export function isOverPlanCapacity(input: {
    activeUsers: number;
    activeNumbers: number;
    entitlements: PlanEntitlements;
}): boolean {
    return input.activeUsers > input.entitlements.maxUsers ||
        input.activeNumbers > input.entitlements.maxNumbers;
}

export function effectiveLimit(
    currentLimit: number,
    pendingPlan: ProductPlan | null | undefined,
    key: "maxUsers" | "maxNumbers"
): number {
    if (!pendingPlan) return currentLimit;
    return Math.min(currentLimit, PLAN_ENTITLEMENTS[pendingPlan][key]);
}
