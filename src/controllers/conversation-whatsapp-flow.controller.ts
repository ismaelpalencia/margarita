import { Request, Response } from "express";
import { ConversationService } from "../services/conversation.service";
import { MessageService } from "../services/message.service";
import { WhatsAppCloudOperationsService } from "../services/whatsapp-cloud-operations.service";
import { getRequiredParam } from "../utils/request";
import { sendWhatsAppFlowMessageSchema } from "../validations/whatsapp-flow-message.validation";

async function authorizeConversation(req: Request) {
    const id = getRequiredParam(req, "id");
    return req.user!.role === "AGENT"
        ? ConversationService.getConversationForAgent(req.user!.workspaceId, req.user!.id, id)
        : ConversationService.getConversationForAdmin(req.user!.workspaceId, id);
}

export class ConversationWhatsAppFlowController {
    static async list(req: Request, res: Response) {
        try {
            const conversation = await authorizeConversation(req);
            if (conversation.status !== "OPEN" || conversation.contact.optOutAt || conversation.whatsappBlockedAt) {
                return res.status(409).json({ error: "Este chat no puede recibir un Flow en su estado actual." });
            }
            return res.json({ flows: await WhatsAppCloudOperationsService.listPublishedFlowsForConversation(req.user!.workspaceId, conversation.id) });
        } catch (error) {
            const message = error instanceof Error ? error.message : "No se pudieron consultar los Flows.";
            return res.status(message === "Conversación no encontrada." ? 404 : 502).json({ error: message });
        }
    }

    static async send(req: Request, res: Response) {
        const parsed = sendWhatsAppFlowMessageSchema.safeParse(req.body);
        if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Revisa los datos del Flow." });
        try {
            await MessageService.sendWhatsAppFlowMessage({
                workspaceId: req.user!.workspaceId,
                conversationId: getRequiredParam(req, "id"),
                userId: req.user!.id,
                role: req.user!.role,
                input: parsed.data
            });
            return res.json({ ok: true });
        } catch (error) {
            const message = error instanceof Error ? error.message : "No se pudo enviar el Flow.";
            const status = message.includes("no encontrada") ? 404 : 400;
            return res.status(status).json({ error: message });
        }
    }
}
