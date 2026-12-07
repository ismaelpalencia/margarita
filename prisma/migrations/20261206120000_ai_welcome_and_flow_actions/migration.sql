ALTER TABLE "Message" ADD COLUMN "aiWelcomeInboundMessageId" TEXT;

CREATE TABLE "AiWelcomeFlow" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "whatsappNumberId" TEXT NOT NULL,
    "whatsappAccountId" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "triggerKeywords" TEXT[] NOT NULL DEFAULT ARRAY['hola', 'buenas', 'buenos días', 'buenos dias', 'buenas tardes', 'buenas noches']::TEXT[],
    "flowId" TEXT NOT NULL,
    "flowName" TEXT NOT NULL,
    "flowCta" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AiWelcomeFlow_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AiWelcomeFlow_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AiWelcomeFlow_whatsappNumberId_fkey" FOREIGN KEY ("whatsappNumberId") REFERENCES "WhatsAppNumber"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AiWelcomeFlow_whatsappAccountId_fkey" FOREIGN KEY ("whatsappAccountId") REFERENCES "WhatsAppAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "AiKnowledgeFlow" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "knowledgeEntryId" TEXT NOT NULL,
    "whatsappAccountId" TEXT NOT NULL,
    "flowId" TEXT NOT NULL,
    "flowName" TEXT NOT NULL,
    "flowCta" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AiKnowledgeFlow_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AiKnowledgeFlow_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AiKnowledgeFlow_knowledgeEntryId_fkey" FOREIGN KEY ("knowledgeEntryId") REFERENCES "KnowledgeEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AiKnowledgeFlow_whatsappAccountId_fkey" FOREIGN KEY ("whatsappAccountId") REFERENCES "WhatsAppAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "Message_aiWelcomeInboundMessageId_key" ON "Message"("aiWelcomeInboundMessageId");
CREATE UNIQUE INDEX "AiWelcomeFlow_whatsappNumberId_key" ON "AiWelcomeFlow"("whatsappNumberId");
CREATE INDEX "AiWelcomeFlow_workspaceId_isActive_idx" ON "AiWelcomeFlow"("workspaceId", "isActive");
CREATE INDEX "AiWelcomeFlow_whatsappAccountId_idx" ON "AiWelcomeFlow"("whatsappAccountId");
CREATE UNIQUE INDEX "AiKnowledgeFlow_knowledgeEntryId_whatsappAccountId_key" ON "AiKnowledgeFlow"("knowledgeEntryId", "whatsappAccountId");
CREATE INDEX "AiKnowledgeFlow_workspaceId_whatsappAccountId_idx" ON "AiKnowledgeFlow"("workspaceId", "whatsappAccountId");

ALTER TABLE "AiSuggestion" ADD COLUMN "whatsappFlowId" TEXT;
ALTER TABLE "AiSuggestion" ADD COLUMN "whatsappFlowName" TEXT;
ALTER TABLE "AiSuggestion" ADD COLUMN "whatsappFlowCta" TEXT;
