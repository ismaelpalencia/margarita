import { Request, Response } from "express";
import { LeadCaptureService } from "../services/lead-capture.service";

export class LeadCaptureController {
    static async show(req: Request, res: Response) {
        const slug = typeof req.params.slug === "string" ? req.params.slug : "";
        const page = await LeadCaptureService.publicPage(slug);
        if (!page) return res.status(404).render("pages/lead-capture", { title: "Página no disponible", page: null, token: "", error: "Esta página ya no está disponible.", success: false });
        return res.render("pages/lead-capture", { title: page.title, page, token: "", error: "", success: false });
    }

    static async submit(req: Request, res: Response) {
        const slug = typeof req.params.slug === "string" ? req.params.slug : "";
        const token = typeof req.body?.token === "string" ? req.body.token : "";
        const page = await LeadCaptureService.resolvePublic(slug, token);
        if (!page) return res.status(410).render("pages/lead-capture", { title: "Enlace vencido", page: null, token: "", error: "Este enlace venció o ya no está disponible. Pide uno nuevo por WhatsApp.", success: false });
        try {
            const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 120) : "";
            const service = typeof req.body?.service === "string" ? req.body.service.trim().slice(0, 120) : "";
            const date = typeof req.body?.date === "string" ? req.body.date : "";
            const time = typeof req.body?.time === "string" ? req.body.time : "";
            const notes = typeof req.body?.notes === "string" ? req.body.notes.trim().slice(0, 500) : "";
            if (name.length < 2) throw new Error("Escribe tu nombre para que el equipo pueda confirmar la solicitud.");
            await LeadCaptureService.submit({ slug, token, name, service, date, time, notes });
            return res.render("pages/lead-capture", { title: page.page.title, page: page.page, token, error: "", success: true });
        } catch (error) {
            return res.status(400).render("pages/lead-capture", { title: page.page.title, page: page.page, token, error: error instanceof Error ? error.message : "No se pudo enviar la solicitud.", success: false });
        }
    }
}
