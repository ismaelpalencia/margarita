ALTER TYPE "PlanSubscriptionStatus" ADD VALUE IF NOT EXISTS 'PENDING_SETUP';
ALTER TYPE "PlanSubscriptionStatus" ADD VALUE IF NOT EXISTS 'TRIALING';

ALTER TABLE "WorkspaceSubscription"
  ADD COLUMN "trialStartedAt" TIMESTAMP(3),
  ADD COLUMN "trialEndsAt" TIMESTAMP(3),
  ADD COLUMN "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "pendingPlan" "ProductPlan",
  ADD COLUMN "pendingPlanEffectiveAt" TIMESTAMP(3),
  ADD COLUMN "billingProvider" TEXT,
  ADD COLUMN "billingCustomerId" TEXT,
  ADD COLUMN "billingSubscriptionId" TEXT,
  ADD COLUMN "aiBudgetLimitMxnCents" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "templateMessagesLimit" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "campaignRecipientsLimit" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "ragEnabled" BOOLEAN NOT NULL DEFAULT false;

UPDATE "WorkspaceSubscription"
SET
  "maxUsers" = CASE "plan" WHEN 'AUTOSERVICIO' THEN 2 WHEN 'NEGOCIO' THEN 6 ELSE 16 END,
  "maxNumbers" = CASE "plan" WHEN 'AUTOSERVICIO' THEN 1 WHEN 'NEGOCIO' THEN 1 ELSE 5 END,
  "aiRepliesLimit" = CASE "plan" WHEN 'AUTOSERVICIO' THEN 300 WHEN 'NEGOCIO' THEN 2000 ELSE 8000 END,
  "aiBudgetLimitMxnCents" = CASE "plan" WHEN 'AUTOSERVICIO' THEN 4990 WHEN 'NEGOCIO' THEN 19900 ELSE 49000 END,
  "templateMessagesLimit" = CASE "plan" WHEN 'AUTOSERVICIO' THEN 200 WHEN 'NEGOCIO' THEN 1000 ELSE 5000 END,
  "campaignRecipientsLimit" = CASE "plan" WHEN 'AUTOSERVICIO' THEN 0 WHEN 'NEGOCIO' THEN 1000 ELSE 5000 END,
  "callMinutesLimit" = CASE "plan" WHEN 'AUTOSERVICIO' THEN 0 WHEN 'NEGOCIO' THEN 100 ELSE 500 END,
  "campaignsEnabled" = CASE WHEN "plan" = 'AUTOSERVICIO' THEN false ELSE true END,
  "callsEnabled" = CASE WHEN "plan" = 'AUTOSERVICIO' THEN false ELSE true END,
  "advancedReportsEnabled" = CASE WHEN "plan" = 'PRO' THEN true ELSE false END,
  "ragEnabled" = false;

CREATE TABLE "PlanUsageMonthly" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "year" INTEGER NOT NULL,
  "month" INTEGER NOT NULL,
  "templateMessageCount" INTEGER NOT NULL DEFAULT 0,
  "campaignRecipientCount" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PlanUsageMonthly_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PlanUsageMonthly_workspaceId_year_month_key"
  ON "PlanUsageMonthly"("workspaceId", "year", "month");
CREATE INDEX "PlanUsageMonthly_workspaceId_year_month_idx"
  ON "PlanUsageMonthly"("workspaceId", "year", "month");
ALTER TABLE "PlanUsageMonthly" ADD CONSTRAINT "PlanUsageMonthly_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "WorkspaceSubscription"("workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "BillingWebhookEvent" (
  "id" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "providerEventId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "workspaceId" TEXT,
  "processedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BillingWebhookEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "BillingWebhookEvent_provider_providerEventId_key"
  ON "BillingWebhookEvent"("provider", "providerEventId");
CREATE INDEX "BillingWebhookEvent_workspaceId_createdAt_idx"
  ON "BillingWebhookEvent"("workspaceId", "createdAt");

ALTER TYPE "PlanActivationSource" ADD VALUE IF NOT EXISTS 'STRIPE_BILLING';
ALTER TABLE "WorkspaceSubscription"
  ADD COLUMN "trialCheckoutKey" TEXT,
  ADD COLUMN "billingCheckoutPlan" "ProductPlan";
