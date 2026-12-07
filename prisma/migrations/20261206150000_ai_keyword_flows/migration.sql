CREATE TABLE "AiKeywordFlow" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "whatsappNumberId" TEXT NOT NULL,
    "whatsappAccountId" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "normalizedTrigger" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "flowId" TEXT NOT NULL,
    "flowName" TEXT NOT NULL,
    "flowCta" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AiKeywordFlow_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AiKeywordFlow_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AiKeywordFlow_whatsappNumberId_fkey" FOREIGN KEY ("whatsappNumberId") REFERENCES "WhatsAppNumber"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AiKeywordFlow_whatsappAccountId_fkey" FOREIGN KEY ("whatsappAccountId") REFERENCES "WhatsAppAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "AiKeywordFlow_whatsappNumberId_normalizedTrigger_key" ON "AiKeywordFlow"("whatsappNumberId", "normalizedTrigger");
CREATE INDEX "AiKeywordFlow_workspaceId_whatsappNumberId_isActive_idx" ON "AiKeywordFlow"("workspaceId", "whatsappNumberId", "isActive");
CREATE INDEX "AiKeywordFlow_whatsappAccountId_idx" ON "AiKeywordFlow"("whatsappAccountId");
