import axios from "axios";
import { LogLevel, LogModule, MediaScanStatus, Message, UserRole } from "@prisma/client";

import { appConfig } from "../config/app.config";
import { prisma } from "../config/prisma";
import { AuthUser } from "../types/auth";
import { decryptSecret } from "../utils/crypto";
import { describeMetaError } from "../utils/meta-error";
import {
    buildMediaRelativePath,
    extensionFromMime,
    openStoredMedia,
    storeMediaFile,
    sanitizeFilename,
    deleteStoredMedia
} from "./media-storage.service";
import {
    MalwareDetectedError,
    MediaScannerUnavailableError,
    scanMediaBuffer
} from "./media-scan.service";
import { LogService } from "./log.service";
import { assignedAgentConversationWhere } from "./agent-number-access.service";

/** El usuario no puede ver este mensaje. */
export class MediaAccessError extends Error {}

/** El archivo no se pudo obtener (de Meta o del disco). */
export class MediaDownloadError extends Error {}

/** El adjunto fue identificado como potencialmente malicioso. */
export class MediaBlockedError extends Error {}

export type StoredMedia = {
    stream: NodeJS.ReadableStream;
    size: number;
    mimeType: string;
    filename: string;
};

type MetaMediaInfo = {
    url?: string;
    mime_type?: string;
    file_size?: number;
};

function filenameFromPayload(message: Message): string | null {
    const payload = message.metaPayload as Record<string, unknown> | null;
    const document = payload?.document as { filename?: string } | undefined;

    return document?.filename || null;
}

/**
 * Devuelve el mensaje solo si el usuario puede verlo. Un agente únicamente
 * accede a los archivos de las conversaciones asignadas a él.
 */
export async function getAuthorizedMessage(
    user: AuthUser,
    messageId: string
): Promise<Message & { conversation: { assignedUserId: string | null; whatsappNumberId: string } }> {
    const message = await prisma.message.findFirst({
        where: {
            id: messageId,
            workspaceId: user.workspaceId
        },
        include: {
            conversation: {
                select: {
                    assignedUserId: true,
                    whatsappNumberId: true
                }
            }
        }
    });

    if (!message) {
        throw new MediaAccessError("Mensaje no encontrado.");
    }

    if (user.role === UserRole.AGENT) {
        if (message.conversation.assignedUserId !== user.id) {
            throw new MediaAccessError("No tienes acceso a este archivo.");
        }
        const accessibleConversation = await prisma.conversation.findFirst({
            where: {
                id: message.conversationId,
                workspaceId: user.workspaceId,
                ...(await assignedAgentConversationWhere(user.workspaceId, user.id))
            },
            select: { id: true }
        });
        if (!accessibleConversation) throw new MediaAccessError("No tienes acceso a este archivo.");
    }

    return message;
}

async function downloadFromMeta(message: Message): Promise<{
    buffer: Buffer;
    mimeType: string | null;
    filename: string | null;
}> {
    if (!message.mediaId) {
        throw new MediaDownloadError("Este mensaje no tiene archivo adjunto.");
    }

    const conversation = await prisma.conversation.findFirst({
        where: { id: message.conversationId, workspaceId: message.workspaceId },
        select: { whatsappNumberId: true }
    });
    const number = conversation && await prisma.whatsAppNumber.findFirst({
        where: {
            id: conversation.whatsappNumberId,
            whatsappAccount: { workspaceId: message.workspaceId, isActive: true }
        },
        include: { whatsappAccount: true }
    });

    if (!number) {
        throw new MediaDownloadError(
            "No hay una cuenta activa asociada a este archivo."
        );
    }

    const account = number.whatsappAccount;
    const accessToken = decryptSecret(account.accessToken);

    const info = await axios.get<MetaMediaInfo>(
        `${appConfig.graphBaseUrl}/${account.apiVersion}/${message.mediaId}`,
        {
            params: {
                access_token: accessToken
            },
            timeout: 15000
        }
    );

    const mediaUrl = info.data?.url;

    if (Number(info.data?.file_size) > appConfig.mediaMaxBytes) {
        throw new MediaDownloadError("El archivo supera el límite de tamaño permitido.");
    }

    if (!mediaUrl) {
        throw new MediaDownloadError(
            "Meta no devolvió la dirección del archivo."
        );
    }

    const download = await axios.get<ArrayBuffer>(mediaUrl, {
        headers: {
            Authorization: `Bearer ${accessToken}`
        },
        responseType: "arraybuffer",
        timeout: 30000,
        maxContentLength: appConfig.mediaMaxBytes
    });

    const disposition = String(download.headers["content-disposition"] || "");
    const match = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);

    const buffer = Buffer.from(download.data);
    if (buffer.length > appConfig.mediaMaxBytes) {
        throw new MediaDownloadError("El archivo supera el límite de tamaño permitido.");
    }

    return {
        buffer,
        mimeType: info.data.mime_type || message.mimeType || null,
        filename: match ? decodeURIComponent(match[1]) : null
    };
}

