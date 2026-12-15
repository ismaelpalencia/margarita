import { Request, Response } from "express";
import axios from "axios";
import { LogLevel, LogModule } from "@prisma/client";

import { appConfig } from "../config/app.config";
import { logger } from "../config/logger";
import { prisma } from "../config/prisma";
import { WhatsAppAccountService } from "../services/whatsapp-account.service";
import { NumberUsageService } from "../services/number-usage.service";
import { SendPolicyService } from "../services/send-policy.service";
import { WhatsAppNumberService } from "../services/whatsapp-number.service";
import { WhatsAppNumberPlanLimitError, WhatsAppNumberSyncConflictError, WhatsAppNumberSyncService } from "../services/whatsapp-number-sync.service";
import { WhatsAppCloudOperationsService } from "../services/whatsapp-cloud-operations.service";
import { LogService } from "../services/log.service";
import { monthKeyIn, startOfMonthIn } from "../utils/date";
import { getRequiredParam } from "../utils/request";
import { describeMetaError, extractMetaError } from "../utils/meta-error";
import { updateWhatsAppCredentialsSchema } from "../validations/whatsapp-account.validation";
import { createWhatsAppAccountSchema } from "../validations/whatsapp-account.validation";
import {
    createNumberSchema,
    updateNumberSchema
} from "../validations/whatsapp-number.validation";

export class AdminWhatsAppController {
    private static panelUrl(req: Request, outcome: "success" | "error", value: string, accountId?: string): string {
        const params = new URLSearchParams();
        const selectedAccountId = accountId || (typeof req.body?.whatsappAccountId === "string" ? req.body.whatsappAccountId : undefined);
        const section = typeof req.body?.section === "string" && ["overview", "numbers", "flows", "account"].includes(req.body.section)
            ? req.body.section
            : undefined;
        const phoneId = typeof req.body?.phoneId === "string" && req.body.phoneId
            ? req.body.phoneId
            : undefined;
        if (selectedAccountId) params.set("accountId", selectedAccountId);
        if (section) params.set("section", section);
        if (phoneId) params.set("phoneId", phoneId);
        params.set(outcome, value);
        return `/panel/admin/whatsapp?${params.toString()}`;
    }

    static async show(req: Request, res: Response) {
        const webhookUrl = `${appConfig.appUrl}/webhooks/meta/whatsapp`;
        res.setHeader("Cache-Control", "no-store");

        try {
            const [accounts, managedNumbers] = await Promise.all([
                WhatsAppAccountService.listAccounts(req.user!.workspaceId),
                WhatsAppNumberService.listManagedNumbers(req.user!.workspaceId)
            ]);
            const hasRequestedAccount = Object.prototype.hasOwnProperty.call(req.query, "accountId");
            const requestedAccountId = typeof req.query.accountId === "string" ? req.query.accountId : undefined;
            if (hasRequestedAccount && (!requestedAccountId || !accounts.some((item) => item.id === requestedAccountId))) {
                const message = "La cuenta de WhatsApp solicitada no está disponible. Actualiza la página e inténtalo de nuevo.";
                if (req.accepts("json") && !req.accepts("html")) {
                    return res.status(404).json({ error: message });
                }
                return res.redirect(`/panel/admin/whatsapp?error=${encodeURIComponent(message)}`);
            }
            const activeNumberAccountId = req.activeNumber?.whatsappAccountId;
            const selectedAccountId = [requestedAccountId, ...(hasRequestedAccount ? [] : [activeNumberAccountId]), accounts.find((item) => item.isActive)?.id, accounts[0]?.id]
                .find((id) => id && accounts.some((item) => item.id === id));
            const account = selectedAccountId ? await WhatsAppAccountService.getAccount(req.user!.workspaceId, selectedAccountId) : null;
            const numbers = managedNumbers.filter((number) => number.whatsappAccountId === selectedAccountId);

            /**
             * Tramo del mes: cuánto servicio lleva cada número, cuánto queda y
             * una estimación de lo que cobraría Meta con las tarifas
             * configuradas. La alerta del 80% se deja una sola vez al mes.
             */
            const timezone = await SendPolicyService.timezoneFor(
                req.user!.workspaceId
            );
            const allUsage = await NumberUsageService.forWorkspace(
                req.user!.workspaceId,
                startOfMonthIn(timezone)
            );
            const selectedNumberIds = new Set(numbers.map((number) => number.id));
            const usage = allUsage.filter((row) => selectedNumberIds.has(row.numberId));

            await NumberUsageService.alertIfNeeded(
                req.user!.workspaceId,
                usage,
                monthKeyIn(timezone)
            ).catch(() => undefined);

            const suggested = NumberUsageService.suggested(usage);

            if (req.accepts("json") && !req.accepts("html")) {
                return res.json({
                    webhookUrl,
                    accounts,
                    selectedAccountId: selectedAccountId || null,
                    account: account ? {
                        id: account.id,
                        displayName: account.displayName,
                        businessAccountId: account.businessAccountId,
                        isActive: account.isActive,
                        apiVersion: account.apiVersion,
                        maskedAccessToken: account.maskedAccessToken,
                        maskedVerifyToken: account.maskedVerifyToken,
                        encryptedAtRest: account.encryptedAtRest
                    } : null,
                    numbers: numbers.map(({ id, whatsappAccountId, displayName, phoneNumber, phoneNumberId, isActive, aiEnabled, flowsEnabled, guidedFlowsEnabled, status, qualityRating, whatsappAccount }) => ({ id, whatsappAccountId, accountActive: whatsappAccount.isActive, displayName, phoneNumber, phoneNumberId, isActive, aiEnabled, flowsEnabled, guidedFlowsEnabled, status, qualityRating })),
                    usage,
                    suggestedNumberId: suggested?.numberId || null,
                    success: req.query.success || null,
                    error: req.query.error || null
                });
            }

            return res.redirect("/panel/admin/whatsapp");
        } catch (error) {
            const message =
                error instanceof Error
                    ? error.message
                    : "No se pudo cargar la cuenta de WhatsApp.";
            if (req.accepts("json") && !req.accepts("html")) {
                if (message === "No hay cuenta de WhatsApp configurada.") {
                    return res.json({ account: null, accounts: [], selectedAccountId: null, numbers: [], usage: [], suggestedNumberId: null, webhookUrl, error: null });
                }
                return res.status(500).json({ error: message });
            }
            return res.redirect(`/panel/admin/whatsapp?error=${encodeURIComponent(message)}`);
        }
    }

