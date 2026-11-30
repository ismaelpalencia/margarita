import { ConversationStatus, UserRole } from "@prisma/client";

import { prisma } from "../config/prisma";
import { emitToUsers, emitToWorkspace } from "../sockets";

export type BadgePayload = {
    dashboardUnread: number;
    myUnread: number;
    unassigned: number;
    unreadByNumber: Record<string, number>;
    unassignedByNumber: Record<string, number>;
};

/**
 * Contadores de badges calculados en el servidor y enviados por socket.
 * Así dos pestañas y varios usuarios no se desincronizan sumando o restando
 * en el navegador.
 */
export class BadgeService {
    static async broadcast(workspaceId: string) {
        const [totalUnread, unassigned, unassignedPerNumber, perAgentNumber, adminUnreadByNumber] = await Promise.all([
            prisma.conversation.aggregate({
                where: { workspaceId, unreadCount: { gt: 0 } },
                _sum: { unreadCount: true }
            }),
            prisma.conversation.count({
                where: {
                    workspaceId,
                    assignedUserId: null,
                    status: ConversationStatus.OPEN
                }
            }),
            prisma.conversation.groupBy({
                by: ["whatsappNumberId"],
                where: {
                    workspaceId,
                    assignedUserId: null,
                    status: ConversationStatus.OPEN
                },
                _count: { _all: true }
            }),
            prisma.conversation.groupBy({
                by: ["assignedUserId", "whatsappNumberId"],
                where: { workspaceId, unreadCount: { gt: 0 }, assignedUserId: { not: null } },
                _sum: { unreadCount: true }
            }),
            prisma.conversation.groupBy({
                by: ["whatsappNumberId"],
                where: { workspaceId, unreadCount: { gt: 0 } },
                _sum: { unreadCount: true }
            })
        ]);

        const total = totalUnread._sum.unreadCount ?? 0;
        const unassignedByNumber = Object.fromEntries(
            unassignedPerNumber.map((row) => [row.whatsappNumberId, row._count._all])
        );
        /** Administradores: ven todo el workspace. */
        emitToWorkspace(workspaceId, "badges:update", {
            dashboardUnread: total,
            myUnread: total,
            unassigned,
            unreadByNumber: Object.fromEntries(adminUnreadByNumber.map((row) => [row.whatsappNumberId, row._sum.unreadCount ?? 0])),
            unassignedByNumber
        } satisfies BadgePayload);

        /** Agentes: el suyo es solo lo que tienen asignado. */
        const agents = await prisma.user.findMany({
            where: { workspaceId, role: UserRole.AGENT, isActive: true },
            select: { id: true, allowedNumberIds: true }
        });

        for (const agent of agents) {
            const numberCounts = perAgentNumber
                .filter((row) => row.assignedUserId === agent.id)
                .filter((row) => !agent.allowedNumberIds.length || agent.allowedNumberIds.includes(row.whatsappNumberId));
            const visibleUnread = numberCounts.reduce((sum, row) => sum + (row._sum.unreadCount ?? 0), 0);
            const visibleUnassigned = unassignedPerNumber
                .filter((row) => !agent.allowedNumberIds.length || agent.allowedNumberIds.includes(row.whatsappNumberId))
                .reduce((sum, row) => sum + row._count._all, 0);

            emitToUsers([agent.id], "badges:update", {
                dashboardUnread: visibleUnread,
                myUnread: visibleUnread,
                unassigned: visibleUnassigned,
                unreadByNumber: Object.fromEntries(numberCounts
                    .map((row) => [row.whatsappNumberId, row._sum.unreadCount ?? 0])),
                unassignedByNumber: Object.fromEntries(unassignedPerNumber
                    .filter((row) => !agent.allowedNumberIds.length || agent.allowedNumberIds.includes(row.whatsappNumberId))
                    .map((row) => [row.whatsappNumberId, row._count._all]))
            } satisfies BadgePayload);
        }
    }
}
