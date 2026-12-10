import axios from "axios";
import { appConfig } from "../config/app.config";
import { prisma } from "../config/prisma";
import { decryptSecret } from "../utils/crypto";
import { WhatsAppAccountContextService } from "./whatsapp-account-context.service";
import { WhatsAppNumberService } from "./whatsapp-number.service";
import type { MetaPhoneNumberSnapshot } from "./whatsapp-number-sync.service";

const PROFILE_FIELDS = ["about", "address", "description", "email", "profile_picture_url", "websites", "vertical"] as const;
export type WhatsAppProfile = Partial<Record<(typeof PROFILE_FIELDS)[number], string | string[]>>;
export type PublishedWhatsAppFlow = { id: string; name: string };

async function accountFor(workspaceId: string, whatsappAccountId?: string) {
    if (!whatsappAccountId) {
        return WhatsAppAccountContextService.requireSingleActiveAccount(workspaceId);
    }
    const account = await prisma.whatsAppAccount.findFirst({
        where: { id: whatsappAccountId, workspaceId, isActive: true }
    });
    if (!account) throw new Error("La cuenta de WhatsApp seleccionada no está disponible.");
    return account;
}

function numberValue(value: unknown): number {
    const parsed = typeof value === "number" ? value : Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
}

function analyticsPoints(response: unknown): Array<Record<string, unknown>> {
    if (!response || typeof response !== "object") return [];
    const root = response as Record<string, unknown>;
    const data = Array.isArray(root.data) ? root.data : [];
    return data.flatMap((item) => item && typeof item === "object" && Array.isArray((item as Record<string, unknown>).data_points)
        ? (item as { data_points: Array<Record<string, unknown>> }).data_points
        : []);
}

function summarizeAnalytics(response: unknown, kind: "pricing" | "calls") {
    const points = analyticsPoints(response);
    const volume = points.reduce((sum, point) => sum + numberValue(point.volume), 0);
    const count = points.reduce((sum, point) => sum + numberValue(point.count), 0);
    const cost = points.reduce((sum, point) => sum + numberValue(point.cost), 0);
    const weightedDuration = points.reduce((sum, point) => sum + numberValue(point.average_duration) * numberValue(point.count), 0);
    return kind === "pricing"
        ? { points: points.length, volume, cost }
        : { points: points.length, count, averageDurationSeconds: count ? Math.round(weightedDuration / count) : 0, cost };
}

function summarizeDelivery(response: unknown) {
    const root = response && typeof response === "object" ? response as Record<string, unknown> : {};
    const analytics = root.analytics && typeof root.analytics === "object" ? root.analytics as Record<string, unknown> : {};
    const points = Array.isArray(analytics.data_points) ? analytics.data_points as Array<Record<string, unknown>> : [];
    const sent = points.reduce((sum, point) => sum + numberValue(point.sent), 0);
    const delivered = points.reduce((sum, point) => sum + numberValue(point.delivered), 0);
    return { sent, delivered, deliveryRate: sent > 0 ? Math.min(100, Math.round((delivered / sent) * 1000) / 10) : null, phoneNumbers: Array.isArray(analytics.phone_numbers) ? analytics.phone_numbers.filter((value): value is string => typeof value === "string") : [], points: points.map((point) => ({ start: numberValue(point.start), end: numberValue(point.end), sent: numberValue(point.sent), delivered: numberValue(point.delivered) })) };
}

export function buildBlockUsersPayload(users: string[]) {
    return {
        messaging_product: "whatsapp",
        block_users: users.map((user) => ({ user }))
    };
}

async function graph<T>(numberId: string, workspaceId: string, method: "GET" | "POST" | "DELETE", path: string, data?: unknown): Promise<T> {
    const number = await WhatsAppNumberService.getById(workspaceId, numberId);
    if (!number) throw new Error("Número de WhatsApp no encontrado.");
    const credentials = WhatsAppNumberService.credentialsFor(number);
    const response = await axios.request<T>({
        method,
        url: `${appConfig.graphBaseUrl}/${credentials.apiVersion}/${path}`,
        headers: { Authorization: `Bearer ${credentials.accessToken}` },
        ...(method === "GET" ? { params: { fields: "id,display_phone_number,verified_name,quality_rating,status,name_status,platform_type,is_on_biz_app,throughput" } } : { data }),
        timeout: 15000
    });
    return response.data;
}

