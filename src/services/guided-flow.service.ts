import { LogLevel, LogModule, Prisma } from "@prisma/client";

import { prisma } from "../config/prisma";
import { MessageService } from "./message.service";
import { LogService } from "./log.service";
import { AiAutoReplyService } from "./ai/auto-reply.service";
import { LeadService } from "./lead.service";
import {
    findStep,
    guidedStepsSchema,
    guidedTriggerMatches,
    GUIDED_MAX_REPLY_BUTTONS,
    parseGuidedNumber,
    GuidedStep
} from "../utils/guided-flow";

const MAX_CHAIN = 10;

export class GuidedFlowService {
    /**
     * Atiende un mensaje entrante. Devuelve true si el flujo guiado lo
     * consumió; en ese caso no debe correr la IA ni los flujos de una sola
     * respuesta.
     */
    static async handleIncoming(params: {
        workspaceId: string;
        conversationId: string;
        text: string;
        messageId: string;
        media: {
            type: string;
            mediaId: string | null;
            mimeType: string | null;
        };
        replyId?: string | null;
        replyTitle?: string | null;
        /** Permite continuar un run, sin iniciar uno nuevo en esta pasada. */
        allowStart?: boolean;
    }): Promise<boolean> {
        const run = await prisma.guidedFlowRun.findUnique({
            where: { conversationId: params.conversationId },
            include: { flow: true }
        });

        if (run) {
            if (run.status === "ACTIVE") {
                if (run.pendingStepId) {
                    /** El operador debe aprobar la salida pendiente. */
                    return true;
                }

                /**
                 * Si el operador apagó el flujo, no se sigue atendiendo la
                 * conversación con él: se cierra el run y el mensaje cae a la
                 * atención manual/IA.
                 */
                if (!run.flow.isActive) {
                    await this.complete(
                        params.conversationId,
                        run.currentStepId
                    );
                    return false;
                }

                return this.advance({
                    workspaceId: params.workspaceId,
                    conversationId: params.conversationId,
                    run,
                    text: params.text,
                    messageId: params.messageId,
                    media: params.media,
                    replyId: params.replyId ?? null,
                    replyTitle: params.replyTitle ?? null
                });
            }

            /**
             * Un run completado no se reinicia solo. Si el operador quiere
             * volver a iniciar el flujo, debe hacerlo explícitamente.
             */
            return false;
        }

        if (params.allowStart === false) return false;

        const flow = await this.findMatching(
            params.workspaceId,
            params.text
        );

        if (!flow) {
            return false;
        }

        const parsed = guidedStepsSchema.safeParse(flow.steps);

        if (!parsed.success || parsed.data.length === 0) {
            return false;
        }

        const first = parsed.data[0];

        await prisma.guidedFlowRun.upsert({
            where: { conversationId: params.conversationId },
            create: {
                workspaceId: params.workspaceId,
                flowId: flow.id,
                conversationId: params.conversationId,
                currentStepId: first.id,
                status: "ACTIVE"
            },
            update: {
                flowId: flow.id,
                currentStepId: first.id,
                status: "ACTIVE",
                data: Prisma.DbNull
            }
        });

        await LogService.create({
            workspaceId: params.workspaceId,
            level: LogLevel.INFO,
            module: LogModule.MESSAGE,
            action: "GUIDED_FLOW_STARTED",
            message: `Se inició el flujo guiado «${flow.name}».`,
            payload: {
                flowId: flow.id,
                conversationId: params.conversationId
            }
        }).catch(() => undefined);

        return this.sendFrom({
            workspaceId: params.workspaceId,
            conversationId: params.conversationId,
            flowId: flow.id,
            flowName: flow.name,
            steps: parsed.data,
            stepId: first.id
        });
    }

