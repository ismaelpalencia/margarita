import { Request, Response } from "express";

import {
    ensureStoredMedia,
    getAuthorizedMessage,
    MediaAccessError,
    MediaDownloadError,
    MediaBlockedError
} from "../services/media.service";
import { getRequiredParam } from "../utils/request";

export class MediaController {
    static async show(req: Request, res: Response) {
        try {
            const messageId = getRequiredParam(req, "id");
            const message = await getAuthorizedMessage(req.user!, messageId);
            const media = await ensureStoredMedia(message);

            if (req.query.scan === "1") {
                (media.stream as NodeJS.ReadableStream & { destroy?: () => void }).destroy?.();
                return res.json({ status: "CLEAN" });
            }

            res.setHeader(
                "Content-Type",
                media.mimeType || "application/octet-stream"
            );
            res.setHeader("Content-Length", String(media.size));
            res.setHeader("X-Content-Type-Options", "nosniff");
            /**
             * El contenido de un mensaje no cambia, así que se puede
             * cachear en el navegador y evitar descargas repetidas.
             */
            res.setHeader("Cache-Control", "private, max-age=86400");

            const safeInlineTypes = new Set([
                "image/jpeg", "image/png", "image/webp", "image/gif",
                "audio/aac", "audio/amr", "audio/mpeg", "audio/mp4", "audio/ogg",
                "video/mp4", "video/3gpp", "application/pdf"
            ]);
            const normalizedMimeType = media.mimeType.split(";")[0].trim().toLowerCase();
            const disposition = req.query.download === "1" || !safeInlineTypes.has(normalizedMimeType)
                ? "attachment"
                : "inline";
            const asciiName = media.filename.replace(/[^\x20-\x7e]/g, "_");

            res.setHeader(
                "Content-Disposition",
                `${disposition}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(media.filename)}`
            );

            media.stream.pipe(res);

            return;
        } catch (error) {
            if (error instanceof MediaAccessError) {
                return res.status(404).send("Archivo no disponible.");
            }

            if (error instanceof MediaBlockedError) {
                return res.status(423).send("Archivo bloqueado por seguridad.");
            }

            if (error instanceof MediaDownloadError) {
                return res
                    .status(503)
                    .send(
                        `No se pudo obtener el archivo. ${error.message}`
                    );
            }

            console.error("Error sirviendo multimedia:", error);

            return res.status(500).send("Error inesperado al servir el archivo.");
        }
    }
}
