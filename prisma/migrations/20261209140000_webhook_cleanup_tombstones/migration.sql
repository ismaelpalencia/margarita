ALTER TABLE "Workspace"
  ADD COLUMN "webhookProcessingPausedAt" TIMESTAMP(3),
  ADD COLUMN "webhookIgnoreMessagesBefore" TIMESTAMP(3);

CREATE TABLE "DeletedMessageReceipt" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "wamid" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DeletedMessageReceipt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DeletedMessageReceipt_workspaceId_wamid_key"
  ON "DeletedMessageReceipt"("workspaceId", "wamid");
CREATE INDEX "DeletedMessageReceipt_workspaceId_createdAt_idx"
  ON "DeletedMessageReceipt"("workspaceId", "createdAt");
ALTER TABLE "DeletedMessageReceipt"
  ADD CONSTRAINT "DeletedMessageReceipt_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ContactConsentLedger" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "phoneHash" TEXT NOT NULL,
  "optInAt" TIMESTAMP(3),
  "optInSource" TEXT,
  "optOutAt" TIMESTAMP(3),
  "optOutSource" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ContactConsentLedger_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ContactConsentLedger_workspaceId_phoneHash_key"
  ON "ContactConsentLedger"("workspaceId", "phoneHash");
CREATE INDEX "ContactConsentLedger_workspaceId_optOutAt_idx"
  ON "ContactConsentLedger"("workspaceId", "optOutAt");
ALTER TABLE "ContactConsentLedger"
  ADD CONSTRAINT "ContactConsentLedger_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
