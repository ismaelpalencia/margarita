import { WorkspaceProfile } from "@prisma/client";
import { NextFunction, Request, Response } from "express";

import { appConfig } from "../config/app.config";
import { prisma } from "../config/prisma";
import { isWithinBusinessHours, parseBusinessHours } from "../utils/business-hours";
import {
    formatDateIn,
    formatDateTimeIn,
    formatDayLabelIn,
    formatTimeIn
} from "../utils/date";
import {
    isCollectionsProfile,
    modulesForProfile
} from "../utils/workspace-profile";

/**
 * Deja el giro de la instalación disponible en la petición y en las vistas.
 *
 * Se aplica después de autenticar y antes de montar los módulos del panel.
 * Si no se puede leer el perfil, la petición falla cerrada: no mostramos por
 * accidente módulos de otro giro ni permitimos continuar con un estado incierto.
 */
export async function workspaceProfileMiddleware(
    req: Request,
    res: Response,
    next: NextFunction
) {
    let profile: WorkspaceProfile;
    let offHoursNow = false;
    let interactiveListsEnabled = false;
    let feedbackEnabled = false;
    let timezone = appConfig.timezone;

    try {
        const workspace = await prisma.workspace.findUnique({
            where: { id: req.user!.workspaceId },
            select: {
                profile: true,
                businessHoursEnabled: true,
                businessHours: true,
                interactiveListsEnabled: true,
                feedbackEnabled: true,
                settings: { select: { timezone: true } }
            }
        });

        if (!workspace) {
            return res.status(503).json({
                error: "workspace_profile_unavailable",
                message: "No se pudo cargar la configuración del negocio. Intenta de nuevo o contacta al administrador."
            });
        }

        profile = workspace.profile;
        interactiveListsEnabled = Boolean(workspace?.interactiveListsEnabled);
        feedbackEnabled = Boolean(workspace?.feedbackEnabled);

        const hours = workspace?.businessHoursEnabled
            ? parseBusinessHours(workspace.businessHours)
            : null;

        offHoursNow = hours ? !isWithinBusinessHours(hours, new Date()) : false;
        timezone = workspace?.settings?.timezone || appConfig.timezone;
    } catch (error) {
        console.error("No se pudo leer el giro de la instalación:", error);
        return res.status(503).json({
            error: "workspace_profile_unavailable",
            message: "No se pudo cargar la configuración del negocio. Intenta de nuevo o contacta al administrador."
        });
    }

    req.workspaceProfile = profile;
    res.locals.workspaceProfile = profile;
    res.locals.workspaceModules = modulesForProfile(profile);
    /** Atajo para las plantillas que solo necesitan saber si hay cobranza. */
    res.locals.collectionsEnabled = isCollectionsProfile(profile);
    /** Badge "Fuera de horario" en el panel y en el hilo. */
    res.locals.offHoursNow = offHoursNow;
    /** Si el workspace tiene encendidas las listas interactivas. */
    res.locals.interactiveListsEnabled = interactiveListsEnabled;
    res.locals.feedbackEnabled = feedbackEnabled;

    /**
     * Fechas siempre en la zona del workspace, no en la del servidor.
     * Railway corre en UTC; sin esto un mensaje de las 8:46 se veía a las
     * 2:46. Las vistas usan estos helpers en lugar de toLocaleString().
     */
    res.locals.workspaceTimezone = timezone;
    res.locals.formatDateTimeMX = (date: Date | string | null | undefined) =>
        formatDateTimeIn(date, timezone);
    res.locals.formatTimeMX = (date: Date | string | null | undefined) =>
        formatTimeIn(date, timezone);
    res.locals.formatDateMX = (date: Date | string | null | undefined) =>
        formatDateIn(date, timezone);
    res.locals.formatDayLabelMX = (date: Date | string | null | undefined) =>
        formatDayLabelIn(date, timezone);

    return next();
}

/**
 * Defensa de las rutas que solo tienen sentido con cobranza encendida.
 *
 * La interfaz ya esconde los enlaces y paneles, pero una petición directa a
 * `/admin/reports` o `/admin/replies` no debe seguir funcionando cuando el
 * giro es comercial. Los datos siguen en la base: apagar el módulo no borra
 * nada, y al volver a COBRANZA todo queda como estaba.
 */
export function requireCollectionsModule(
    req: Request,
    res: Response,
    next: NextFunction
) {
    if (!isCollectionsProfile(req.workspaceProfile)) {
        const accept = req.get("accept") || "";
        if (req.xhr || /application\/json/i.test(accept)) {
            return res.status(403).json({
                error: "collections_disabled",
                message: "Este módulo está disponible cuando el giro de la operación es COBRANZA."
            });
        }

        const target = req.originalUrl.startsWith("/agent")
            ? "/agent/dashboard"
            : "/admin/dashboard";

        return res.redirect(`${target}?error=cobranza_desactivada`);
    }

    return next();
}