export class WhatsAppCloudOperationsService {
    static async listWabaPhoneNumbers(workspaceId: string, whatsappAccountId: string): Promise<MetaPhoneNumberSnapshot[]> {
        const account = await accountFor(workspaceId, whatsappAccountId);
        const accessToken = decryptSecret(account.accessToken);
        const records: MetaPhoneNumberSnapshot[] = [];
        const seenCursors = new Set<string>();
        let after: string | undefined;

        for (let page = 0; page < 100; page++) {
            const response = await axios.get(`${appConfig.graphBaseUrl}/${account.apiVersion}/${account.businessAccountId}/phone_numbers`, {
                params: {
                    fields: "id,display_phone_number,verified_name,quality_rating,status,platform_type,is_on_biz_app",
                    limit: 100,
                    ...(after ? { after } : {})
                },
                headers: { Authorization: `Bearer ${accessToken}` },
                timeout: 15000
            });
            const data = response.data as { data?: unknown; paging?: { next?: unknown; cursors?: { after?: unknown } } };
            if (!Array.isArray(data?.data)) throw new Error("Meta no devolvió una lista completa de números.");
            records.push(...data.data as MetaPhoneNumberSnapshot[]);

            if (!data.paging?.next) return records;
            const cursor = typeof data.paging.cursors?.after === "string" ? data.paging.cursors.after : "";
            if (!cursor || seenCursors.has(cursor)) throw new Error("Meta devolvió una paginación incompleta. No se modificaron los números locales.");
            seenCursors.add(cursor);
            after = cursor;
        }

        throw new Error("La lista de Meta excedió el límite de páginas permitido. No se modificaron los números locales.");
    }

    private static async accountGraphRequest<T>(workspaceId: string, method: "GET" | "POST" | "DELETE", path: string, data?: unknown, params?: Record<string, string>, whatsappAccountId?: string) {
        const account = await accountFor(workspaceId, whatsappAccountId);
        const response = await axios.request<T>({ method, url: `${appConfig.graphBaseUrl}/${account.apiVersion}/${path}`, headers: { Authorization: `Bearer ${decryptSecret(account.accessToken)}` }, ...(data ? { data } : {}), ...(params ? { params } : {}), timeout: 20000, maxBodyLength: 1_500_000 });
        return response.data;
    }

    static async listFlows(workspaceId: string, whatsappAccountId?: string) {
        return this.accountGraphRequest<{ data?: unknown[] }>(workspaceId, "GET", `${await this.requireAccountId(workspaceId, whatsappAccountId)}/flows`, undefined, { fields: "id,name,categories,status,health_status,validation_errors,endpoint_uri" }, whatsappAccountId);
    }

    private static async getFlowMeta(workspaceId: string, flowId: string, whatsappAccountId?: string) {
        return this.accountGraphRequest<{ id: string; name?: string; categories?: string[]; status: string; validation_errors?: unknown[] }>(
            workspaceId, "GET", encodeURIComponent(flowId), undefined, { fields: "id,name,categories,status,validation_errors" }, whatsappAccountId
        );
    }

