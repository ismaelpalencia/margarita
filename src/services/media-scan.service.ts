import { createHash } from "node:crypto";
import net from "node:net";

import { appConfig } from "../config/app.config";

const CHUNK_BYTES = 256 * 1024;
const MAX_RESPONSE_BYTES = 4096;

export class MediaScannerUnavailableError extends Error {
    constructor(message = "El análisis de seguridad no está disponible.") {
        super(message);
        this.name = "MediaScannerUnavailableError";
    }
}

export class MalwareDetectedError extends Error {
    constructor() {
        super("El antivirus detectó contenido potencialmente malicioso.");
        this.name = "MalwareDetectedError";
    }
}

export type CleanMediaScan = {
    status: "CLEAN";
    sha256: string;
};

/** Envía bytes al daemon privado de ClamAV con el protocolo INSTREAM. */
export async function scanMediaBuffer(buffer: Buffer): Promise<CleanMediaScan> {
    if (!appConfig.clamavHost) {
        throw new MediaScannerUnavailableError(
            "El análisis de archivos no está configurado. Contacta al administrador."
        );
    }
    if (buffer.length === 0 || buffer.length > appConfig.mediaMaxBytes) {
        throw new MediaScannerUnavailableError(
            "El archivo está vacío o supera el límite de análisis."
        );
    }

    const response = await new Promise<string>((resolve, reject) => {
        const socket = net.createConnection({
            host: appConfig.clamavHost,
            port: appConfig.clamavPort
        });
        let output = Buffer.alloc(0);
        let settled = false;
        let connectionTimer: NodeJS.Timeout | null = null;

        const finish = (error?: Error, value?: string) => {
            if (settled) return;
            settled = true;
            if (connectionTimer) clearTimeout(connectionTimer);
            socket.destroy();
            if (error) reject(error);
            else resolve(value || "");
        };

        connectionTimer = setTimeout(
            () => finish(new MediaScannerUnavailableError("El análisis de seguridad tardó demasiado.")),
            appConfig.clamavTimeoutMs
        );

        socket.setTimeout(appConfig.clamavTimeoutMs);
        socket.on("timeout", () =>
            finish(new MediaScannerUnavailableError("El análisis de seguridad tardó demasiado."))
        );
        socket.on("error", () =>
            finish(new MediaScannerUnavailableError())
        );
        socket.on("data", (chunk: Buffer) => {
            if (output.length + chunk.length > MAX_RESPONSE_BYTES) {
                finish(new MediaScannerUnavailableError("Respuesta inválida del antivirus."));
                return;
            }
            output = Buffer.concat([output, chunk]);
            if (output.includes(0)) finish(undefined, output.toString("utf8").replace(/\0.*$/s, ""));
        });
        socket.on("end", () => {
            if (output.length) finish(undefined, output.toString("utf8").replace(/\0.*$/s, ""));
            else finish(new MediaScannerUnavailableError("El antivirus cerró la conexión sin resultado."));
        });

        socket.on("connect", async () => {
            try {
                const write = async (chunk: Buffer) => {
                    if (socket.destroyed) throw new MediaScannerUnavailableError();
                    if (!socket.write(chunk)) {
                        await new Promise<void>((resolveDrain, rejectDrain) => {
                            socket.once("drain", resolveDrain);
                            socket.once("error", () => rejectDrain(new MediaScannerUnavailableError()));
                        });
                    }
                };

                await write(Buffer.from("zINSTREAM\0", "ascii"));
                for (let offset = 0; offset < buffer.length; offset += CHUNK_BYTES) {
                    const part = buffer.subarray(offset, Math.min(offset + CHUNK_BYTES, buffer.length));
                    const length = Buffer.allocUnsafe(4);
                    length.writeUInt32BE(part.length, 0);
                    await write(length);
                    await write(part);
                }
                await write(Buffer.alloc(4));
                socket.end();
            } catch (error) {
                finish(error instanceof Error ? error : new MediaScannerUnavailableError());
            }
        });
    });

    if (/\bFOUND\b/i.test(response)) throw new MalwareDetectedError();
    if (!/\bOK\b/i.test(response) || /\bERROR\b/i.test(response)) {
        throw new MediaScannerUnavailableError("El antivirus no pudo completar el análisis.");
    }

    return {
        status: "CLEAN",
        sha256: createHash("sha256").update(buffer).digest("hex")
    };
}