    static async panelForConversation(
        workspaceId: string,
        conversationId: string
    ): Promise<{
        flowName: string;
        status: string;
        currentStepId: string;
        fields: Array<{
            label: string;
            value: string;
            file: boolean;
            messageId?: string;
        }>;
        pending: {
            stepId: string;
            text: string;
            options: string[];
        } | null;
    } | null> {
        const run = await prisma.guidedFlowRun.findFirst({
            where: { workspaceId, conversationId },
            include: { flow: true }
        });

        if (!run) {
            return null;
        }

        const parsed = guidedStepsSchema.safeParse(run.flow.steps);
        const steps = parsed.success ? parsed.data : [];
        const raw =
            run.data &&
            typeof run.data === "object" &&
            !Array.isArray(run.data)
                ? (run.data as Record<string, unknown>)
                : {};
        const fields: Array<{
            label: string;
            value: string;
            file: boolean;
            messageId?: string;
        }> = [];

        for (const [key, value] of Object.entries(raw)) {
            const step = steps.find(
                (item) =>
                    (item.type === "input" || item.type === "file") &&
                    item.field === key
            );
            const label = step && "label" in step ? step.label || key : key;

            if (
                value &&
                typeof value === "object" &&
                !Array.isArray(value) &&
                "messageId" in value
            ) {
                const file = value as {
                    messageId?: string;
                    mimeType?: string | null;
                    type?: string;
                };
                fields.push({
                    label,
                    value: file.mimeType || file.type || "Archivo recibido",
                    file: true,
                    messageId: file.messageId
                });
                continue;
            }

            fields.push({
                label,
                value: String(value ?? ""),
                file: false
            });
        }

        const pendingStep = run.pendingStepId
            ? findStep(steps, run.pendingStepId)
            : undefined;

        return {
            flowName: run.flow.name,
            status: run.status,
            currentStepId: run.currentStepId,
            fields,
            pending: pendingStep
                ? {
                      stepId: pendingStep.id,
                      text: pendingStep.text,
                      options:
                          pendingStep.type === "question"
                              ? pendingStep.buttons.map((button) => button.title)
                              : []
                  }
                : null
        };
    }

    private static async findMatching(workspaceId: string, text: string) {
        const flows = await prisma.guidedFlow.findMany({
            where: { workspaceId, isActive: true },
            orderBy: { createdAt: "asc" }
        });

        return (
            flows.find((flow) => guidedTriggerMatches(flow.trigger, text)) ||
            null
        );
    }

    private static async advance(params: {
        workspaceId: string;
        conversationId: string;
        run: {
            flowId: string;
            currentStepId: string;
            data: Prisma.JsonValue;
            flow: {
                name: string;
                steps: Prisma.JsonValue;
                requiresApproval: boolean;
            };
        };
        text: string;
        messageId: string;
        media: {
            type: string;
            mediaId: string | null;
            mimeType: string | null;
        };
        replyId: string | null;
        replyTitle: string | null;
    }): Promise<boolean> {
        const parsed = guidedStepsSchema.safeParse(params.run.flow.steps);

        if (!parsed.success) {
            await this.complete(params.conversationId, params.run.currentStepId);
            return true;
        }

        const current = findStep(parsed.data, params.run.currentStepId);

        if (!current) {
            await this.complete(params.conversationId, params.run.currentStepId);
            return true;
        }

        if (current.type === "file") {
            return this.handleFile({
                workspaceId: params.workspaceId,
                conversationId: params.conversationId,
                flowId: params.run.flowId,
                flowName: params.run.flow.name,
                steps: parsed.data,
                current,
                data: params.run.data,
                messageId: params.messageId,
                media: params.media,
                requiresApproval: params.run.flow.requiresApproval
            });
        }

        if (current.type === "input") {
            return this.handleInput({
                workspaceId: params.workspaceId,
                conversationId: params.conversationId,
                flowId: params.run.flowId,
                flowName: params.run.flow.name,
                steps: parsed.data,
                current,
                data: params.run.data,
                text: params.text,
                requiresApproval: params.run.flow.requiresApproval
            });
        }

        if (current.type !== "question") {
            await this.complete(params.conversationId, params.run.currentStepId);
            return true;
        }

        const normalizedText = params.text
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase()
            .trim();

        const button =
            current.buttons.find((item) => item.id === params.replyId) ||
            current.buttons.find(
                (item) =>
                    item.title
                        .normalize("NFD")
                        .replace(/[\u0300-\u036f]/g, "")
                        .toLowerCase()
                        .trim() === normalizedText
            );

        if (!button) {
            /** Si escribe en vez de tocar, se repite la pregunta. */
            if (params.run.flow.requiresApproval) {
                await this.queueStep(params.conversationId, current.id);
            } else {
                await this.sendQuestion(
                    params.workspaceId,
                    params.conversationId,
                    current
                );
            }
            return true;
        }

        const next = current.next[button.id];

        if (!next) {
            await this.complete(params.conversationId, current.id);
            return true;
        }

        const previousData =
            params.run.data &&
            typeof params.run.data === "object" &&
            !Array.isArray(params.run.data)
                ? (params.run.data as Record<string, unknown>)
                : {};

        await prisma.guidedFlowRun.update({
            where: { conversationId: params.conversationId },
            data: {
                currentStepId: next,
                /** La opción elegida también queda como dato del flujo. */
                data: {
                    ...previousData,
                    [current.id]: button.title
                } as Prisma.InputJsonValue
            }
        });

        return this.sendFrom({
            workspaceId: params.workspaceId,
            conversationId: params.conversationId,
            flowId: params.run.flowId,
            flowName: params.run.flow.name,
            steps: parsed.data,
            stepId: next
        });
    }

