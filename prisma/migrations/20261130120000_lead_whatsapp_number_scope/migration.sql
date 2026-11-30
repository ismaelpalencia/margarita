ALTER TABLE "Lead"
ADD COLUMN "whatsappNumberId" TEXT;

UPDATE "Lead" AS lead
SET "whatsappNumberId" = conversation."whatsappNumberId"
FROM "Conversation" AS conversation
WHERE lead."conversationId" = conversation."id"
  AND lead."workspaceId" = conversation."workspaceId"
  AND lead."whatsappNumberId" IS NULL;

WITH single_number_contacts AS (
  SELECT contact."id" AS "contactId", MIN(conversation."whatsappNumberId") AS "whatsappNumberId"
  FROM "Contact" AS contact
  JOIN "Conversation" AS conversation
    ON conversation."contactId" = contact."id"
   AND conversation."workspaceId" = contact."workspaceId"
  GROUP BY contact."id"
  HAVING COUNT(DISTINCT conversation."whatsappNumberId") = 1
)
UPDATE "Lead" AS lead
SET "whatsappNumberId" = single_number_contacts."whatsappNumberId"
FROM single_number_contacts
WHERE lead."contactId" = single_number_contacts."contactId"
  AND lead."whatsappNumberId" IS NULL;

CREATE INDEX "Lead_whatsappNumberId_createdAt_idx"
ON "Lead"("whatsappNumberId", "createdAt");

ALTER TABLE "Lead"
ADD CONSTRAINT "Lead_whatsappNumberId_fkey"
FOREIGN KEY ("whatsappNumberId") REFERENCES "WhatsAppNumber"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
