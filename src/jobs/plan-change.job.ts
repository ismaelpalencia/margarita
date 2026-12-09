import { LogLevel, LogModule, PlanSubscriptionStatus, ProductPlan } from "@prisma/client";

import { prisma } from "../config/prisma";
import { logger } from "../config/logger";
import { planEntitlements } from "../services/plan-catalog";
import { LogService } from "../services/log.service";

/**
 * Aplica bajas pagadas al inicio del nuevo periodo. Al repetirse el job, el
 * filtro pendingPlanEffectiveAt hace que las actualizaciones sean idempotentes.
 */
export async function applyDuePlanChanges(now = new Date()): Promise<number> {
    const due = await prisma.workspaceSubscription.findMany({
        where: {
            pendingPlan: { not: null },
            pendingPlanEffectiveAt: { lte: now }
        },
        select: { workspaceId: true, pendingPlan: true, pendingPlanEffectiveAt: true }
    });

    let applied = 0;
    for (const item of due) {
        if (!item.pendingPlan || !item.pendingPlanEffectiveAt) continue;
        const plan = item.pendingPlan as ProductPlan;
        const result = await prisma.workspaceSubscription.updateMany({
            where: {
                workspaceId: item.workspaceId,
                pendingPlan: plan,
                pendingPlanEffectiveAt: item.pendingPlanEffectiveAt
            },
            data: {
                plan,
                status: PlanSubscriptionStatus.ACTIVE,
                pendingPlan: null,
                pendingPlanEffectiveAt: null,
                ...planEntitlements(plan)
            }
        });
        applied += result.count;
        if (result.count) {
            await LogService.create({
                workspaceId: item.workspaceId,
                level: LogLevel.INFO,
                module: LogModule.SYSTEM,
                action: "SUBSCRIPTION_PLAN_CHANGE_APPLIED",
                message: `Se aplicó el plan ${plan} programado.`,
                payload: { plan, effectiveAt: item.pendingPlanEffectiveAt.toISOString() }
            }).catch(() => undefined);
        }
    }
    return applied;
}

export function startPlanChangeJob(): void {
    const run = () => {
        void applyDuePlanChanges()
            .then((count) => {
                if (count > 0) logger.info({ count }, "Cambios de plan programados aplicados");
            })
            .catch((error) => logger.error({ error }, "Falló la aplicación de cambios de plan programados"));
    };
    run();
    const timer = setInterval(run, 60_000);
    timer.unref?.();
    logger.info("Planificador de cambios de plan iniciado");
}
