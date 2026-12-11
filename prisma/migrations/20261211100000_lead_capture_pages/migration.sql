CREATE TABLE "LeadCapturePage" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "whatsappNumberId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "services" JSONB NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LeadCapturePage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LeadCaptureLink" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "pageId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "inboundMessageId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "submittedAt" TIMESTAMP(3),
    "leadId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LeadCaptureLink_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "AiKeywordFlow" ADD COLUMN "leadCapturePageId" TEXT;

CREATE UNIQUE INDEX "LeadCapturePage_whatsappNumberId_key" ON "LeadCapturePage"("whatsappNumberId");
CREATE UNIQUE INDEX "LeadCapturePage_slug_key" ON "LeadCapturePage"("slug");
CREATE INDEX "LeadCapturePage_workspaceId_isActive_idx" ON "LeadCapturePage"("workspaceId", "isActive");
CREATE UNIQUE INDEX "LeadCaptureLink_inboundMessageId_key" ON "LeadCaptureLink"("inboundMessageId");
CREATE UNIQUE INDEX "LeadCaptureLink_tokenHash_key" ON "LeadCaptureLink"("tokenHash");
CREATE INDEX "LeadCaptureLink_workspaceId_expiresAt_idx" ON "LeadCaptureLink"("workspaceId", "expiresAt");
CREATE INDEX "AiKeywordFlow_leadCapturePageId_idx" ON "AiKeywordFlow"("leadCapturePageId");

ALTER TABLE "LeadCapturePage" ADD CONSTRAINT "LeadCapturePage_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeadCapturePage" ADD CONSTRAINT "LeadCapturePage_whatsappNumberId_fkey" FOREIGN KEY ("whatsappNumberId") REFERENCES "WhatsAppNumber"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeadCaptureLink" ADD CONSTRAINT "LeadCaptureLink_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeadCaptureLink" ADD CONSTRAINT "LeadCaptureLink_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "LeadCapturePage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeadCaptureLink" ADD CONSTRAINT "LeadCaptureLink_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AiKeywordFlow" ADD CONSTRAINT "AiKeywordFlow_leadCapturePageId_fkey" FOREIGN KEY ("leadCapturePageId") REFERENCES "LeadCapturePage"("id") ON DELETE SET NULL ON UPDATE CASCADE;