async function recordFailure(message: Message, error: unknown) {
    const detail =
        axios.isAxiosError(error) && error.response?.data
            ? describeMetaError({ data: error.response.data, status: error.response.status }) ||
              error.message
            : error instanceof Error
              ? error.message
              : "Error desconocido";

    await prisma.message
        .update({
            where: {
                id: message.id
            },
            data: {
                mediaDownloadError: detail
            }
        })
        .catch(() => undefined);

    await LogService.create({
        workspaceId: message.workspaceId,
        level: LogLevel.WARN,
        module: LogModule.MESSAGE,
        action: "MEDIA_DOWNLOAD_FAILED",
        message: detail,
        payload: {
            messageId: message.id,
            mediaId: message.mediaId,
            type: message.type
        }
    }).catch(() => undefined);

    return detail;
}

function destroyReadable(stream: NodeJS.ReadableStream): void {
    (stream as NodeJS.ReadableStream & { destroy?: () => void }).destroy?.();
}

async function readStreamLimited(stream: NodeJS.ReadableStream, maxBytes: number): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        let size = 0;
        let settled = false;
        const fail = (error: Error) => {
            if (settled) return;
            settled = true;
            destroyReadable(stream);
            reject(error);
        };
        stream.on("data", (chunk: Buffer | Uint8Array) => {
            const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            size += part.length;
            if (size > maxBytes) {
                fail(new MediaScannerUnavailableError("El archivo supera el límite de análisis."));
                return;
            }
            chunks.push(part);
        });
        stream.on("error", (error: Error) => fail(error));
        stream.on("end", () => {
            if (settled) return;
            settled = true;
            resolve(Buffer.concat(chunks, size));
        });
    });
}

async function scanAndMarkClean(message: Message, buffer: Buffer) {
    const result = await scanMediaBuffer(buffer);
    await prisma.message.update({
        where: { id: message.id },
        data: {
            mediaScanStatus: MediaScanStatus.CLEAN,
            mediaScannedAt: new Date(),
            mediaScanError: null,
            mediaSha256: result.sha256
        }
    });
    return result;
}

async function recordScanFailure(message: Message, error: unknown, storedPath = message.mediaPath, storedSize = message.mediaSize): Promise<never> {
    const blocked = error instanceof MalwareDetectedError;
    const detail = blocked
        ? "El antivirus detectó contenido potencialmente malicioso."
        : error instanceof Error
          ? error.message
          : "No se pudo completar el análisis de seguridad.";

    if (storedPath) {
        await deleteStoredMedia(storedPath).catch(() => undefined);
    }
    await prisma.message.update({
        where: { id: message.id },
        data: {
            mediaScanStatus: blocked ? MediaScanStatus.BLOCKED : MediaScanStatus.ERROR,
            mediaScannedAt: blocked ? new Date() : null,
            mediaScanError: detail,
            mediaSha256: null,
            mediaPath: blocked ? null : storedPath,
            mediaSize: blocked ? null : storedSize,
            mediaDownloadedAt: blocked ? null : message.mediaDownloadedAt,
            mediaDownloadError: detail
        }
    }).catch(() => undefined);

    await LogService.create({
        workspaceId: message.workspaceId,
        level: blocked ? LogLevel.WARN : LogLevel.ERROR,
        module: LogModule.MESSAGE,
        action: blocked ? "MEDIA_SCAN_BLOCKED" : "MEDIA_SCAN_UNAVAILABLE",
        message: blocked
            ? "Se bloqueó un archivo detectado como potencialmente malicioso."
            : "Un archivo quedó sin entregar porque no se pudo analizar.",
        payload: { messageId: message.id, type: message.type }
    }).catch(() => undefined);

    if (blocked) throw new MediaBlockedError(detail);
    throw new MediaDownloadError("No se pudo analizar el archivo de forma segura. Inténtalo más tarde.");
}

const mediaRequestsInFlight = new Map<string, Promise<StoredMedia>>();

/**
 * Garantiza que el archivo esté en disco y devuelve un stream para
 * servirlo. La descarga desde Meta ocurre la primera vez que alguien abre
 * el archivo: así no se llena el disco con material que nadie mira.
 */
export async function ensureStoredMedia(
    message: Message
): Promise<StoredMedia> {
    const running = mediaRequestsInFlight.get(message.id);
    if (running) return running;
    const request = ensureStoredMediaOnce(message);
    mediaRequestsInFlight.set(message.id, request);
    try {
        return await request;
    } finally {
        if (mediaRequestsInFlight.get(message.id) === request) mediaRequestsInFlight.delete(message.id);
    }
}

