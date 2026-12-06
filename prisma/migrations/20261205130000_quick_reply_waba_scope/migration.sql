-- Existing replies keep their current shared/account visibility.
ALTER TABLE "QuickReply" ADD COLUMN "scopeKey" TEXT NOT NULL DEFAULT 'SHARED';

UPDATE "QuickReply"
SET "scopeKey" = "whatsappAccountId"
WHERE "whatsappAccountId" IS NOT NULL;

DROP INDEX "QuickReply_workspaceId_title_key";

CREATE UNIQUE INDEX "QuickReply_workspaceId_scopeKey_title_key"
ON "QuickReply"("workspaceId", "scopeKey", "title");