    static async createAccount(req: Request, res: Response) {
        const parsed = createWhatsAppAccountSchema.safeParse(req.body);

        if (!parsed.success) {
            return res.redirect("/panel/admin/whatsapp?error=validation");
        }

        try {
            const account = await WhatsAppAccountService.createAccount(req.user!.workspaceId, {
                displayName: parsed.data.displayName,
                businessAccountId: parsed.data.businessAccountId,
                apiVersion: parsed.data.apiVersion,
                accessToken: parsed.data.accessToken,
                verifyToken: parsed.data.verifyToken
            });

            return res.redirect(AdminWhatsAppController.panelUrl(req, "success", "account_created", account.id));
        } catch (error) {
            const message = error instanceof Error ? error.message : "";
            const errorCode = message.includes("ya está conectada")
                ? "account_duplicate"
                : message.toLowerCase().includes("verify token")
                    ? "account_verify_token"
                    : "account_create";
            return res.redirect(AdminWhatsAppController.panelUrl(req, "error", errorCode));
        }
    }

    static async toggleAccount(req: Request, res: Response) {
        const accountId = getRequiredParam(req, "accountId");
        const account = (await WhatsAppAccountService.listAccounts(req.user!.workspaceId))
            .find((item) => item.id === accountId);
        if (!account) return res.redirect(AdminWhatsAppController.panelUrl(req, "error", "account_update", accountId));
        try {
            await WhatsAppAccountService.setActive(req.user!.workspaceId, accountId, !account.isActive);
            return res.redirect(AdminWhatsAppController.panelUrl(req, "success", "account_updated", accountId));
        } catch {
            return res.redirect(AdminWhatsAppController.panelUrl(req, "error", "account_update", accountId));
        }
    }

    static async updateCredentials(req: Request, res: Response) {
        const parsed = updateWhatsAppCredentialsSchema.safeParse(req.body);

        if (!parsed.success) {
            return res.redirect(AdminWhatsAppController.panelUrl(req, "error", "validation"));
        }

        try {
            await WhatsAppAccountService.updateCredentials(
                req.user!.workspaceId,
                parsed.data,
                typeof req.body?.whatsappAccountId === "string" ? req.body.whatsappAccountId : undefined
            );

            return res.redirect(AdminWhatsAppController.panelUrl(req, "success", "updated"));
        } catch {
            return res.redirect(AdminWhatsAppController.panelUrl(req, "error", "update"));
        }
    }