async function ensureStoredMediaOnce(message: Message): Promise<StoredMedia> {
    const current = await prisma.message.findFirst({
        where: { id: message.id, workspaceId: message.workspaceId },
        select: { mediaScanStatus: true, mediaPath: true, mediaSize: true, mediaFilename: true, mediaDownloadedAt: true }
    });
    if (!current) throw new MediaDownloadError("El mensaje ya no está disponible.");
    if (current.mediaScanStatus === MediaScanStatus.BLOCKED) {
        throw new MediaBlockedError("El antivirus detectó contenido potencialmente malicioso.");
    }

    if (current.mediaPath) {
        let stored: Awaited<ReturnType<typeof openStoredMedia>> | null = null;
        try {
            stored = await openStoredMedia(current.mediaPath);
        } catch {
            /** No está ni en disco ni en R2: se vuelve a descargar de Meta. */
        }
        if (stored) {
            const filename = sanitizeFilename(current.mediaFilename || filenameFromPayload(message) || `archivo-${message.id}`);
            if (current.mediaScanStatus === MediaScanStatus.CLEAN) {
                return {
                    stream: stored.stream,
                    size: stored.size,
                    mimeType: message.mimeType || "application/octet-stream",
                    filename
                };
            }
            try {
                const contents = await readStreamLimited(stored.stream, appConfig.mediaMaxBytes);
                await scanAndMarkClean(message, contents);
            } catch (error) {
                return await recordScanFailure(message, error, current.mediaPath, current.mediaSize);
            }
            const cleanStored = await openStoredMedia(current.mediaPath);
            return {
                stream: cleanStored.stream,
                size: stored.size,
                mimeType: message.mimeType || "application/octet-stream",
                filename
            };
        }
    }

    try {
        const downloaded = await downloadFromMeta(message);
        try {
            await scanAndMarkClean(message, downloaded.buffer);
        } catch (error) {
            return await recordScanFailure(message, error);
        }
        const extension = extensionFromMime(downloaded.mimeType);
        const relativePath = buildMediaRelativePath({
            workspaceId: message.workspaceId,
            messageId: message.id,
            extension
        });

        await storeMediaFile(relativePath, downloaded.buffer);

        const filename = sanitizeFilename(
            downloaded.filename ||
                filenameFromPayload(message) ||
                `archivo-${message.id}${extension}`
        );

        await prisma.message.update({
            where: {
                id: message.id
            },
            data: {
                mediaPath: relativePath,
                mediaSize: downloaded.buffer.length,
                mediaFilename: filename,
                mediaDownloadedAt: new Date(),
                mediaDownloadError: null,
                mimeType: downloaded.mimeType || message.mimeType,
                mediaScanStatus: MediaScanStatus.CLEAN,
                mediaScannedAt: new Date(),
                mediaScanError: null
            }
        });

        const stored = await openStoredMedia(relativePath);

        return {
            stream: stored.stream,
            size: downloaded.buffer.length,
            mimeType: downloaded.mimeType || "application/octet-stream",
            filename
        };
    } catch (error) {
        if (error instanceof MediaBlockedError || error instanceof MediaDownloadError) throw error;
        if (error instanceof MalwareDetectedError || error instanceof MediaScannerUnavailableError) {
            return await recordScanFailure(message, error);
        }
        const detail = await recordFailure(message, error);

        throw new MediaDownloadError(detail);
    }
}

/**
 * Sube un archivo a Meta y devuelve su `media id`, que es lo que se usa
 * para enviarlo por WhatsApp. Cada envío sube el archivo una vez.
 */
export async function uploadMediaToMeta(params: {
    phoneNumberId: string;
    apiVersion: string;
    accessToken: string;
    buffer: Buffer;
    mimeType: string;
    filename: string;
}): Promise<string> {
    const form = new FormData();

    form.append("messaging_product", "whatsapp");
    form.append("type", params.mimeType);
    form.append(
        "file",
        new Blob([new Uint8Array(params.buffer)], { type: params.mimeType }),
        params.filename
    );

    const response = await fetch(
        `${appConfig.graphBaseUrl}/${params.apiVersion}/${params.phoneNumberId}/media`,
        {
            method: "POST",
            headers: {
                Authorization: `Bearer ${params.accessToken}`
            },
            body: form
        }
    );

    const payload = (await response.json().catch(() => null)) as {
        id?: string;
        error?: unknown;
    } | null;

    if (!response.ok || !payload?.id) {
        const detail = describeMetaError({
            data: { error: payload?.error },
            status: response.status
        });

        throw new Error(
            detail ||
                `Meta rechazó el archivo (HTTP ${response.status}). Revisa el formato y el tamaño.`
        );
    }

    return payload.id;
}

/**
 * Descarga anticipada, para que el archivo esté listo antes de que
 * alguien lo abra. No lanza: un fallo aquí no debe romper el
 * procesamiento del webhook.
 */
export async function prefetchMedia(message: Message): Promise<void> {
    if (message.mediaPath && message.mediaScanStatus === MediaScanStatus.CLEAN) {
        try {
            /** Si ya existe y tiene veredicto limpio, no hay nada que descargar. */
            const stored = await openStoredMedia(message.mediaPath);
            (stored.stream as NodeJS.ReadableStream & { destroy?: () => void }).destroy?.();
            return;
        } catch {
            /* Se descarga abajo. */
        }
    }

    try {
        const stored = await ensureStoredMedia(message);
        (stored.stream as NodeJS.ReadableStream & { destroy?: () => void }).destroy?.();
    } catch {
        /* Queda registrado para reintentarlo desde la conversación. */
    }
}
