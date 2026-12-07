import { createHash, randomUUID } from "node:crypto";

import { prisma } from "../../config/prisma";
import { appConfig } from "../../config/app.config";
import { encryptSecret } from "../../utils/crypto";
import {
    EmbeddingsProviderError,
    OpenAiCompatibleEmbeddingsProvider
} from "./embeddings.provider";

const CHUNK_CHARS = 1000;
const CHUNK_OVERLAP_CHARS = 120;
const MAX_DOCUMENT_CHARS = 500_000;
const MAX_DOCUMENT_CHUNKS = 500;
const EMBEDDING_BATCH_SIZE = 16;
const STALE_JOB_MS = 60 * 60 * 1000;

export type IngestTextDocumentInput = {
    workspaceId: string;
    title: string;
    originalFilename: string;
    text: string;
    isShared: boolean;
    phoneNumberIds?: string[];
};

export type IngestTextDocumentResult = {
    documentId: string;
    chunks: number;
    reused: boolean;
    queued: boolean;
};

/** Divide texto por bloques y conserva un solapamiento corto entre trozos. */
export function chunkRagText(text: string): string[] {
    const normalized = text
        .replace(/\u0000/g, " ")
        .replace(/\r\n?/g, "\n")
        .replace(/[\t ]+/g, " ")
        .replace(/\n{3,}/g, "\n\n")
        .trim();

    if (!normalized || normalized.length > MAX_DOCUMENT_CHARS) {
        throw new Error("El documento está vacío o supera el tamaño permitido.");
    }

    const chunks: string[] = [];
    let start = 0;

    while (start < normalized.length) {
        let end = Math.min(start + CHUNK_CHARS, normalized.length);

        if (end < normalized.length) {
            const boundary = normalized.lastIndexOf("\n", end);
            if (boundary > start + Math.floor(CHUNK_CHARS * 0.6)) {
                end = boundary;
            }
        }

        const chunk = normalized.slice(start, end).trim();
        if (chunk) chunks.push(chunk);
        if (chunks.length > MAX_DOCUMENT_CHUNKS) {
            throw new Error("El documento genera demasiados fragmentos.");
        }
        if (end >= normalized.length) break;
        start = Math.max(end - CHUNK_OVERLAP_CHARS, start + 1);
    }

    return chunks;
}

function cleanLabel(value: string, maxLength: number): string {
    return value
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, maxLength);
}

function assertEnabled() {
    if (!appConfig.ai.rag.enabled || !appConfig.ai.rag.embeddings.enabled) {
        throw new Error("La indexación documental está desactivada.");
    }
    if (!OpenAiCompatibleEmbeddingsProvider.isConfigured()) {
        throw new Error("El proveedor de embeddings no está configurado correctamente.");
    }
}

/**
 * Encola texto de una fuente documental. El texto original se cifra mediante
 * el middleware Prisma y solo se conserva hasta completar la indexación.
 */
export class RagIngestionService {
    static async retry(workspaceId: string, documentId: string): Promise<boolean> {
        assertEnabled();
        const document = await prisma.ragDocument.findFirst({
            where: { id: documentId, workspaceId },
            select: { status: true, sourceText: true }
        });
        if (!document) throw new Error("DOCUMENT_NOT_FOUND");
        if (document.status !== "FAILED" || !document.sourceText) {
            throw new Error("DOCUMENT_NOT_RETRYABLE");
        }
        const updated = await prisma.ragDocument.updateMany({
            where: { id: documentId, workspaceId, status: "FAILED" },
            data: { status: "PENDING", errorCode: null }
        });
        return updated.count === 1;
    }

