import { prisma } from "../../config/prisma";
import { appConfig } from "../../config/app.config";
import { safeDecryptSecret } from "../../utils/crypto";
import { OpenAiCompatibleEmbeddingsProvider } from "./embeddings.provider";

export type RagEvidence = {
    question: string;
    answer: string;
    similarity: number;
};

type RagSearchRow = {
    title: string;
    content: string;
    sourceRef: string | null;
    distance: number | string;
};

/** Recuperación semántica aislada por instalación, workspace y números autorizados. */
export class RagRetrievalService {
    static async search(params: {
        workspaceId: string;
        phoneNumberId: string;
        query: string;
        limit?: number;
    }): Promise<RagEvidence[]> {
        if (
            !appConfig.ai.rag.enabled ||
            !OpenAiCompatibleEmbeddingsProvider.isConfigured() ||
            !params.query.trim()
        ) {
            return [];
        }

        const inScope = await prisma.ragDocument.count({
            where: {
                workspaceId: params.workspaceId,
                status: "READY",
                embeddingModel: OpenAiCompatibleEmbeddingsProvider.model(),
                OR: [
                    { isShared: true },
                    { phoneNumberIds: { has: params.phoneNumberId } }
                ]
            }
        });
        if (inScope === 0) return [];

        const [embedding] = await OpenAiCompatibleEmbeddingsProvider.embed([
            params.query.trim().slice(0, appConfig.ai.rag.embeddings.maxInputChars)
        ]);
        const vector = `[${embedding.join(",")}]`;
        const limit = Math.max(1, Math.min(params.limit ?? 3, 6));
        const rows = await prisma.$queryRaw<RagSearchRow[]>`
            SELECT d."title", c."content", c."sourceRef",
                   c."embedding" <=> ${vector}::vector AS "distance"
            FROM "RagChunk" c
            INNER JOIN "RagDocument" d ON d."id" = c."documentId"
            WHERE d."workspaceId" = ${params.workspaceId}
              AND d."status" = 'READY'
              AND d."embeddingModel" = ${OpenAiCompatibleEmbeddingsProvider.model()}
              AND (d."isShared" = true OR d."phoneNumberIds" @> ARRAY[${params.phoneNumberId}]::text[])
            ORDER BY c."embedding" <=> ${vector}::vector
            LIMIT ${limit}
        `;

        return rows
            .map((row) => {
                const distance = Number(row.distance);
                return {
                    question: `Documento: ${safeDecryptSecret(row.title)}${row.sourceRef ? ` · ${row.sourceRef}` : ""}`,
                    answer: safeDecryptSecret(row.content),
                    similarity: 1 - distance
                };
            })
            .filter(
                (evidence) =>
                    Number.isFinite(evidence.similarity) &&
                    evidence.similarity >= appConfig.ai.rag.embeddings.minSimilarity
            );
    }
}