    private static async handleFile(params: {
        workspaceId: string;
        conversationId: string;
        flowId: string;
        flowName: string;
        steps: GuidedStep[];
        current: Extract<GuidedStep, { type: "file" }>;
        data: Prisma.JsonValue;
        messageId: string;
        media: {
            type: string;
            mediaId: string | null;
            mimeType: string | null;
        };
        requiresApproval: boolean;
    }): Promise<boolean> {
        const isImage = params.media.type === "IMAGE";
        const isDocument = params.media.type === "DOCUMENT";
        const accepted =
            Boolean(params.media.mediaId) &&
            (params.current.accept === "both"
                ? isImage || isDocument
                : params.current.accept === "image"
                  ? isImage
                  : isDocument);

        if (!accepted) {
            if (params.requiresApproval) {
                await this.queueStep(params.conversationId, params.current.id);
            } else {
                await MessageService.sendFlowReply({
                    workspaceId: params.workspaceId,
                    conversationId: params.conversationId,
                    body:
                        params.current.accept === "image"
                            ? "Envía una foto, por favor."
                            : params.current.accept === "document"
                              ? "Envía el documento, por favor."
                              : "Envía una foto o un documento, por favor.",
                    buttons: null,
                    list: null
                });
            }
            return true;
        }

        const base =
            params.data &&
            typeof params.data === "object" &&
            !Array.isArray(params.data)
                ? (params.data as Record<string, unknown>)
                : {};
        const nextData = {
            ...base,
            [params.current.field]: {
                messageId: params.messageId,
                mediaId: params.media.mediaId,
                type: params.media.type,
                mimeType: params.media.mimeType
            }
        };

        await prisma.guidedFlowRun.update({
            where: { conversationId: params.conversationId },
            data: {
                currentStepId: params.current.next,
                data: nextData as Prisma.InputJsonValue
            }
        });

        return this.sendFrom({
            workspaceId: params.workspaceId,
            conversationId: params.conversationId,
            flowId: params.flowId,
            flowName: params.flowName,
            steps: params.steps,
            stepId: params.current.next
        });
    }

