import { appConfig } from "../config/app.config";
import { logger } from "../config/logger";
import { RagIngestionService } from "../services/ai/rag-ingestion.service";
import { OpenAiCompatibleEmbeddingsProvider } from "../services/ai/embeddings.provider";

let running = false;

async function tick() {
    if (running || !OpenAiCompatibleEmbeddingsProvider.isConfigured()) return;
    running = true;
    try {
        await RagIngestionService.processNext();
    } catch {
        // No se loggea el cuerpo del documento ni detalles del proveedor.
        logger.error("Falló el ciclo del worker de indexación RAG.");
    } finally {
        running = false;
    }
}

export function startRagIngestionWorker() {
    if (!appConfig.ai.rag.enabled || !appConfig.ai.rag.embeddings.enabled) {
        logger.info("Indexación RAG apagada; no se inicia el worker documental.");
        return { stop: () => undefined };
    }

    if (!OpenAiCompatibleEmbeddingsProvider.isConfigured()) {
        logger.warn(
            "RAG está activado pero el proveedor de embeddings no está configurado; el worker queda inactivo."
        );
        return { stop: () => undefined };
    }

    const timer = setInterval(() => void tick(), appConfig.ai.workerIntervalMs);
    timer.unref?.();
    void tick();
    return { stop: () => clearInterval(timer) };
}
