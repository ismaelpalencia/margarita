import { Request, Response } from "express";

import { AiAutoReplyService } from "../services/ai/auto-reply.service";
import { ConversationService } from "../services/conversation.service";
import { GuidedFlowService } from "../services/guided-flow.service";
import { getRequiredParam } from "../utils/request";

export class GuidedFlowConversationController {
    static approve(basePath: "/admin/conversations" | "/agent/conversations") {
        return async (req: Request, res: Response) => {
            const conversationId = getRequiredParam(req, "id");

            try {
                const sent = await GuidedFlowService.approvePending(
                    req.user!.workspaceId,
                    conversationId
                );

                return res.redirect(
                    `${basePath}/${conversationId}?success=${sent ? "guided_flow_sent" : "guided_flow_none"}`
                );
            } catch {
                return res.redirect(
                    `${basePath}/${conversationId}?error=guided_flow_approve`
                );
            }
        };
    }

    static finish(basePath: "/admin/conversations" | "/agent/conversations") {
        return async (req: Request, res: Response) => {
            const conversationId = getRequiredParam(req, "id");

            try {
                const ended = await GuidedFlowService.finishForConversation(
                    req.user!.workspaceId,
                    conversationId
                );

                if (ended) {
                    await AiAutoReplyService.pauseForHuman({
                        workspaceId: req.user!.workspaceId,
                        conversationId,
                        userId: req.user!.id,
                        reason: "MANUAL"
                    });
                }

                return res.redirect(
                    `${basePath}/${conversationId}?success=${ended ? "guided_flow_ended" : "guided_flow_none"}`
                );
            } catch {
                return res.redirect(
                    `${basePath}/${conversationId}?error=guided_flow_end`
                );
            }
        };
    }

    static reset(basePath: "/admin/conversations" | "/agent/conversations") {
        return async (req: Request, res: Response) => {
            const conversationId = getRequiredParam(req, "id");

            try {
                if (req.user!.role === "AGENT") {
                    await ConversationService.getConversationForAgent(
                        req.user!.workspaceId,
                        req.user!.id,
                        conversationId
                    );
                } else {
                    await ConversationService.getConversationForAdmin(
                        req.user!.workspaceId,
                        conversationId
                    );
                }

                const reset = await GuidedFlowService.resetForConversation(
                    req.user!.workspaceId,
                    conversationId
                );

                return res.redirect(
                    `${basePath}/${conversationId}?success=${reset ? "guided_flow_reset" : "guided_flow_none"}`
                );
            } catch {
                return res.redirect(
                    `${basePath}/${conversationId}?error=guided_flow_reset`
                );
            }
        };
    }
}
