CREATE TYPE "MediaScanStatus" AS ENUM ('NOT_REQUIRED', 'PENDING', 'CLEAN', 'BLOCKED', 'ERROR');

ALTER TABLE "Message"
ADD COLUMN "mediaScanStatus" "MediaScanStatus" NOT NULL DEFAULT 'NOT_REQUIRED',
ADD COLUMN "mediaScannedAt" TIMESTAMP(3),
ADD COLUMN "mediaScanError" TEXT,
ADD COLUMN "mediaSha256" TEXT;

UPDATE "Message"
SET "mediaScanStatus" = 'PENDING'
WHERE "mediaId" IS NOT NULL OR "mediaPath" IS NOT NULL;
