CREATE EXTENSION IF NOT EXISTS vector;

CREATE TYPE "RagDocumentStatus" AS ENUM ('PENDING', 'PROCESSING', 'READY', 'FAILED');

CREATE TABLE "RagDocument" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "originalFilename" TEXT NOT NULL,
  "checksum" TEXT NOT NULL,
  "status" "RagDocumentStatus" NOT NULL DEFAULT 'PENDING',
  "phoneNumberIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "isShared" BOOLEAN NOT NULL DEFAULT false,
  "totalChunks" INTEGER NOT NULL DEFAULT 0,
  "errorCode" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RagDocument_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RagDocument_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "RagChunk" (
  "id" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  "content" TEXT NOT NULL,
  "embedding" vector(1536) NOT NULL,
  "sourceRef" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RagChunk_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RagChunk_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "RagDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "RagDocument_workspaceId_checksum_key" ON "RagDocument"("workspaceId", "checksum");
CREATE INDEX "RagDocument_workspaceId_status_idx" ON "RagDocument"("workspaceId", "status");
CREATE UNIQUE INDEX "RagChunk_documentId_position_key" ON "RagChunk"("documentId", "position");
CREATE INDEX "RagChunk_documentId_idx" ON "RagChunk"("documentId");
CREATE INDEX "RagDocument_phoneNumberIds_gin_idx" ON "RagDocument" USING GIN ("phoneNumberIds");
CREATE INDEX "RagChunk_embedding_cosine_idx" ON "RagChunk" USING hnsw ("embedding" vector_cosine_ops);

ALTER TABLE "RagDocument" ADD COLUMN "sourceText" TEXT;
ALTER TABLE "RagDocument" ADD COLUMN "embeddingModel" TEXT;
ALTER TABLE "WhatsAppNumber" ADD COLUMN "ragEnabled" BOOLEAN NOT NULL DEFAULT false;