    private static async handleInput(params: {
        workspaceId: string;
        conversationId: string;
        flowId: string;
        flowName: string;
        steps: GuidedStep[];
        current: Extract<GuidedStep, { type: "input" }>;
        data: Prisma.JsonValue;
        text: string;
        requiresApproval: boolean;
    }): Promise<boolean> {
        const value = params.text.trim();

        if (!value) {
            if (params.requiresApproval) {
                await this.queueStep(params.conversationId, params.current.id);
            } else {
                await MessageService.sendFlowReply({
                    workspaceId: params.workspaceId,
                    conversationId: params.conversationId,
                    body: params.current.text,
                    buttons: null,
                    list: null
                });
            }
            return true;
        }

        let stored = value;
        let nextStepId = params.current.next;

        if (params.current.inputType !== "text") {
            const number = parseGuidedNumber(value);

            if (number === null || !Number.isFinite(number) || number <= 0) {
                if (params.current.inputType === "number") {
                    if (params.requiresApproval) {
                        await this.queueStep(params.conversationId, params.current.id);
                    } else {
                        await MessageService.sendFlowReply({
                            workspaceId: params.workspaceId,
                            conversationId: params.conversationId,
                            body: "Escribe un número válido, por favor.",
                            buttons: null,
                            list: null
                        });
                    }
                    return true;
                }
            } else {
                stored = String(number);

                for (const condition of params.current.conditions || []) {
                    const matches =
                        (condition.op === "lt" && number < condition.value) ||
                        (condition.op === "lte" && number <= condition.value) ||
                        (condition.op === "gt" && number > condition.value) ||
                        (condition.op === "gte" && number >= condition.value) ||
                        (condition.op === "eq" && number === condition.value);

                    if (matches) {
                        nextStepId = condition.next;
                        break;
                    }
                }
            }
        }

        const base =
            params.data &&
            typeof params.data === "object" &&
            !Array.isArray(params.data)
                ? (params.data as Record<string, unknown>)
                : {};
        const nextData = {
            ...base,
            [params.current.field]: stored
        };

        await prisma.guidedFlowRun.update({
            where: { conversationId: params.conversationId },
            data: {
                currentStepId: nextStepId,
                data: nextData as Prisma.InputJsonValue
            }
        });

        return this.sendFrom({
            workspaceId: params.workspaceId,
            conversationId: params.conversationId,
            flowId: params.flowId,
            flowName: params.flowName,
            steps: params.steps,
            stepId: nextStepId
        });
    }

    private static async sendFrom(params: {
        workspaceId: string;
        conversationId: string;
        flowId: string;
        flowName: string;
        steps: GuidedStep[];
        stepId: string;
    }): Promise<boolean> {
        const flow = await prisma.guidedFlow.findUnique({
            where: { id: params.flowId },
            select: { requiresApproval: true }
        });

        if (flow?.requiresApproval) {
            return this.queueStep(params.conversationId, params.stepId);
        }

        let current = findStep(params.steps, params.stepId);

        for (let index = 0; index < MAX_CHAIN && current; index += 1) {
            if (current.type === "message") {
                await MessageService.sendFlowReply({
                    workspaceId: params.workspaceId,
                    conversationId: params.conversationId,
                    body: current.text,
                    buttons: null,
                    list: null
                });

                current = findStep(params.steps, current.next);
                continue;
            }

            if (current.type === "file") {
                await MessageService.sendFlowReply({
                    workspaceId: params.workspaceId,
                    conversationId: params.conversationId,
                    body: current.text,
                    buttons: null,
                    list: null
                });
                await prisma.guidedFlowRun.update({
                    where: { conversationId: params.conversationId },
                    data: { currentStepId: current.id }
                });
                return true;
            }

            if (current.type === "input") {
                await MessageService.sendFlowReply({
                    workspaceId: params.workspaceId,
                    conversationId: params.conversationId,
                    body: current.text,
                    buttons: null,
                    list: null
                });
                await prisma.guidedFlowRun.update({
                    where: { conversationId: params.conversationId },
                    data: { currentStepId: current.id }
                });
                return true;
            }

            if (current.type === "question") {
                await this.sendQuestion(
                    params.workspaceId,
                    params.conversationId,
                    current
                );
                await prisma.guidedFlowRun.update({
                    where: { conversationId: params.conversationId },
                    data: { currentStepId: current.id }
                });
                return true;
            }

            const links = current.links
                .map((link) => `${link.label}: ${link.url}`)
                .join("\n");
            const body = [current.text, links].filter(Boolean).join("\n\n");

            await MessageService.sendFlowReply({
                workspaceId: params.workspaceId,
                conversationId: params.conversationId,
                body,
                buttons: null,
                list: null
            });

            await this.complete(params.conversationId, current.id);

            await this.captureLead({
                workspaceId: params.workspaceId,
                conversationId: params.conversationId,
                flowId: params.flowId,
                flowName: params.flowName
            }).catch(async (error) => {
                await LogService.create({
                    workspaceId: params.workspaceId,
                    level: LogLevel.WARN,
                    module: LogModule.CONTACT,
                    action: "GUIDED_FLOW_LEAD_FAILED",
                    message: "No se pudo capturar el lead del flujo guiado.",
                    payload: {
                        flowId: params.flowId,
                        conversationId: params.conversationId,
                        error:
                            error instanceof Error
                                ? error.message
                                : String(error)
                    }
                }).catch(() => undefined);
            });

            if (current.handoff) {
                await AiAutoReplyService.handoff({
                    workspaceId: params.workspaceId,
                    conversationId: params.conversationId,
                    reason: "GUIDED_FLOW"
                }).catch(() => undefined);
            }

            await LogService.create({
                workspaceId: params.workspaceId,
                level: LogLevel.INFO,
                module: LogModule.MESSAGE,
                action: "GUIDED_FLOW_COMPLETED",
                message: `El flujo guiado «${params.flowName}» terminó.`,
                payload: {
                    flowId: params.flowId,
                    conversationId: params.conversationId,
                    stepId: current.id
                }
            }).catch(() => undefined);

            return true;
        }

        return true;
    }

