-- Cada plantilla existente debe poder vincularse a la WABA que ya pertenece
-- a su workspace. Fallar con un mensaje explícito es preferible a inventar
-- una asociación o dejar filas sin dueño.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "Template" AS template
    LEFT JOIN "WhatsAppAccount" AS account
      ON account."workspaceId" = template."workspaceId"
    WHERE account."id" IS NULL
  ) THEN
    RAISE EXCEPTION 'No se puede completar multi-WABA: hay plantillas sin una cuenta WhatsApp asociada en su workspace.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "WhatsAppAccount"
    GROUP BY "businessAccountId"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'No se puede completar multi-WABA: una misma WABA está asociada a más de un workspace.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "QuickReply" AS quick_reply
    LEFT JOIN "WhatsAppAccount" AS account
      ON account."workspaceId" = quick_reply."workspaceId"
    WHERE quick_reply."type" = 'FLOW'
      AND account."id" IS NULL
  ) THEN
    RAISE EXCEPTION 'No se puede completar multi-WABA: hay respuestas rápidas Flow sin una WABA asociada en su workspace.';
  END IF;
END $$;

-- Permite varias WABA por workspace y evita vincular una misma WABA a
-- workspaces distintos dentro de la instalación.
DROP INDEX "WhatsAppAccount_workspaceId_key";
CREATE UNIQUE INDEX "WhatsAppAccount_businessAccountId_key"
  ON "WhatsAppAccount"("businessAccountId");
CREATE INDEX "WhatsAppAccount_workspaceId_idx"
  ON "WhatsAppAccount"("workspaceId");
ALTER TABLE "WhatsAppAccount"
  ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "WhatsAppAccount"
  ADD COLUMN "displayName" TEXT;
UPDATE "WhatsAppAccount"
SET "displayName" = "businessAccountId"
WHERE "displayName" IS NULL;
ALTER TABLE "WhatsAppAccount"
  ALTER COLUMN "displayName" SET NOT NULL;

-- El workspace actual determina inequívocamente la única WABA existente.
ALTER TABLE "Template"
  ADD COLUMN "whatsappAccountId" TEXT;
UPDATE "Template" AS template
SET "whatsappAccountId" = account."id"
FROM "WhatsAppAccount" AS account
WHERE account."workspaceId" = template."workspaceId";
DROP INDEX "Template_workspaceId_name_language_key";
CREATE UNIQUE INDEX "Template_whatsappAccountId_name_language_key"
  ON "Template"("whatsappAccountId", "name", "language");
CREATE INDEX "Template_whatsappAccountId_idx"
  ON "Template"("whatsappAccountId");

ALTER TABLE "Template"
  ADD CONSTRAINT "Template_whatsappAccountId_fkey"
  FOREIGN KEY ("whatsappAccountId")
  REFERENCES "WhatsAppAccount"("id")
  ON DELETE SET NULL
  ON UPDATE CASCADE;

-- Las respuestas rápidas de texto siguen compartidas en el workspace. Las
-- de tipo Flow se vinculan a la WABA que hoy tiene configurada ese workspace.
ALTER TABLE "QuickReply"
  ADD COLUMN "whatsappAccountId" TEXT;
UPDATE "QuickReply" AS quick_reply
SET "whatsappAccountId" = account."id"
FROM "WhatsAppAccount" AS account
WHERE quick_reply."type" = 'FLOW'
  AND account."workspaceId" = quick_reply."workspaceId";
CREATE INDEX "QuickReply_whatsappAccountId_idx"
  ON "QuickReply"("whatsappAccountId");
ALTER TABLE "QuickReply"
  ADD CONSTRAINT "QuickReply_whatsappAccountId_fkey"
  FOREIGN KEY ("whatsappAccountId")
  REFERENCES "WhatsAppAccount"("id")
  ON DELETE SET NULL
  ON UPDATE CASCADE;