    static async getEditableFlow(workspaceId: string, flowId: string, whatsappAccountId?: string) {
        const flow = await this.getFlowMeta(workspaceId, flowId, whatsappAccountId);
        if (flow.status !== "DRAFT") throw new Error("Solo se pueden editar borradores desde este panel.");
        const assets = await this.accountGraphRequest<{ data?: Array<{ asset_type?: string; download_url?: string }> }>(
            workspaceId, "GET", `${encodeURIComponent(flowId)}/assets`, undefined, undefined, whatsappAccountId
        );
        const asset = assets.data?.find((candidate) => candidate.asset_type === "FLOW_JSON" && candidate.download_url);
        if (!asset?.download_url) throw new Error("Meta no devolvió el diseño de este borrador.");
        const downloadUrl = new URL(asset.download_url);
        const allowedHost = ["fbsbx.com", "fbcdn.net", "facebook.com"].some((domain) => downloadUrl.hostname === domain || downloadUrl.hostname.endsWith(`.${domain}`)) || downloadUrl.hostname === "mmg.whatsapp.net";
        if (downloadUrl.protocol !== "https:" || !allowedHost) throw new Error("La dirección del archivo del Flow no es válida.");
        const response = await axios.get<Record<string, unknown>>(downloadUrl.toString(), { timeout: 15000, maxRedirects: 0 });
        return { id: flow.id, name: flow.name || "Flow sin nombre", categories: flow.categories || [], flowJson: response.data };
    }

    static async updateDraftFlow(workspaceId: string, flowId: string, input: { name: string; categories: string[]; flowJson: Record<string, unknown> }, whatsappAccountId?: string) {
        const flow = await this.getFlowMeta(workspaceId, flowId, whatsappAccountId);
        if (flow.status !== "DRAFT") throw new Error("Meta solo permite editar un borrador.");
        const serialized = JSON.stringify(input.flowJson);
        if (Buffer.byteLength(serialized, "utf8") > 1_000_000) throw new Error("El diseño del Flow supera el límite de 1 MB.");
        const account = await accountFor(workspaceId, whatsappAccountId);
        const token = decryptSecret(account.accessToken);
        const form = new FormData();
        form.set("file", new Blob([serialized], { type: "application/json" }), "flow.json");
        form.set("name", "flow.json");
        form.set("asset_type", "FLOW_JSON");
        const uploaded = await axios.post<{ validation_errors?: unknown[]; success?: boolean }>(
            `${appConfig.graphBaseUrl}/${account.apiVersion}/${encodeURIComponent(flowId)}/assets`, form,
            { headers: { Authorization: `Bearer ${token}` }, timeout: 25000, maxBodyLength: 1_500_000 }
        );
        await this.accountGraphRequest(workspaceId, "POST", encodeURIComponent(flowId), { name: input.name, categories: input.categories }, undefined, whatsappAccountId);
        return { ...uploaded.data, flowId };
    }

    static async deleteDraftFlow(workspaceId: string, flowId: string, whatsappAccountId?: string) {
        const flow = await this.getFlowMeta(workspaceId, flowId, whatsappAccountId);
        if (flow.status !== "DRAFT") throw new Error("Meta solo permite eliminar borradores. Para dejar de usar un publicado, retíralo.");
        return this.accountGraphRequest(workspaceId, "DELETE", encodeURIComponent(flowId), undefined, undefined, whatsappAccountId);
    }

    static async clonePublishedFlow(workspaceId: string, flowId: string, whatsappAccountId?: string) {
        const source = await this.getFlowMeta(workspaceId, flowId, whatsappAccountId);
        if (source.status !== "PUBLISHED") throw new Error("Solo puedes duplicar Flows publicados.");
        const name = `Copia de ${source.name || "Flow"}`.slice(0, 60);
        return this.accountGraphRequest(workspaceId, "POST", `${await this.requireAccountId(workspaceId, whatsappAccountId)}/flows`, {
            name, categories: source.categories?.length ? source.categories : ["OTHER"], clone_flow_id: flowId
        }, undefined, whatsappAccountId);
    }

    static async deprecatePublishedFlow(workspaceId: string, flowId: string, whatsappAccountId?: string) {
        const flow = await this.getFlowMeta(workspaceId, flowId, whatsappAccountId);
        if (flow.status !== "PUBLISHED") throw new Error("Solo puedes retirar un Flow publicado.");
        return this.accountGraphRequest(workspaceId, "DELETE", `${encodeURIComponent(flowId)}/deprecate`, undefined, undefined, whatsappAccountId);
    }

