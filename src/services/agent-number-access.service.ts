import { Prisma, UserRole } from "@prisma/client";
import { prisma } from "../config/prisma";

export function numberAccessWhere(allowedNumberIds: readonly string[]): Prisma.ConversationWhereInput {
    return allowedNumberIds.length > 0
        ? { whatsappNumberId: { in: [...allowedNumberIds] } }
        : {};
}

export async function agentNumberWhere(
    workspaceId: string,
    userId: string
): Promise<Prisma.ConversationWhereInput> {
    const agent = await prisma.user.findFirst({
        where: { id: userId, workspaceId, role: UserRole.AGENT, isActive: true },
        select: { allowedNumberIds: true }
    });
    if (!agent) throw new Error("Agente no encontrado o inactivo.");
    return numberAccessWhere(agent.allowedNumberIds);
}

export async function assignedAgentConversationWhere(
    workspaceId: string,
    userId: string
): Promise<Prisma.ConversationWhereInput> {
    return {
        assignedUserId: userId,
        ...(await agentNumberWhere(workspaceId, userId))
    };
}
