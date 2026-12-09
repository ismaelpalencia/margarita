import { Request, Response } from "express";
import { ConversationStatus } from "@prisma/client";

import { prisma } from "../config/prisma";
import { DashboardService } from "../services/dashboard.service";
import { ConversationService } from "../services/conversation.service";
import { AiUsageService } from "../services/aiUsage.service";
import { PlanUsageService } from "../services/plan-usage.service";
import { SendPolicyService } from "../services/send-policy.service";
import { CallQuotaService } from "../services/call-quota.service";

async function getDashboardData(req: Request) {
    const workspaceId = req.user!.workspaceId;
    const dashboard = await DashboardService.getAdminDashboard(
        workspaceId,
        req.activeNumber?.id ?? null
    );

    /** El dashboard de handoffs respeta el número activo, igual que el EJS. */
    const numberFilter = req.activeNumber
        ? { whatsappNumberId: req.activeNumber.id }
        : { whatsappNumberId: { in: [] } };

    const [unassignedCount, handoffs, handoffCount] = await Promise.all([
        ConversationService.countUnassigned(workspaceId, req.activeNumber?.id ?? null),
        prisma.conversation.findMany({
            where: {
                workspaceId,
                status: ConversationStatus.OPEN,
                aiHandoffAt: { not: null },
                ...numberFilter
            },
            orderBy: { aiHandoffAt: "desc" },
            take: 10,
            select: {
                id: true,
                aiHandoffAt: true,
                aiHandoffReason: true,
                assignedUserId: true,
                contact: {
                    select: {
                        customName: true,
                        profileName: true,
                        phone: true
                    }
                },
                assignedUser: { select: { name: true } }
            }
        }),
        prisma.conversation.count({
            where: {
                workspaceId,
                status: ConversationStatus.OPEN,
                aiHandoffAt: { not: null },
                ...numberFilter
            }
        })
    ]);

    const [subscription, activeUsers, activeNumbers, aiUsage, planUsage] = await Promise.all([
        prisma.workspaceSubscription.findUnique({
            where: { workspaceId },
            select: {
                plan: true, status: true, periodEndsAt: true, trialStartedAt: true, trialEndsAt: true, graceEndsAt: true,
                maxUsers: true, maxNumbers: true, aiRepliesLimit: true, aiBudgetLimitMxnCents: true,
                templateMessagesLimit: true, campaignRecipientsLimit: true, callMinutesLimit: true,
                callsEnabled: true, campaignsEnabled: true, advancedReportsEnabled: true, ragEnabled: true,
                pendingPlan: true, pendingPlanEffectiveAt: true, cancelAtPeriodEnd: true, billingProvider: true
            }
        }),
        prisma.user.count({ where: { workspaceId, isActive: true } }),
        prisma.whatsAppNumber.count({ where: { whatsappAccount: { workspaceId }, isActive: true } }),
        (async () => {
            const timezone = await SendPolicyService.timezoneFor(workspaceId);
            const usage = await AiUsageService.getCurrentMonthUsage(workspaceId, timezone);
            return { replyCount: usage.replyCount, limit: usage.limit };
        })(),
        PlanUsageService.currentMonthlyUsage(workspaceId)
    ]);

    const callMinutesRemainingSeconds = subscription?.callsEnabled
        ? await CallQuotaService.remainingSeconds(workspaceId, subscription.callMinutesLimit)
        : null;
    const callUsage = subscription?.callsEnabled
        ? { limitMinutes: subscription.callMinutesLimit, remainingSeconds: callMinutesRemainingSeconds }
        : null;

    return { dashboard, unassignedCount, handoffs, handoffCount, subscription, activeUsers, activeNumbers, aiUsage, planUsage, callUsage };
}

export class AdminDashboardController {
    static async index(req: Request, res: Response) {
        const data = await getDashboardData(req);

        return res.render("pages/admin/dashboard", {
            user: req.user,
            ...data,
            activeNumber: req.activeNumber || null,
            error: req.query.error || null
        });
    }

    static async data(req: Request, res: Response) {
        const data = await getDashboardData(req);

        return res.json({
            user: { name: req.user!.name, role: req.user!.role },
            activeNumber: req.activeNumber
                ? {
                      displayName: req.activeNumber.displayName,
                      phoneNumber: req.activeNumber.phoneNumber
                  }
                : null,
            ...data
        });
    }
}