    static async listPublishedFlows(workspaceId: string, whatsappAccountId?: string): Promise<PublishedWhatsAppFlow[]> {
        const result = await this.listFlows(workspaceId, whatsappAccountId);
        return (result.data ?? []).flatMap((value) => {
            if (!value || typeof value !== "object") return [];
            const flow = value as Record<string, unknown>;
            if (flow.status !== "PUBLISHED" || typeof flow.id !== "string" || typeof flow.name !== "string") return [];
            // Este producto aún no hospeda endpoints de intercambio de datos de Flows.
            if (typeof flow.endpoint_uri === "string" && flow.endpoint_uri.length > 0) return [];
            return [{ id: flow.id, name: flow.name }];
        });
    }

    static async listPublishedFlowsForConversation(workspaceId: string, conversationId: string): Promise<PublishedWhatsAppFlow[]> {
        const conversation = await prisma.conversation.findFirst({
            where: { id: conversationId, workspaceId },
            select: { whatsappNumberId: true }
        });
        if (!conversation) throw new Error("Conversación no encontrada.");
        const number = await WhatsAppNumberService.getById(workspaceId, conversation.whatsappNumberId);
        if (!number) throw new Error("La conversación no tiene un número activo.");
        return this.listPublishedFlows(workspaceId, number.whatsappAccountId);
    }

    private static async requireAccountId(workspaceId: string, whatsappAccountId?: string): Promise<string> {
        const account = await accountFor(workspaceId, whatsappAccountId);
        return account.businessAccountId;
    }

    static async createFlow(workspaceId: string, input: { name: string; categories: string[]; flowJson?: Record<string, unknown>; publish?: boolean }, whatsappAccountId?: string) {
        const body: Record<string, unknown> = { name: input.name, categories: input.categories };
        // Meta's Graph API defines `flow_json` as a string parameter, even
        // when the request itself uses a JSON body.
        if (input.flowJson) body.flow_json = JSON.stringify(input.flowJson);
        if (input.publish) body.publish = true;
        return this.accountGraphRequest(workspaceId, "POST", `${await this.requireAccountId(workspaceId, whatsappAccountId)}/flows`, body, undefined, whatsappAccountId);
    }

    static publishFlow(workspaceId: string, flowId: string, whatsappAccountId?: string) {
        return this.accountGraphRequest(workspaceId, "POST", `${encodeURIComponent(flowId)}/publish`, {}, undefined, whatsappAccountId);
    }

    static async listCatalogs(workspaceId: string, whatsappAccountId?: string) {
        return this.accountGraphRequest<{ data?: unknown[] }>(workspaceId, "GET", `${await this.requireAccountId(workspaceId, whatsappAccountId)}/product_catalogs`, undefined, { fields: "id,name,vertical" }, whatsappAccountId);
    }

    static listCatalogProducts(workspaceId: string, catalogId: string, whatsappAccountId?: string) {
        return this.accountGraphRequest<{ data?: unknown[]; paging?: unknown }>(workspaceId, "GET", `${encodeURIComponent(catalogId)}/products`, undefined, { fields: "id,retailer_id,name,description,availability,price,currency,image_url,url" }, whatsappAccountId);
    }

    static async accountHealth(workspaceId: string, whatsappAccountId?: string) {
        const account = await accountFor(workspaceId, whatsappAccountId);
        const accessToken = decryptSecret(account.accessToken);
        const base = `${appConfig.graphBaseUrl}/${account.apiVersion}/${account.businessAccountId}`;
        const [accountResult, appsResult] = await Promise.allSettled([
            axios.get(base, { params: { fields: "id,name,status,business_verification_status,health_status,whatsapp_business_manager_messaging_limit,currency" }, headers: { Authorization: `Bearer ${accessToken}` }, timeout: 15000 }),
            axios.get(`${base}/subscribed_apps`, { headers: { Authorization: `Bearer ${accessToken}` }, timeout: 15000 })
        ]);
        return {
            account: accountResult.status === "fulfilled" ? accountResult.value.data : null,
            subscribedApps: appsResult.status === "fulfilled" ? appsResult.value.data?.data || [] : [],
            accountError: accountResult.status === "rejected" ? this.metaError(accountResult.reason) : null,
            subscriptionsError: appsResult.status === "rejected" ? this.metaError(appsResult.reason) : null,
            checkedAt: new Date().toISOString()
        };
    }

