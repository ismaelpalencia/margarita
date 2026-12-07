import { Request, Response } from "express";
import { z } from "zod";

import { appConfig } from "../config/app.config";
import { prisma } from "../config/prisma";
import { RagIngestionService } from "../services/ai/rag-ingestion.service";
import { OpenAiCompatibleEmbeddingsProvider } from "../services/ai/embeddings.provider";

const uploadSchema = z.object({
    title: z.string().trim().min(1).max(160),
    originalFilename: z
        .string()
        .trim()
        .max(180)
        .regex(/\.(txt|md)$/i, "Solo se permiten archivos TXT y Markdown."),
    text: z.string().min(1).max(500_000),
    isShared: z.boolean(),
    phoneNumberIds: z.array(z.string().min(1).max(128)).max(50).default([])
});

export class AdminRagController {
    static async list(req: Request, res: Response) {
        const workspaceId = req.user!.workspaceId;
        const [documents, numbers] = await Promise.all([
            prisma.ragDocument.findMany({
                where: { workspaceId },
                select: {
                    id: true,
                    title: true,
                    originalFilename: true,
                    status: true,
                    totalChunks: true,
                    isShared: true,
                    phoneNumberIds: true,
                    errorCode: true,
                    createdAt: true,
                    updatedAt: true
                },
                orderBy: { updatedAt: "desc" },
                take: 100
            }),
            prisma.whatsAppNumber.findMany({
                where: {
                    isActive: true,
                    whatsappAccount: { workspaceId, isActive: true }
                },
                select: {
                    id: true,
                    displayName: true,
                    phoneNumber: true,
                    ragEnabled: true,
                    whatsappAccountId: true,
                    whatsappAccount: { select: { displayName: true } }
                },
                orderBy: { displayName: "asc" }
            })
        ]);

        return res.json({
            enabled: appConfig.ai.rag.enabled,
            embeddingsReady: OpenAiCompatibleEmbeddingsProvider.isConfigured(),
            documents,
            numbers
        });
    }

    static async ingest(req: Request, res: Response) {
        if (!appConfig.ai.rag.enabled || !appConfig.ai.rag.embeddings.enabled) {
            return res.status(409).json({
                error: "La indexación documental todavía no está habilitada."
            });
        }

        const parsed = uploadSchema.safeParse(req.body);
        if (!parsed.success) {
            return res.status(400).json({
                error: parsed.error.issues[0]?.message || "Revisa los datos del documento."
            });
        }

        try {
            const result = await RagIngestionService.enqueueText({
                ...parsed.data,
                workspaceId: req.user!.workspaceId
            });
            return res.status(result.queued ? 202 : 200).json({ ok: true, ...result });
        } catch {
            return res.status(422).json({
                error: "No se pudo preparar el documento. Verifica el contenido, los números y la configuración de embeddings."
            });
        }
    }

    static async remove(req: Request, res: Response) {
        const result = await prisma.ragDocument.deleteMany({
            where: { id: String(req.params.id), workspaceId: req.user!.workspaceId }
        });
        if (!result.count) {
            return res.status(404).json({ error: "Documento no encontrado." });
        }
        return res.json({ ok: true });
    }

    static async retry(req: Request, res: Response) {
        try {
            const queued = await RagIngestionService.retry(
                req.user!.workspaceId,
                String(req.params.id)
            );
            if (!queued) return res.status(409).json({ error: "El documento ya cambió de estado; actualiza la lista." });
            return res.status(202).json({ ok: true, queued: true });
        } catch (error) {
            const code = error instanceof Error ? error.message : "";
            if (code === "DOCUMENT_NOT_FOUND") return res.status(404).json({ error: "Documento no encontrado." });
            if (code === "DOCUMENT_NOT_RETRYABLE") return res.status(409).json({ error: "Solo se puede reintentar un documento fallido que conserve su texto de origen." });
            return res.status(409).json({ error: "RAG o el proveedor de embeddings no están habilitados." });
        }
    }

    static async toggleNumber(req: Request, res: Response) {
        if (!OpenAiCompatibleEmbeddingsProvider.isConfigured()) {
            return res.status(409).json({
                error: "Configura y activa RAG en el servidor antes de habilitarlo por número."
            });
        }
        const parsed = z.object({ enabled: z.boolean() }).safeParse(req.body);
        if (!parsed.success) {
            return res.status(400).json({ error: "El estado del RAG no es válido." });
        }

        const result = await prisma.whatsAppNumber.updateMany({
            where: {
                id: String(req.params.id),
                whatsappAccount: { workspaceId: req.user!.workspaceId }
            },
            data: { ragEnabled: parsed.data.enabled }
        });
        if (!result.count) {
            return res.status(404).json({ error: "Número no encontrado." });
        }
        return res.json({ ok: true, enabled: parsed.data.enabled });
    }

}
