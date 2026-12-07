import { Request, Response } from "express";

import { ConversationService } from "../services/conversation.service";
import { ConversationAutomationService } from "../services/conversation-automation.service";
import { getRequiredParam } from "../utils/request";

export class ConversationAutomationController {
    static async resetKeywordRules(req: Request, res: Response) {
        const conversationId = getRequiredParam(req, "id");
        const redirectTo = `/admin/conversations/${conversationId}`;

        try {
            await ConversationService.getConversationForAdmin(req.user!.workspaceId, conversationId);
            const reset = await ConversationAutomationService.resetKeywordRules(
                req.user!.workspaceId,
                conversationId
            );
            return res.redirect(`${redirectTo}?success=${reset ? "keyword_rules_reset" : "keyword_rules_none"}`);
        } catch {
            return res.redirect(`${redirectTo}?error=keyword_rules_reset`);
        }
    }
}