    static async accountAnalytics(workspaceId: string, start: number, end: number, whatsappAccountId?: string) {
        const account = await accountFor(workspaceId, whatsappAccountId);
        const accessToken = decryptSecret(account.accessToken);
        const base = `${appConfig.graphBaseUrl}/${account.apiVersion}/${account.businessAccountId}`;
        const params = { start, end, granularity: "DAILY", metric_types: "VOLUME,COST", dimensions: "PHONE,PRICING_CATEGORY" };
        const callParams = { start, end, granularity: "DAILY", metric_types: "COUNT,AVERAGE_DURATION,COST", dimensions: "PHONE,DIRECTION" };
        const [accountResult, pricingResult, callsResult, deliveryResult] = await Promise.allSettled([
            axios.get(base, { params: { fields: "currency" }, headers: { Authorization: `Bearer ${accessToken}` }, timeout: 15000 }),
            axios.get(`${base}/pricing_analytics`, { params, headers: { Authorization: `Bearer ${accessToken}` }, timeout: 20000 }),
            axios.get(`${base}/call_analytics`, { params: callParams, headers: { Authorization: `Bearer ${accessToken}` }, timeout: 20000 }),
            axios.get(base, { params: { fields: `analytics.start(${start}).end(${end}).granularity(DAY)` }, headers: { Authorization: `Bearer ${accessToken}` }, timeout: 20000 })
        ]);
        return {
            currency: accountResult.status === "fulfilled" ? String(accountResult.value.data?.currency || "") : "",
            start,
            end,
            pricing: pricingResult.status === "fulfilled" ? summarizeAnalytics(pricingResult.value.data, "pricing") : null,
            calls: callsResult.status === "fulfilled" ? summarizeAnalytics(callsResult.value.data, "calls") : null,
            delivery: deliveryResult.status === "fulfilled" ? summarizeDelivery(deliveryResult.value.data) : null,
            pricingError: pricingResult.status === "rejected" ? this.metaError(pricingResult.reason) : null,
            callsError: callsResult.status === "rejected" ? this.metaError(callsResult.reason) : null,
            deliveryError: deliveryResult.status === "rejected" ? this.metaError(deliveryResult.reason) : null,
            checkedAt: new Date().toISOString()
        };
    }

    private static metaError(error: unknown): string {
        if (axios.isAxiosError(error)) return error.response?.data?.error?.message || error.message;
        return error instanceof Error ? error.message : "No se pudo consultar Meta.";
    }

    static async blockUsers(workspaceId: string, numberId: string, method: "GET" | "POST" | "DELETE", users: string[] = []) {
        const number = await WhatsAppNumberService.getById(workspaceId, numberId);
        if (!number) throw new Error("Número de WhatsApp no encontrado.");
        const c = WhatsAppNumberService.credentialsFor(number);
        const response = await axios.request({
            method,
            url: `${appConfig.graphBaseUrl}/${c.apiVersion}/${c.phoneNumberId}/block_users`,
            headers: { Authorization: `Bearer ${c.accessToken}` },
            ...(method === "GET" ? {} : { data: buildBlockUsersPayload(users) }),
            timeout: 15000
        });
        return response.data;
    }

    static async readMessage(workspaceId: string, numberId: string, messageId: string) {
        const number = await WhatsAppNumberService.getById(workspaceId, numberId);
        if (!number) throw new Error("Número de WhatsApp no encontrado.");
        const c = WhatsAppNumberService.credentialsFor(number);
        const response = await axios.post(`${appConfig.graphBaseUrl}/${c.apiVersion}/${c.phoneNumberId}/messages`, {
            messaging_product: "whatsapp", status: "read", message_id: messageId
        }, { headers: { Authorization: `Bearer ${c.accessToken}` }, timeout: 10000 });
        return response.data;
    }

