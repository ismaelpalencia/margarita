import { prisma } from "../config/prisma";
import { startOfMonthIn } from "../utils/date";
import { SendPolicyService } from "./send-policy.service";

/** Bolsa mensual opcional de llamadas. Un límite 0 significa que no se configuró bolsa. */
export class CallQuotaService {
    static async remainingSeconds(workspaceId: string, limitMinutes: number): Promise<number | null> {
        if (limitMinutes <= 0) return null;
        const timezone = await SendPolicyService.timezoneFor(workspaceId);
        const monthStart = startOfMonthIn(timezone);
        const [finishedUsage, activeCalls] = await Promise.all([
            prisma.call.aggregate({
                where: { workspaceId, startedAt: { gte: monthStart }, status: { not: "ACTIVE" } },
                _sum: { durationSeconds: true }
            }),
            prisma.call.findMany({
                where: { workspaceId, status: "ACTIVE" },
                select: { durationSeconds: true, acceptedAt: true }
            })
        ]);
        const usedSeconds = activeCalls.reduce((sum, call) => {
            if (!call.acceptedAt) return sum + (call.durationSeconds || 0);
            return sum + Math.max(call.durationSeconds || 0, Math.ceil((Date.now() - call.acceptedAt.getTime()) / 1000));
        }, finishedUsage._sum.durationSeconds || 0);
        return Math.max(0, limitMinutes * 60 - usedSeconds);
    }
}
