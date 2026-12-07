import { MessageDirection } from "@prisma/client";
import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import timezonePlugin from "dayjs/plugin/timezone";

import { prisma } from "../config/prisma";
import { SendPolicyService } from "./send-policy.service";

dayjs.extend(utc);
dayjs.extend(timezonePlugin);

const MAX_RANGE_DAYS = 90;

type Referral = {
    source_id?: string;
    source_type?: string;
    headline?: string;
};

function objectOf(value: unknown): Record<string, unknown> | null {
    return typeof value === "object" && value !== null && !Array.isArray(value)
        ? value as Record<string, unknown>
        : null;
}

function referralOf(payload: unknown): Referral | null {
    const referral = objectOf(objectOf(payload)?.referral);
    if (!referral) return null;
    return {
        source_id: typeof referral.source_id === "string" ? referral.source_id : undefined,
        source_type: typeof referral.source_type === "string" ? referral.source_type : undefined,
        headline: typeof referral.headline === "string" ? referral.headline : undefined
    };
}

function keywordOf(message: { body: string | null; replyTitle: string | null; type: string; deletedAt: Date | null }): string {
    if (message.deletedAt) return "Sin datos";
    const source = message.replyTitle || (message.type === "TEXT" ? message.body : "");
    const firstWord = source?.normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(/[\p{L}\p{N}]+/u)?.[0];
    return firstWord ? firstWord.toLocaleUpperCase("es-MX").slice(0, 32) : "Sin palabra";
}

function isDate(value: string, timezone: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = dayjs.tz(`${value}T00:00:00`, timezone);
    return parsed.isValid() && parsed.format("YYYY-MM-DD") === value;
}

export class LeadAcquisitionMetricsService {
    static async get(params: {
        workspaceId: string;
        whatsappNumberId: string;
        from?: string;
        to?: string;
    }) {
        const timezone = await SendPolicyService.timezoneFor(params.workspaceId);
        const today = dayjs().tz(timezone).startOf("day");
        let from = params.from && isDate(params.from, timezone)
            ? dayjs.tz(`${params.from}T00:00:00`, timezone).startOf("day")
            : today.subtract(6, "day");
        let to = params.to && isDate(params.to, timezone)
            ? dayjs.tz(`${params.to}T00:00:00`, timezone).startOf("day")
            : today;
        let rangeNotice = "";

        if (!from.isValid() || !to.isValid() || from.isAfter(to) || to.diff(from, "day") >= MAX_RANGE_DAYS) {
            from = today.subtract(6, "day");
            to = today;
            rangeNotice = "El rango no era válido; se muestran los últimos 7 días.";
        }

        const startsAt = from.toDate();
        const endsAt = to.add(1, "day").toDate();
        /**
         * Una conversación por contacto y número: su primer mensaje define
         * un lead nuevo. Se consultan los hilos creados alrededor del rango y
         * luego se filtra por la fecha real del primer mensaje de Meta para
         * evitar errores en el borde de la medianoche local.
         */
        const conversationsWithInboundInRange = await prisma.message.findMany({
            where: {
                workspaceId: params.workspaceId,
                direction: MessageDirection.IN,
                createdAt: { gte: startsAt, lt: endsAt },
                conversation: { whatsappNumberId: params.whatsappNumberId }
            },
            distinct: ["conversationId"],
            select: { conversationId: true }
        });
        const candidates = conversationsWithInboundInRange.length
            ? await prisma.conversation.findMany({
                  where: {
                      id: { in: conversationsWithInboundInRange.map((message) => message.conversationId) },
                      workspaceId: params.workspaceId,
                      whatsappNumberId: params.whatsappNumberId
                  },
                  select: {
                      messages: {
                          where: { direction: MessageDirection.IN },
                          orderBy: { createdAt: "asc" },
                          take: 1,
                          select: {
                              createdAt: true,
                              body: true,
                              replyTitle: true,
                              type: true,
                              deletedAt: true,
                              metaPayload: true
                          }
                      }
                  }
              })
            : [];

        const dailyCounts = new Map<string, number>();
        const keywordCounts = new Map<string, number>();
        const adCounts = new Map<string, { label: string; id: string | null; count: number }>();
        let newLeads = 0;
        let adLeads = 0;
        let postLeads = 0;

        for (let cursor = from; !cursor.isAfter(to); cursor = cursor.add(1, "day")) {
            dailyCounts.set(cursor.format("YYYY-MM-DD"), 0);
        }

        for (const conversation of candidates) {
            const firstMessage = conversation.messages[0];
            if (!firstMessage || firstMessage.createdAt < startsAt || firstMessage.createdAt >= endsAt) continue;

            newLeads += 1;
            const day = dayjs(firstMessage.createdAt).tz(timezone).format("YYYY-MM-DD");
            dailyCounts.set(day, (dailyCounts.get(day) || 0) + 1);

            const keyword = keywordOf(firstMessage);
            keywordCounts.set(keyword, (keywordCounts.get(keyword) || 0) + 1);

            const referral = firstMessage.deletedAt ? null : referralOf(firstMessage.metaPayload);
            if (referral?.source_type === "ad") {
                adLeads += 1;
                const id = referral.source_id || null;
                const key = `ad:${id || referral.headline || "sin-id"}`;
                const current = adCounts.get(key);
                adCounts.set(key, {
                    id,
                    label: referral.headline?.trim() || (id ? `Anuncio ${id}` : "Anuncio sin título"),
                    count: (current?.count || 0) + 1
                });
            } else if (referral?.source_type === "post") {
                postLeads += 1;
            }
        }

        const incomingMessages = await prisma.message.count({
            where: {
                workspaceId: params.workspaceId,
                direction: MessageDirection.IN,
                deletedAt: null,
                createdAt: { gte: startsAt, lt: endsAt },
                conversation: { whatsappNumberId: params.whatsappNumberId }
            }
        });

        const daily = [...dailyCounts.entries()].map(([date, count]) => ({
            date,
            label: dayjs.tz(`${date}T12:00:00`, timezone).format("ddd D"),
            count
        }));
        const maxDaily = Math.max(1, ...daily.map((item) => item.count));

        return {
            from: from.format("YYYY-MM-DD"),
            to: to.format("YYYY-MM-DD"),
            timezone,
            rangeNotice,
            newLeads,
            incomingMessages,
            adLeads,
            postLeads,
            unattributedLeads: Math.max(0, newLeads - adLeads - postLeads),
            daily: daily.map((item) => ({ ...item, barPercent: Math.max(item.count > 0 ? 6 : 0, Math.round((item.count / maxDaily) * 100)) })),
            keywords: [...keywordCounts.entries()]
                .map(([label, count]) => ({ label, count }))
                .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "es"))
                .slice(0, 8),
            ads: [...adCounts.values()]
                .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "es"))
                .slice(0, 5)
        };
    }
}
