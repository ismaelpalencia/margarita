ALTER TABLE "WebhookEvent"
  ADD COLUMN "businessAccountId" TEXT,
  ADD COLUMN "phoneNumberIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "dedupeKey" TEXT;

CREATE UNIQUE INDEX "WebhookEvent_dedupeKey_key"
  ON "WebhookEvent"("dedupeKey");

CREATE INDEX "WebhookEvent_businessAccountId_idx"
  ON "WebhookEvent"("businessAccountId");
