CREATE TYPE "ProductPlan" AS ENUM ('AUTOSERVICIO', 'NEGOCIO', 'PRO');
CREATE TYPE "PlanSubscriptionStatus" AS ENUM ('PENDING_PAYMENT', 'ACTIVE', 'GRACE_PERIOD', 'SUSPENDED', 'CANCELLED');
CREATE TYPE "PlanActivationSource" AS ENUM ('MANUAL_TRANSFER', 'INITIAL_OWNER');

CREATE TABLE "WorkspaceSubscription" (
  "workspaceId" TEXT NOT NULL,
  "plan" "ProductPlan" NOT NULL DEFAULT 'AUTOSERVICIO',
  "status" "PlanSubscriptionStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
  "activationSource" "PlanActivationSource" NOT NULL DEFAULT 'MANUAL_TRANSFER',
  "periodStartedAt" TIMESTAMP(3),
  "periodEndsAt" TIMESTAMP(3),
  "graceEndsAt" TIMESTAMP(3),
  "maxUsers" INTEGER NOT NULL DEFAULT 2,
  "maxNumbers" INTEGER NOT NULL DEFAULT 1,
  "aiRepliesLimit" INTEGER NOT NULL DEFAULT 0,
  "callMinutesLimit" INTEGER NOT NULL DEFAULT 0,
  "campaignsEnabled" BOOLEAN NOT NULL DEFAULT false,
  "callsEnabled" BOOLEAN NOT NULL DEFAULT false,
  "advancedReportsEnabled" BOOLEAN NOT NULL DEFAULT false,
  "internalNote" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WorkspaceSubscription_pkey" PRIMARY KEY ("workspaceId"),
  CONSTRAINT "WorkspaceSubscription_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "ManualPlanPayment" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "amountMxnCents" INTEGER NOT NULL,
  "reference" TEXT NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "periodStartsAt" TIMESTAMP(3) NOT NULL,
  "periodEndsAt" TIMESTAMP(3) NOT NULL,
  "recordedBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ManualPlanPayment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ManualPlanPayment_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "WorkspaceSubscription"("workspaceId") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ManualPlanPayment_workspaceId_reference_key" ON "ManualPlanPayment"("workspaceId", "reference");
CREATE INDEX "ManualPlanPayment_workspaceId_receivedAt_idx" ON "ManualPlanPayment"("workspaceId", "receivedAt");

-- La instalación existente conserva continuidad y se administra como un cliente Pro.
INSERT INTO "WorkspaceSubscription" (
  "workspaceId", "plan", "status", "activationSource", "periodStartedAt", "periodEndsAt",
  "maxUsers", "maxNumbers", "aiRepliesLimit", "callMinutesLimit", "campaignsEnabled", "callsEnabled",
  "advancedReportsEnabled", "updatedAt"
)
SELECT "id", 'PRO', 'ACTIVE', 'INITIAL_OWNER', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL '1 month',
       16, 5, 2000, 0, true, true, true, CURRENT_TIMESTAMP
FROM "Workspace";