    static async enqueueText(
        input: IngestTextDocumentInput
    ): Promise<IngestTextDocumentResult> {
        assertEnabled();

        const title = cleanLabel(input.title, 160);
        const originalFilename = cleanLabel(input.originalFilename, 180);
        const requestedPhoneIds = [...new Set(input.phoneNumberIds ?? [])];
        const chunks = chunkRagText(input.text);

        if (!title || !originalFilename) {
            throw new Error("El título y el nombre del archivo son obligatorios.");
        }
        if (input.isShared === (requestedPhoneIds.length > 0)) {
            throw new Error(
                "Define el documento como compartido o asígnalo a números concretos, no ambas opciones."
            );
        }
        if (requestedPhoneIds.length > 0) {
            const numbers = await prisma.whatsAppNumber.findMany({
                where: {
                    id: { in: requestedPhoneIds },
                    isActive: true,
                    whatsappAccount: {
                        isActive: true,
                        workspaceId: input.workspaceId
                    }
                },
                select: { id: true }
            });
            if (numbers.length !== requestedPhoneIds.length) {
                throw new Error(
                    "Uno o más números no pertenecen a este negocio o están inactivos."
                );
            }
        }

        const checksum = createHash("sha256")
            .update(chunks.join("\n"))
            .digest("hex");
        const existing = await prisma.ragDocument.findUnique({
            where: {
                workspaceId_checksum: {
                    workspaceId: input.workspaceId,
                    checksum
                }
            },
            select: { id: true, status: true, totalChunks: true, embeddingModel: true }
        });

        if (existing?.status === "PROCESSING" || existing?.status === "PENDING") {
            throw new Error("Este documento ya está pendiente o en proceso.");
        }

        const documentId = existing?.id ?? randomUUID();
        if (
            existing?.status === "READY" &&
            existing.embeddingModel === OpenAiCompatibleEmbeddingsProvider.model()
        ) {
            await prisma.ragDocument.update({
                where: { id: documentId },
                data: {
                    title,
                    originalFilename,
                    isShared: input.isShared,
                    phoneNumberIds: requestedPhoneIds
                }
            });
            return {
                documentId,
                chunks: existing.totalChunks,
                reused: true,
                queued: false
            };
        }
        const data = {
            title,
            originalFilename,
            sourceText: input.text,
            status: "PENDING" as const,
            errorCode: null,
            embeddingModel: null,
            isShared: input.isShared,
            phoneNumberIds: requestedPhoneIds
        };

        if (existing) {
            await prisma.ragDocument.update({ where: { id: documentId }, data });
        } else {
            await prisma.ragDocument.create({
                data: {
                    ...data,
                    id: documentId,
                    workspaceId: input.workspaceId,
                    checksum
                }
            });
        }

        return {
            documentId,
            chunks: chunks.length,
            reused: Boolean(existing),
            queued: true
        };
    }

    /** Procesa como máximo un trabajo; varias instancias compiten por estado PENDING de forma atómica. */
    static async processNext(): Promise<boolean> {
        if (!appConfig.ai.rag.enabled || !appConfig.ai.rag.embeddings.enabled) {
            return false;
        }

        const cutoff = new Date(Date.now() - STALE_JOB_MS);
        const candidate = await prisma.ragDocument.findFirst({
            where: {
                OR: [
                    { status: "PENDING" },
                    { status: "PROCESSING", updatedAt: { lt: cutoff } }
                ]
            },
            orderBy: { createdAt: "asc" },
            select: { id: true }
        });

        if (!candidate) return false;
        const claimed = await prisma.ragDocument.updateMany({
            where: {
                id: candidate.id,
                OR: [
                    { status: "PENDING" },
                    { status: "PROCESSING", updatedAt: { lt: cutoff } }
                ]
            },
            data: { status: "PROCESSING" }
        });
        if (!claimed.count) return false;

        const document = await prisma.ragDocument.findUnique({
            where: { id: candidate.id },
            select: { id: true, sourceText: true }
        });
        if (!document?.sourceText) {
            await prisma.ragDocument.update({
                where: { id: candidate.id },
                data: { status: "FAILED", errorCode: "SOURCE_TEXT_MISSING" }
            });
            return true;
        }

        try {
            const chunks = chunkRagText(document.sourceText);
            const vectors: number[][] = [];
            for (let offset = 0; offset < chunks.length; offset += EMBEDDING_BATCH_SIZE) {
                vectors.push(
                    ...await OpenAiCompatibleEmbeddingsProvider.embed(
                        chunks.slice(offset, offset + EMBEDDING_BATCH_SIZE)
                    )
                );
            }

            await prisma.$transaction(async (tx) => {
                await tx.ragChunk.deleteMany({ where: { documentId: document.id } });

                for (let position = 0; position < chunks.length; position += 1) {
                    const id = randomUUID();
                    const encryptedContent = encryptSecret(chunks[position]);
                    const vector = `[${vectors[position].join(",")}]`;
                    await tx.$executeRaw`
                        INSERT INTO "RagChunk"
                            ("id", "documentId", "position", "content", "embedding", "sourceRef")
                        VALUES
                            (${id}, ${document.id}, ${position}, ${encryptedContent}, ${vector}::vector, ${`segmento:${position + 1}`})
                    `;
                }

                await tx.ragDocument.update({
                    where: { id: document.id },
                    data: {
                        status: "READY",
                        totalChunks: chunks.length,
                        embeddingModel: OpenAiCompatibleEmbeddingsProvider.model(),
                        sourceText: null,
                        errorCode: null
                    }
                });
            });
        } catch (error) {
            await prisma.ragDocument.update({
                where: { id: document.id },
                data: {
                    status: "FAILED",
                    errorCode:
                        error instanceof EmbeddingsProviderError
                            ? "EMBEDDING_PROVIDER_FAILED"
                            : "INDEXING_FAILED"
                }
            });
        }

        return true;
    }
}