    static async createNumber(req: Request, res: Response) {
        const parsed = createNumberSchema.safeParse(req.body);

        if (!parsed.success) {
            return res.redirect(AdminWhatsAppController.panelUrl(req, "error", "number_validation"));
        }

        try {
            await WhatsAppNumberService.createNumber(req.user!.workspaceId, {
                whatsappAccountId: parsed.data.whatsappAccountId,
                displayName: parsed.data.displayName,
                phoneNumber: parsed.data.phoneNumber,
                phoneNumberId: parsed.data.phoneNumberId
            });

            return res.redirect(AdminWhatsAppController.panelUrl(req, "success", "number_created"));
        } catch (error) {
            const message = error instanceof Error ? error.message.toLowerCase() : "";
            const errorCode = message.includes("plan vigente") || message.includes("números activos")
                ? "number_plan_limit"
                : message.includes("phone number id ya está registrado") || (typeof error === "object" && error !== null && "code" in error && error.code === "P2002")
                    ? "number_duplicate"
                    : message.includes("no tiene un plan activo")
                        ? "subscription_inactive"
                        : message.includes("cuenta de whatsapp activa")
                            ? "account_inactive"
                            : "number_create";
            logger.error({
                workspaceId: req.user!.workspaceId,
                whatsappAccountId: parsed.data.whatsappAccountId,
                errorCode,
                errorName: error instanceof Error ? error.name : "UnknownError"
            }, "No se pudo agregar el número de WhatsApp");
            return res.redirect(AdminWhatsAppController.panelUrl(req, "error", errorCode));
        }
    }

    static async syncNumbers(req: Request, res: Response) {
        const whatsappAccountId = getRequiredParam(req, "accountId");
        const workspaceId = req.user!.workspaceId;
        try {
            const remoteNumbers = await WhatsAppCloudOperationsService.listWabaPhoneNumbers(workspaceId, whatsappAccountId);
            const result = await WhatsAppNumberSyncService.applySnapshot(workspaceId, whatsappAccountId, remoteNumbers);
            return res.json(result);
        } catch (error) {
            if (error instanceof WhatsAppNumberSyncConflictError) return res.status(409).json({ error: error.message });
            if (error instanceof WhatsAppNumberPlanLimitError) return res.status(409).json({ error: error.message });
            const account = await prisma.whatsAppAccount.findFirst({
                where: { id: whatsappAccountId, workspaceId },
                select: { businessAccountId: true, apiVersion: true }
            }).catch(() => null);
            const metaError = axios.isAxiosError(error) && error.response?.data
                ? describeMetaError(error.response.data)
                : null;
            const parsedMetaError = axios.isAxiosError(error) && error.response?.data
                ? extractMetaError(error.response.data)
                : null;
            logger.error({
                workspaceId,
                whatsappAccountId,
                businessAccountId: account?.businessAccountId,
                apiVersion: account?.apiVersion,
                httpStatus: axios.isAxiosError(error) ? error.response?.status : undefined,
                metaErrorCode: parsedMetaError?.code,
                metaErrorSubcode: parsedMetaError?.subcode,
                metaErrorMessage: parsedMetaError?.message,
                errorName: error instanceof Error ? error.name : "UnknownError"
            }, "Falló la sincronización de números con Meta");
            return res.status(502).json({ error: metaError || (error instanceof Error ? error.message : "No se pudieron sincronizar los números con Meta.") });
        }
    }

    static async updateNumber(req: Request, res: Response) {
        const numberId = getRequiredParam(req, "numberId");
        const parsed = updateNumberSchema.safeParse(req.body);

        if (!parsed.success) {
            return res.redirect(AdminWhatsAppController.panelUrl(req, "error", "number_validation"));
        }

        try {
            await WhatsAppNumberService.updateNumber(
                req.user!.workspaceId,
                numberId,
                parsed.data
            );

            return res.redirect(AdminWhatsAppController.panelUrl(req, "success", "number_updated"));
        } catch {
            return res.redirect(AdminWhatsAppController.panelUrl(req, "error", "number_update"));
        }
    }

    static async toggleNumber(req: Request, res: Response) {
        const numberId = getRequiredParam(req, "numberId");

        try {
            const number = await WhatsAppNumberService.getById(
                req.user!.workspaceId,
                numberId
            );

            if (!number) {
                return res.redirect(AdminWhatsAppController.panelUrl(req, "error", "number_update"));
            }

            await WhatsAppNumberService.setActive(
                req.user!.workspaceId,
                numberId,
                !number.isActive
            );

            return res.redirect(AdminWhatsAppController.panelUrl(req, "success", "number_updated"));
        } catch {
            return res.redirect(AdminWhatsAppController.panelUrl(req, "error", "number_update"));
        }
    }

