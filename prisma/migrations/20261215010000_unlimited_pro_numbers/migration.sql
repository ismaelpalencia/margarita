-- Plan PRO no longer caps the number of connected WhatsApp phone numbers.
UPDATE "WorkspaceSubscription"
SET "maxNumbers" = 2147483647
WHERE "plan" = 'PRO';
