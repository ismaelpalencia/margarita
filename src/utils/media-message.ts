import { MessageType } from "@prisma/client";

/**
 * Límites que aplica Meta por tipo de archivo (en bytes). Se validan
 * antes de subir nada para no gastar la subida y para dar un mensaje
 * claro al usuario.
 */
export const MAX_BYTES_BY_TYPE: Record<string, number> = {
    IMAGE: 5 * 1024 * 1024,
    VIDEO: 16 * 1024 * 1024,
    AUDIO: 16 * 1024 * 1024,
    STICKER: 100 * 1024,
    DOCUMENT: 100 * 1024 * 1024
};

const IMAGE_MIME_TYPES = ["image/jpeg", "image/png"];
const STICKER_MIME_TYPE = "image/webp";
const VIDEO_MIME_TYPES = ["video/mp4", "video/3gpp"];
const AUDIO_MIME_TYPES = [
    "audio/aac",
    "audio/amr",
    "audio/mpeg",
    "audio/mp4",
    "audio/ogg",
    "audio/x-m4a",
    "audio/m4a",
    "audio/x-mp4",
    "audio/mp4a-latm"
];

/** Algunos navegadores reportan M4A con un MIME no estándar. */
const AUDIO_MIME_ALIASES: Record<string, string> = {
    "audio/x-m4a": "audio/mp4",
    "audio/m4a": "audio/mp4",
    "audio/x-mp4": "audio/mp4",
    "audio/mp4a-latm": "audio/mp4"
};
const DOCUMENT_MIME_TYPES = [
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-powerpoint",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "text/plain",
    "text/csv"
];

export type ClassifiedUpload = {
    type: MessageType;
    mimeType: string;
    filename: string;
    maxBytes: number;
};

export type ClassifyResult =
    | { ok: true; value: ClassifiedUpload }
    | { ok: false; reason: string };

export function normalizeMimeType(mimeType: string | null | undefined): string {
    return String(mimeType || "")
        .split(";")[0]
        .trim()
        .toLowerCase();
}

/**
 * Traduce el archivo subido a un tipo de mensaje de WhatsApp. Si el
 * formato no es de los que Meta acepta, devuelve el motivo en español.
 */
export function classifyUpload(params: {
    mimeType: string | null | undefined;
    filename: string;
}): ClassifyResult {
    const rawMimeType = normalizeMimeType(params.mimeType);
    const extension = params.filename.split(".").pop()?.toLowerCase() || "";
    const mimeType =
        AUDIO_MIME_ALIASES[rawMimeType] ||
        (rawMimeType === "application/octet-stream" && extension === "webp"
            ? STICKER_MIME_TYPE
            : rawMimeType === "application/octet-stream" && extension === "m4a"
              ? "audio/mp4"
              : rawMimeType);

    const type = mimeType === STICKER_MIME_TYPE
        ? MessageType.STICKER
        : IMAGE_MIME_TYPES.includes(mimeType)
        ? MessageType.IMAGE
        : VIDEO_MIME_TYPES.includes(mimeType)
          ? MessageType.VIDEO
          : AUDIO_MIME_TYPES.includes(mimeType)
            ? MessageType.AUDIO
            : DOCUMENT_MIME_TYPES.includes(mimeType)
              ? MessageType.DOCUMENT
              : null;

    if (!type) {
        return {
            ok: false,
            reason:
                `El formato ${mimeType || "desconocido"} no se puede enviar por WhatsApp. ` +
                "Acepta imágenes JPG o PNG, stickers WebP estáticos de hasta 100 KB, video MP4, audio MP3/OGG/AMR, PDF, Word, Excel, PowerPoint o texto."
        };
    }

    return {
        ok: true,
        value: {
            type,
            mimeType,
            filename: params.filename,
            maxBytes: MAX_BYTES_BY_TYPE[type]
        }
    };
}

/** Rechaza archivos que solo declaran WebP por MIME pero no tienen estructura RIFF/WebP. */
export function validateStaticWebpSticker(buffer: Buffer): { ok: true } | { ok: false; reason: string } {
    if (buffer.length < 20 || buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WEBP") {
        return { ok: false, reason: "El archivo no es una imagen WebP válida." };
    }

    const riffEnd = buffer.readUInt32LE(4) + 8;
    if (riffEnd > buffer.length || riffEnd < 20) {
        return { ok: false, reason: "El archivo WebP está incompleto o dañado." };
    }

    let offset = 12;
    let containsImageData = false;
    while (offset < riffEnd) {
        if (offset + 8 > riffEnd) return { ok: false, reason: "El archivo WebP está incompleto o dañado." };
        const chunkType = buffer.toString("ascii", offset, offset + 4);
        const chunkSize = buffer.readUInt32LE(offset + 4);
        if (chunkType === "ANIM" || chunkType === "ANMF") {
            return { ok: false, reason: "Por ahora solo se pueden enviar stickers WebP estáticos." };
        }
        if (chunkType === "VP8X" && chunkSize > 0 && (buffer[offset + 8] & 0x02) !== 0) {
            return { ok: false, reason: "Por ahora solo se pueden enviar stickers WebP estáticos." };
        }
        if (chunkType === "VP8 " || chunkType === "VP8L") containsImageData = true;
        if (offset + 8 + chunkSize > riffEnd) return { ok: false, reason: "El archivo WebP está incompleto o dañado." };
        offset += 8 + chunkSize + (chunkSize % 2);
    }

    if (!containsImageData) return { ok: false, reason: "El archivo WebP no contiene una imagen válida." };
    return { ok: true };
}

export function buildMediaMessagePayload(params: {
    to: string;
    type: MessageType;
    mediaId: string;
    caption?: string | null;
    filename?: string | null;
    voiceNote?: boolean;
}) {
    const caption = params.caption?.trim() || null;
    const base = {
        messaging_product: "whatsapp",
        to: params.to
    };

    if (params.type === MessageType.IMAGE) {
        return {
            ...base,
            type: "image" as const,
            image: {
                id: params.mediaId,
                ...(caption ? { caption } : {})
            }
        };
    }

    if (params.type === MessageType.STICKER) {
        return {
            ...base,
            type: "sticker" as const,
            sticker: { id: params.mediaId }
        };
    }

    if (params.type === MessageType.VIDEO) {
        return {
            ...base,
            type: "video" as const,
            video: {
                id: params.mediaId,
                ...(caption ? { caption } : {})
            }
        };
    }

    if (params.type === MessageType.AUDIO) {
        /* El audio no admite texto: Meta rechaza `caption` en audio. */
        return {
            ...base,
            type: "audio" as const,
            audio: {
                id: params.mediaId,
                ...(params.voiceNote ? { voice: true } : {})
            }
        };
    }

    return {
        ...base,
        type: "document" as const,
        document: {
            id: params.mediaId,
            ...(params.filename ? { filename: params.filename } : {}),
            ...(caption ? { caption } : {})
        }
    };
}
