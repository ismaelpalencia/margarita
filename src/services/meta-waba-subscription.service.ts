import axios from "axios";

import { appConfig } from "../config/app.config";
import { prisma } from "../config/prisma";
import { decryptSecret } from "../utils/crypto";
import { describeMetaError } from "../utils/meta-error";

type MetaSubscribedApp = {
    id?: string;
    name?: string;
    whatsapp_business_api_data?: { id?: string; name?: string };
};

function appId(app: MetaSubscribedApp): string | undefined {
    return app.whatsapp_business_api_data?.id || app.id;
}

function safeApps(data: unknown): MetaSubscribedApp[] {
    if (!Array.isArray(data)) return [];
    return data.filter((item): item is MetaSubscribedApp => Boolean(item) && typeof item === "object" && !Array.isArray(item));
}

export class MetaWabaSubscriptionService {
    private static async account(workspaceId: string, whatsappAccountId: string) {
        const account = await prisma.whatsAppAccount.findFirst({
            where: { id: whatsappAccountId, workspaceId, isActive: true },
            select: { id: true, displayName: true, businessAccountId: true, apiVersion: true, accessToken: true }
        });
        if (!account) throw new Error("La WABA activa no pertenece al negocio solicitado.");
        return account;
    }

    static async list(workspaceId: string, whatsappAccountId: string) {
        const account = await this.account(workspaceId, whatsappAccountId);
        const response = await axios.get(
            `${appConfig.graphBaseUrl}/${account.apiVersion}/${encodeURIComponent(account.businessAccountId)}/subscribed_apps`,
            { headers: { Authorization: `Bearer ${decryptSecret(account.accessToken)}` }, timeout: 15000 }
        );
        const apps = safeApps((response.data as { data?: unknown })?.data);
        return {
            accountId: account.id,
            displayName: account.displayName,
            businessAccountId: account.businessAccountId,
            expectedAppId: appConfig.metaAppId || null,
            apps: apps.map((app) => ({ id: appId(app) || null, name: app.whatsapp_business_api_data?.name || app.name || null })),
            subscribed: Boolean(appConfig.metaAppId && apps.some((app) => appId(app) === appConfig.metaAppId))
        };
    }

    static async reconcile(workspaceId: string, whatsappAccountId: string) {
        if (!appConfig.metaAppId) throw new Error("Configura META_APP_ID en la plataforma para confirmar qué aplicación central recibe los webhooks.");
        const account = await this.account(workspaceId, whatsappAccountId);
        const token = decryptSecret(account.accessToken);
        const base = `${appConfig.graphBaseUrl}/${account.apiVersion}/${encodeURIComponent(account.businessAccountId)}/subscribed_apps`;
        try {
            const subscribed = await axios.post<{ success?: boolean | string }>(base, undefined, {
                headers: { Authorization: `Bearer ${token}` }, timeout: 15000
            });
            if (subscribed.data?.success !== true && subscribed.data?.success !== "true") {
                throw new Error("Meta no confirmó la suscripción de la aplicación a esta WABA.");
            }
            const verified = await this.list(workspaceId, whatsappAccountId);
            if (!verified.subscribed) throw new Error("Meta aceptó la solicitud, pero la consulta no encuentra la aplicación central suscrita a esta WABA.");
            return { ...verified, checkedAt: new Date().toISOString() };
        } catch (error) {
            if (error instanceof Error && !axios.isAxiosError(error)) throw error;
            const message = axios.isAxiosError(error) ? describeMetaError(error.response?.data) : null;
            throw new Error(message || "No se pudo verificar la suscripción de la WABA con Meta.");
        }
    }
}