    private static async sendQuestion(
        workspaceId: string,
        conversationId: string,
        step: Extract<GuidedStep, { type: "question" }>
    ) {
        if (step.buttons.length > GUIDED_MAX_REPLY_BUTTONS) {
            await MessageService.sendFlowReply({
                workspaceId,
                conversationId,
                body: step.text,
                buttons: null,
                list: {
                    buttonLabel: "Ver opciones",
                    sectionTitle: "Opciones",
                    rows: step.buttons.map((button) => ({
                        id: button.id,
                        title: button.title
                    }))
                }
            });
            return;
        }

        await MessageService.sendFlowReply({
            workspaceId,
            conversationId,
            body: step.text,
            buttons: step.buttons,
            list: null
        });
    }

    private static async captureLead(params: {
        workspaceId: string;
        conversationId: string;
        flowId: string;
        flowName: string;
    }) {
        const run = await prisma.guidedFlowRun.findUnique({
            where: { conversationId: params.conversationId },
            include: {
                flow: {
                    select: {
                        leadCapture: true,
                        leadNameField: true,
                        leadEmailField: true,
                        leadInterestField: true,
                        leadFields: true
                    }
                },
                conversation: {
                    select: {
                        contact: {
                            select: {
                                id: true,
                                profileName: true,
                                customName: true,
                                phone: true
                            }
                        }
                    }
                }
            }
        });

        if (!run?.flow.leadCapture) {
            return;
        }

        const workspace = await prisma.workspace.findUnique({
            where: { id: params.workspaceId },
            select: { leadsEnabled: true }
        });

        if (!workspace?.leadsEnabled) {
            return;
        }

        const data =
            run.data &&
            typeof run.data === "object" &&
            !Array.isArray(run.data)
                ? (run.data as Record<string, unknown>)
                : {};
        const value = (field: string | null) => {
            if (!field) {
                return null;
            }

            const raw = data[field];

            return typeof raw === "string" || typeof raw === "number"
                ? String(raw).trim()
                : null;
        };

        const mappedName = value(run.flow.leadNameField);
        const mappedEmail = value(run.flow.leadEmailField);
        const mappedInterest = value(run.flow.leadInterestField);
        const contact = run.conversation.contact;
        const email =
            mappedEmail && mappedEmail.includes("@") ? mappedEmail : null;
        const selected = new Set(run.flow.leadFields);
        const fields: Record<string, unknown> = {};

        for (const field of selected) {
            if (field in data) {
                fields[field] = data[field];
            }
        }

        await LeadService.capture({
            workspaceId: params.workspaceId,
            contactId: contact.id,
            conversationId: params.conversationId,
            name:
                mappedName ||
                contact.customName ||
                contact.profileName ||
                contact.phone ||
                "Sin nombre",
            phone: contact.phone,
            email,
            interest: mappedInterest || params.flowName,
            fields: fields as unknown as Prisma.InputJsonValue,
            source: "GUIDED_FLOW"
        });
    }

    /**
     * El operador da por terminado el flujo de esta conversación. El run queda
     * completado y los mensajes siguientes vuelven a la atención manual/IA.
     */
    static async finishForConversation(
        workspaceId: string,
        conversationId: string
    ): Promise<boolean> {
        const run = await prisma.guidedFlowRun.findFirst({
            where: { workspaceId, conversationId, status: "ACTIVE" },
            include: { flow: { select: { name: true } } }
        });

        if (!run) return false;

        await prisma.guidedFlowRun.update({
            where: { conversationId },
            data: {
                status: "COMPLETED",
                currentStepId: run.currentStepId,
                pendingStepId: null
            }
        });

        await LogService.create({
            workspaceId,
            level: LogLevel.INFO,
            module: LogModule.MESSAGE,
            action: "GUIDED_FLOW_ENDED",
            message: `Se finalizó manualmente el flujo guiado «${run.flow.name}».`,
            payload: { conversationId, flowId: run.flowId }
        }).catch(() => undefined);

        return true;
    }

