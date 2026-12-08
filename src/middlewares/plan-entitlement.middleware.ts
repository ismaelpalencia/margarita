import { Request, Response, NextFunction } from "express";
import { prisma } from "../config/prisma";
import { hasUsableSubscription } from "../utils/plan-entitlement";

export function requirePlanFeature(feature: "campaignsEnabled" | "callsEnabled") {
    return async (req: Request, res: Response, next: NextFunction) => {
        const subscription = await prisma.workspaceSubscription.findUnique({
            where: { workspaceId: req.user!.workspaceId },
            select: { status: true, periodEndsAt: true, graceEndsAt: true, campaignsEnabled: true, callsEnabled: true }
        });
        if (!hasUsableSubscription(subscription)) {
            return res.status(403).json({ error: "El plan de esta instalación no está vigente. Contacta al proveedor." });
        }
        const featureEnabled = feature === "campaignsEnabled" ? subscription?.campaignsEnabled : subscription?.callsEnabled;
        if (!featureEnabled) {
            return res.status(403).json({ error: "Esta función no está incluida en el plan de esta instalación." });
        }
        return next();
    };
}
