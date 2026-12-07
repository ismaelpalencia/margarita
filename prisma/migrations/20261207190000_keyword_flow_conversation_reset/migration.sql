ALTER TABLE "Conversation"
ADD COLUMN "keywordFlowResetAt" TIMESTAMP(3);

ALTER TABLE "Message"
ADD COLUMN "webhookReceivedAt" TIMESTAMP(3);
