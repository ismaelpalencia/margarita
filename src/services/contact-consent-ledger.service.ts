import { prisma } from "../config/prisma";

/** Conserva únicamente la huella ciega y la evidencia de consentimiento, nunca el teléfono ni el perfil. */
export class ContactConsentLedgerService {
    static async preserve(params: {
        workspaceId: string;
        phoneHash: string;
        optInAt: Date | null;
        optInSource: string | null;
        optOutAt: Date | null;
        optOutSource: string | null;
    }): Promise<void> {
        if (!params.optInAt && !params.optOutAt) return;

        await prisma.contactConsentLedger.upsert({
            where: {
                workspaceId_phoneHash: {
                    workspaceId: params.workspaceId,
                    phoneHash: params.phoneHash
                }
            },
            create: params,
            update: {
                optInAt: params.optInAt,
                optInSource: params.optInSource,
                optOutAt: params.optOutAt,
                optOutSource: params.optOutSource
            }
        });
    }
}
