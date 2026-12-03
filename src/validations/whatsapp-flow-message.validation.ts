import { z } from "zod";

export const sendWhatsAppFlowMessageSchema = z.object({
    flowId: z.string().trim().regex(/^\d{1,40}$/, "Selecciona un Flow válido."),
    body: z.string().trim().min(1, "Escribe el texto del mensaje.").max(1024, "El texto no puede pasar de 1024 caracteres."),
    cta: z.string().trim().min(1, "Escribe el texto del botón.").max(30, "El botón no puede pasar de 30 caracteres."),
    footer: z.string().trim().max(60, "El pie no puede pasar de 60 caracteres.").optional()
});

export type SendWhatsAppFlowMessageInput = z.infer<typeof sendWhatsAppFlowMessageSchema>;
