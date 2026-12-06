import archiver from "archiver";
import { Request, Response } from "express";
import { UserRole } from "@prisma/client";
import { Readable } from "node:stream";

import { ConversationService } from "../services/conversation.service";
import { ensureStoredMedia, MediaDownloadError } from "../services/media.service";
import { sanitizeFilename } from "../services/media-storage.service";
import { getRequiredParam } from "../utils/request";
import { formatWhatsAppFlowResponse } from "../utils/whatsapp-flow-response";
import { sharedContactDetailsFromPayload } from "../utils/shared-contact";

function safeArchiveName(value: string): string {
    return sanitizeFilename(value, "conversacion")
        .replace(/[^A-Za-z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 64) || "conversacion";
}

function uniqueAttachmentName(index: number, filename: string): string {
    const safe = sanitizeFilename(filename, "archivo");
    return `archivos/${String(index).padStart(4, "0")}-${safe}`;
}

function messageLabel(message: { direction: string; isInternalNote: boolean }): string {
    if (message.isInternalNote) return "NOTA INTERNA · SOLO EQUIPO";
    return message.direction === "OUT" ? "EQUIPO" : "CLIENTE";
}

export class ConversationExportController {
    static async download(req: Request, res: Response) {
        const conversationId = getRequiredParam(req, "id");
        const user = req.user!;
        let conversation;

        try {
            conversation = user.role === UserRole.AGENT
                ? await ConversationService.getConversationForAgent(user.workspaceId, user.id, conversationId)
                : await ConversationService.getConversationForAdmin(user.workspaceId, conversationId);
        } catch {
            return res.status(404).send("Conversación no encontrada o sin acceso.");
        }

        const contactName = conversation.contact.customName || conversation.contact.profileName || conversation.contact.phone;
        const archiveName = `${safeArchiveName(contactName)}-${new Date().toISOString().slice(0, 10)}.zip`;
        res.status(200);
        res.setHeader("Content-Type", "application/zip");
        res.setHeader("Content-Disposition", `attachment; filename="${archiveName}"`);
        res.setHeader("Cache-Control", "private, no-store");
        res.setHeader("X-Content-Type-Options", "nosniff");

        const archive = archiver("zip", { zlib: { level: 5 } });
        archive.on("error", (error) => {
            console.error("Error creando exportación de conversación:", error.message);
            if (!res.headersSent) res.status(500);
            res.destroy(error);
        });
        res.on("close", () => {
            if (!res.writableFinished) archive.abort();
        });
        archive.pipe(res);

        const lines = [
            "Exportación de conversación Margarita",
            `Contacto: ${contactName}`,
            `Teléfono: ${conversation.contact.phone}`,
            `Número de WhatsApp: ${conversation.whatsappNumber?.displayName || conversation.whatsappNumber?.phoneNumber || "No disponible"}`,
            `Agente asignado: ${conversation.assignedUser?.name || "Sin asignar"}`,
            `Estado: ${conversation.status}`,
            `Exportado: ${new Date().toISOString()}`,
            "",
            "Los mensajes eliminados no se incluyen. Las notas internas están identificadas.",
            ""
        ];
        const manifest: string[] = ["Adjuntos incluidos en la carpeta archivos/", ""];
        let attachmentIndex = 0;
        let messageIndex = 0;

        for (const message of conversation.messages) {
            messageIndex += 1;
            const date = new Date(message.createdAt).toISOString();
            const body = message.type === "CONTACT"
                ? sharedContactDetailsFromPayload(message.metaPayload) || message.body
                : message.body;
            const text = body?.trim() || `[${message.type}]`;
            lines.push(`[${date}] ${messageLabel(message)} · ${message.type} · ${message.status}`);

            if (message.mediaId || message.mediaPath) {
                attachmentIndex += 1;
                try {
                    const media = await ensureStoredMedia(message);
                    const filePath = uniqueAttachmentName(attachmentIndex, media.filename);
                    archive.append(media.stream as Readable, { name: filePath });
                    lines.push(`${text}\nAdjunto: ${filePath}`);
                    manifest.push(`${filePath} — mensaje ${messageIndex} — ${media.mimeType} — ${media.size} bytes`);
                } catch (error) {
                    const reason = error instanceof MediaDownloadError
                        ? "No se pudo obtener el archivo desde el almacenamiento o Meta."
                        : "No se pudo preparar el archivo.";
                    lines.push(`${text}\n[Adjunto no incluido: ${reason}]`);
                    manifest.push(`Mensaje ${messageIndex}: adjunto no disponible.`);
                }
            } else {
                lines.push(text);
            }

            if (message.replyTitle) lines.push(`Respuesta: ${message.replyTitle}`);
            const flowResponse = formatWhatsAppFlowResponse(message.metaPayload);
            if (flowResponse.length) {
                lines.push("Respuestas del formulario:");
                for (const field of flowResponse) lines.push(`- ${field.label}: ${field.value}`);
            }
            lines.push("");
        }

        archive.append(lines.join("\n"), { name: "conversacion.txt" });
        archive.append(manifest.join("\n"), { name: "adjuntos.txt" });
        await archive.finalize();
    }
}
