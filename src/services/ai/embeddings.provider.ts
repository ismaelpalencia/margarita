import { appConfig } from "../../config/app.config";

export class EmbeddingsProviderError extends Error {
    readonly retryable: boolean;

    constructor(message: string, retryable = false) {
        super(message);
        this.name = "EmbeddingsProviderError";
        this.retryable = retryable;
    }
}

type EmbeddingResponse = {
    data?: Array<{ index?: number; embedding?: number[] }>;
    error?: { message?: string };
};

const PERSISTED_DIMENSIONS = 1536;
const MAX_BATCH_SIZE = 16;

/**
 * Adaptador OpenAI-compatible independiente del proveedor de chat.
 * Solo envía texto cuando RAG y embeddings están activados explícitamente.
 */
export class OpenAiCompatibleEmbeddingsProvider {
    static model(): string {
        return appConfig.ai.rag.embeddings.model;
    }

    static isConfigured(): boolean {
        const config = appConfig.ai.rag.embeddings;
        let secureEndpoint = false;
        try {
            const parsed = new URL(config.baseUrl);
            secureEndpoint =
                (!parsed.username &&
                    !parsed.password &&
                    !parsed.search &&
                    !parsed.hash &&
                    parsed.protocol === "https:") ||
                (!parsed.username &&
                    !parsed.password &&
                    !parsed.search &&
                    !parsed.hash &&
                    appConfig.env !== "production" &&
                    parsed.protocol === "http:" &&
                    ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname));
        } catch {
            secureEndpoint = false;
        }
        return Boolean(
            appConfig.ai.rag.enabled &&
                config.enabled &&
                secureEndpoint &&
                config.apiKey &&
                config.model &&
                config.dimensions === PERSISTED_DIMENSIONS
        );
    }

    static async embed(texts: string[]): Promise<number[][]> {
        if (!appConfig.ai.rag.enabled || !appConfig.ai.rag.embeddings.enabled) {
            throw new EmbeddingsProviderError(
                "La indexación documental está desactivada."
            );
        }

        if (!this.isConfigured()) {
            throw new EmbeddingsProviderError(
                "Falta configurar el proveedor de embeddings o sus dimensiones no coinciden con el índice."
            );
        }

        if (
            texts.length === 0 ||
            texts.length > MAX_BATCH_SIZE ||
            texts.some(
                (text) =>
                    !text.trim() ||
                    text.length > appConfig.ai.rag.embeddings.maxInputChars
            )
        ) {
            throw new EmbeddingsProviderError(
                "El lote de texto está vacío o supera el límite de indexación."
            );
        }

        const config = appConfig.ai.rag.embeddings;
        const url = `${config.baseUrl.replace(/\/+$/, "")}/embeddings`;
        const controller = new AbortController();
        const timeout = setTimeout(
            () => controller.abort(),
            config.timeoutMs
        );

        try {
            const response = await fetch(url, {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${config.apiKey}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    model: config.model,
                    input: texts,
                    dimensions: config.dimensions
                }),
                signal: controller.signal
            });
            if (!response.ok) {
                throw new EmbeddingsProviderError(
                    `El proveedor de embeddings respondió ${response.status}.`,
                    response.status === 429 || response.status >= 500
                );
            }

            let payload: EmbeddingResponse;
            try {
                payload = (await response.json()) as EmbeddingResponse;
            } catch {
                throw new EmbeddingsProviderError(
                    "El proveedor de embeddings devolvió una respuesta inválida.",
                    true
                );
            }

            if (!Array.isArray(payload.data) || payload.data.length !== texts.length) {
                throw new EmbeddingsProviderError(
                    "El proveedor devolvió una cantidad de vectores inesperada."
                );
            }

            const indexes = payload.data.map((item) => item.index);
            if (
                indexes.some(
                    (index) =>
                        !Number.isInteger(index) ||
                        (index as number) < 0 ||
                        (index as number) >= texts.length
                ) || new Set(indexes).size !== texts.length
            ) {
                throw new EmbeddingsProviderError(
                    "El proveedor devolvió índices de vectores inválidos."
                );
            }

            const sorted = [...payload.data].sort(
                (a, b) => a.index! - b.index!
            );

            return sorted.map((item) => {
                const embedding = item.embedding;
                if (
                    !Array.isArray(embedding) ||
                    embedding.length !== PERSISTED_DIMENSIONS ||
                    embedding.some((value) => !Number.isFinite(value))
                ) {
                    throw new EmbeddingsProviderError(
                        "El proveedor devolvió un vector con dimensiones o valores inválidos."
                    );
                }
                return embedding;
            });
        } catch (error) {
            if (error instanceof EmbeddingsProviderError) throw error;
            if (error instanceof Error && error.name === "AbortError") {
                throw new EmbeddingsProviderError(
                    "El proveedor de embeddings excedió el tiempo límite.",
                    true
                );
            }
            throw new EmbeddingsProviderError(
                "No se pudo conectar con el proveedor de embeddings.",
                true
            );
        } finally {
            clearTimeout(timeout);
        }
    }
}
