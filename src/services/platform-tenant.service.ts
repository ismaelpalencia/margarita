import bcrypt from "bcrypt";
import { LogLevel, LogModule, UserRole, UserStatus, WorkspaceProfile, WorkspaceStatus } from "@prisma/client";

import { prisma } from "../config/prisma";
import { emailIndex } from "../utils/email";

export type ProvisionTenantInput = {
    name: string;
    slug: string;
    profile: WorkspaceProfile;
    adminName: string;
    adminEmail: string;
    adminPassword: string;
    operator: string;
};

export class PlatformTenantService {
    static async list(limit: number, cursor?: string) {
        const rows = await prisma.workspace.findMany({
            ...(cursor ? { where: { slug: { gt: cursor } } } : {}),
            orderBy: { slug: "asc" },
            take: limit + 1,
            select: {
                id: true,
                name: true,
                slug: true,
                status: true,
                profile: true,
                createdAt: true,
                subscription: {
                    select: {
                        plan: true,
                        status: true,
                        periodEndsAt: true,
                        maxUsers: true,
                        maxNumbers: true
                    }
                },
                _count: { select: { users: true, whatsappAccounts: true } }
            }
        });
        const hasMore = rows.length > limit;
        const tenants = hasMore ? rows.slice(0, limit) : rows;
        return { tenants, nextCursor: hasMore ? tenants.at(-1)?.slug ?? null : null };
    }

    static async provision(input: ProvisionTenantInput) {
        const emailHash = emailIndex(input.adminEmail);
        if (await prisma.user.findUnique({ where: { emailHash }, select: { id: true } })) {
            throw new Error("El correo administrador ya pertenece a una cuenta de Margarita.");
        }

        const password = await bcrypt.hash(input.adminPassword, 12);
        return prisma.$transaction(async (tx) => {
            const workspace = await tx.workspace.create({
                data: {
                    name: input.name,
                    slug: input.slug,
                    profile: input.profile,
                    status: WorkspaceStatus.ACTIVE,
                    settings: { create: {} },
                    subscription: { create: {} },
                    users: {
                        create: {
                            name: input.adminName,
                            email: input.adminEmail,
                            emailHash,
                            password,
                            role: UserRole.ADMIN,
                            status: UserStatus.OFFLINE,
                            isActive: true,
                            canSendManualMessages: true,
                            mustChangePassword: true
                        }
                    }
                },
                include: { users: { select: { id: true }, take: 1 } }
            });
            const adminId = workspace.users[0]?.id;
            await tx.log.create({
                data: {
                    workspaceId: workspace.id,
                    level: LogLevel.INFO,
                    module: LogModule.SYSTEM,
                    action: "TENANT_PROVISIONED_BY_PLATFORM_OPERATOR",
                    message: "Se creó un negocio en la plataforma compartida.",
                    payload: {
                        operator: input.operator,
                        workspaceId: workspace.id,
                        slug: workspace.slug,
                        adminId
                    }
                }
            });
            return { id: workspace.id, name: workspace.name, slug: workspace.slug, adminId };
        });
    }
}