    static async sendTyping(workspaceId: string, numberId: string, messageId: string) {
        const number = await WhatsAppNumberService.getById(workspaceId, numberId);
        if (!number) throw new Error("Número de WhatsApp no encontrado.");
        const credentials = WhatsAppNumberService.credentialsFor(number);
        const response = await axios.post(`${appConfig.graphBaseUrl}/${credentials.apiVersion}/${credentials.phoneNumberId}/messages`, {
            messaging_product: "whatsapp", status: "read", message_id: messageId,
            typing_indicator: { type: "text" }
        }, { headers: { Authorization: `Bearer ${credentials.accessToken}` }, timeout: 10000 });
        return response.data;
    }

    static async react(workspaceId: string, numberId: string, to: string, messageId: string, emoji: string) {
        const number = await WhatsAppNumberService.getById(workspaceId, numberId);
        if (!number) throw new Error("Número de WhatsApp no encontrado.");
        const credentials = WhatsAppNumberService.credentialsFor(number);
        const response = await axios.post(`${appConfig.graphBaseUrl}/${credentials.apiVersion}/${credentials.phoneNumberId}/messages`, {
            messaging_product: "whatsapp", recipient_type: "individual", to, type: "reaction",
            reaction: { message_id: messageId, emoji }
        }, { headers: { Authorization: `Bearer ${credentials.accessToken}` }, timeout: 10000 });
        return response.data;
    }

    static async getProfile(workspaceId: string, numberId: string) {
        const number = await WhatsAppNumberService.getById(workspaceId, numberId);
        if (!number) throw new Error("Número de WhatsApp no encontrado.");
        const c = WhatsAppNumberService.credentialsFor(number);
        const response = await axios.get(`${appConfig.graphBaseUrl}/${c.apiVersion}/${c.phoneNumberId}/whatsapp_business_profile`, {
            params: { fields: PROFILE_FIELDS.join(","), access_token: c.accessToken }, timeout: 15000
        });
        return response.data;
    }

    static async updateProfile(workspaceId: string, numberId: string, profile: WhatsAppProfile) {
        const number = await WhatsAppNumberService.getById(workspaceId, numberId);
        if (!number) throw new Error("Número de WhatsApp no encontrado.");
        const c = WhatsAppNumberService.credentialsFor(number);
        const response = await axios.post(`${appConfig.graphBaseUrl}/${c.apiVersion}/${c.phoneNumberId}/whatsapp_business_profile`, {
            messaging_product: "whatsapp", ...profile
        }, { headers: { Authorization: `Bearer ${c.accessToken}` }, timeout: 15000 });
        return response.data;
    }

    static async health(workspaceId: string, numberId: string) {
        const number = await WhatsAppNumberService.getById(workspaceId, numberId);
        if (!number) throw new Error("Número de WhatsApp no encontrado.");
        const details = await graph<Record<string, unknown>>(numberId, workspaceId, "GET", WhatsAppNumberService.credentialsFor(number).phoneNumberId);
        const c = WhatsAppNumberService.credentialsFor(number);
        const listing = await axios.get(`${appConfig.graphBaseUrl}/${c.apiVersion}/${c.businessAccountId}/phone_numbers`, {
            params: { fields: "id,display_phone_number,verified_name,quality_rating,status,name_status,platform_type,is_on_biz_app,throughput", access_token: c.accessToken }, timeout: 15000
        });
        return { number: details, numbers: listing.data?.data || [] };
    }

    static async deleteRemoteMedia(workspaceId: string, mediaId: string, numberId: string) {
        const number = await WhatsAppNumberService.getById(workspaceId, numberId);
        if (!number) throw new Error("Número de WhatsApp no encontrado.");
        const credentials = WhatsAppNumberService.credentialsFor(number);
        const response = await axios.delete(`${appConfig.graphBaseUrl}/${credentials.apiVersion}/${encodeURIComponent(mediaId)}`, {
            params: { access_token: credentials.accessToken }, timeout: 15000
        });
        return response.data;
    }
}