    /** Borra únicamente el estado de ejecución para permitir una nueva regla en el chat. */
    static async resetForConversation(
        workspaceId: string,
        conversationId: string
    ): Promise<boolean> {
        const run = await prisma.guidedFlowRun.findFirst({
            where: { workspaceId, conversationId },
            include: { flow: { select: { name: true } } }
        });

        if (!run) return false;

        await prisma.guidedFlowRun.delete({ where: { id: run.id } });
        await LogService.create({
            workspaceId,
            level: LogLevel.INFO,
            module: LogModule.MESSAGE,
            action: "GUIDED_FLOW_RESET",
            message: `Se reinició el estado del flujo guiado «${run.flow.name}» para esta conversación.`,
            payload: { conversationId, flowId: run.flowId }
        }).catch(() => undefined);

        return true;
    }

    private static async queueStep(
        conversationId: string,
        stepId: string
    ): Promise<boolean> {
        await prisma.guidedFlowRun.updateMany({
            where: { conversationId, status: "ACTIVE" },
            data: { pendingStepId: stepId, currentStepId: stepId }
        });

        return true;
    }

    /**
     * Envía el paso pendiente y avanza el run. Solo lo llama una persona desde
     * la bandeja, después de revisar el mensaje.
     */
    static async approvePending(
        workspaceId: string,
        conversationId: string
    ): Promise<boolean> {
        const run = await prisma.guidedFlowRun.findFirst({
            where: { workspaceId, conversationId, status: "ACTIVE" },
            include: { flow: true }
        });

        if (!run?.pendingStepId) return false;

        const parsed = guidedStepsSchema.safeParse(run.flow.steps);
        if (!parsed.success) {
            await this.complete(conversationId, run.currentStepId);
            return false;
        }

        const step = findStep(parsed.data, run.pendingStepId);
        if (!step) {
            await this.complete(conversationId, run.currentStepId);
            return false;
        }

        if (step.type === "question") {
            await this.sendQuestion(workspaceId, conversationId, step);
            await prisma.guidedFlowRun.update({
                where: { conversationId },
                data: { pendingStepId: null, currentStepId: step.id }
            });
            return true;
        }

        if (step.type === "message") {
            await MessageService.sendFlowReply({
                workspaceId,
                conversationId,
                body: step.text,
                buttons: null,
                list: null
            });
            await prisma.guidedFlowRun.update({
                where: { conversationId },
                data: { pendingStepId: null, currentStepId: step.next }
            });
            return this.sendFrom({
                workspaceId,
                conversationId,
                flowId: run.flowId,
                flowName: run.flow.name,
                steps: parsed.data,
                stepId: step.next
            });
        }

        if (step.type === "input" || step.type === "file") {
            await MessageService.sendFlowReply({
                workspaceId,
                conversationId,
                body: step.text,
                buttons: null,
                list: null
            });
            await prisma.guidedFlowRun.update({
                where: { conversationId },
                data: { pendingStepId: null, currentStepId: step.id }
            });
            return true;
        }

        const links = step.links
            .map((link) => `${link.label}: ${link.url}`)
            .join("\n");
        const body = [step.text, links].filter(Boolean).join("\n\n");

        await MessageService.sendFlowReply({
            workspaceId,
            conversationId,
            body,
            buttons: null,
            list: null
        });

        await prisma.guidedFlowRun.update({
            where: { conversationId },
            data: { status: "COMPLETED", pendingStepId: null, currentStepId: step.id }
        });

        await this.captureLead({
            workspaceId,
            conversationId,
            flowId: run.flowId,
            flowName: run.flow.name
        }).catch(() => undefined);

        return true;
    }

    private static async complete(conversationId: string, stepId: string) {
        await prisma.guidedFlowRun.updateMany({
            where: { conversationId },
            data: {
                status: "COMPLETED",
                currentStepId: stepId,
                pendingStepId: null
            }
        });
    }
}