    static async toggleNumberAi(req: Request, res: Response) {
        const numberId = getRequiredParam(req, "numberId");
        const enabled = req.body?.enabled === "true";

        try {
            const number = await WhatsAppNumberService.getById(
                req.user!.workspaceId,
                numberId
            );

            if (!number) {
                return res.redirect(AdminWhatsAppController.panelUrl(req, "error", "number_update"));
            }

            await WhatsAppNumberService.setAiEnabled(
                req.user!.workspaceId,
                numberId,
                enabled
            );

            await LogService.create({
                workspaceId: req.user!.workspaceId,
                level: LogLevel.INFO,
                module: LogModule.AI,
                action: enabled ? "NUMBER_AI_ENABLED" : "NUMBER_AI_DISABLED",
                message: enabled
                    ? "Se encendió la IA en un número."
                    : "Se apagó la IA en un número.",
                payload: { numberId, phoneNumber: number.phoneNumber }
            }).catch(() => undefined);

            return res.redirect(AdminWhatsAppController.panelUrl(req, "success", "number_ai"));
        } catch {
            return res.redirect(AdminWhatsAppController.panelUrl(req, "error", "number_update"));
        }
    }

    static async toggleNumberFlows(req: Request, res: Response) {
        const numberId = getRequiredParam(req, "numberId");
        const enabled = req.body?.enabled === "true";

        try {
            const number = await WhatsAppNumberService.getById(
                req.user!.workspaceId,
                numberId
            );

            if (!number) {
                return res.redirect(AdminWhatsAppController.panelUrl(req, "error", "number_update"));
            }

            await WhatsAppNumberService.setFlowsEnabled(
                req.user!.workspaceId,
                numberId,
                enabled
            );

            await LogService.create({
                workspaceId: req.user!.workspaceId,
                level: LogLevel.INFO,
                module: LogModule.AI,
                action: enabled ? "NUMBER_FLOWS_ENABLED" : "NUMBER_FLOWS_DISABLED",
                message: enabled
                    ? "Se encendieron los flujos en un número."
                    : "Se apagaron los flujos en un número.",
                payload: { numberId, phoneNumber: number.phoneNumber }
            }).catch(() => undefined);

            return res.redirect(AdminWhatsAppController.panelUrl(req, "success", "number_flows"));
        } catch {
            return res.redirect(AdminWhatsAppController.panelUrl(req, "error", "number_update"));
        }
    }

    static async toggleNumberGuidedFlows(req: Request, res: Response) {
        const numberId = getRequiredParam(req, "numberId");
        const enabled = req.body?.enabled === "true";

        try {
            const number = await WhatsAppNumberService.getById(
                req.user!.workspaceId,
                numberId
            );

            if (!number) {
                return res.redirect(AdminWhatsAppController.panelUrl(req, "error", "number_update"));
            }

            await WhatsAppNumberService.setGuidedFlowsEnabled(
                req.user!.workspaceId,
                numberId,
                enabled
            );

            await LogService.create({
                workspaceId: req.user!.workspaceId,
                level: LogLevel.INFO,
                module: LogModule.AI,
                action: enabled
                    ? "NUMBER_GUIDED_FLOWS_ENABLED"
                    : "NUMBER_GUIDED_FLOWS_DISABLED",
                message: enabled
                    ? "Se encendieron los flujos guiados en un número."
                    : "Se apagaron los flujos guiados en un número.",
                payload: { numberId, phoneNumber: number.phoneNumber }
            }).catch(() => undefined);

            return res.redirect(AdminWhatsAppController.panelUrl(req, "success", "number_guided_flows"));
        } catch {
            return res.redirect(AdminWhatsAppController.panelUrl(req, "error", "number_update"));
        }
    }

    static async testConnection(req: Request, res: Response) {
        const numberId = getRequiredParam(req, "numberId");

        const result = await WhatsAppNumberService.testConnection(
            req.user!.workspaceId,
            numberId
        );

        if (result.ok) {
            return res.redirect(AdminWhatsAppController.panelUrl(req, "success", "connection"));
        }

        return res.redirect(AdminWhatsAppController.panelUrl(req, "error", "connection"));
    }

    static async encryptSecrets(req: Request, res: Response) {
        try {
            const result = await WhatsAppAccountService.encryptStoredCredentials(
                req.user!.workspaceId,
                typeof req.body?.whatsappAccountId === "string" ? req.body.whatsappAccountId : undefined
            );

            return res.redirect(
                result.changed
                    ? AdminWhatsAppController.panelUrl(req, "success", "encrypted")
                    : AdminWhatsAppController.panelUrl(req, "success", "already_encrypted")
            );
        } catch {
            return res.redirect(AdminWhatsAppController.panelUrl(req, "error", "encrypt"));
        }
    }
}
