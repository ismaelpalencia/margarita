import path from "node:path";

import compression from "compression";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, { Request } from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";

import { appConfig } from "./config/app.config";
import { logger } from "./config/logger";
import { installAsyncErrorHandling } from "./config/async-errors";
import { csrfProtection } from "./middlewares/csrf.middleware";
import { checkRequestOrigin } from "./middlewares/origin-check";
import indexRoutes from "./routes/index.routes";
import healthRoutes from "./routes/health.routes";
import demoRoutes from "./routes/demo.routes";


const app = express();

/**
 * Antes que nada: sin esto, un controlador `async` que lanza deja la
 * petición colgada en lugar de responder 500.
 */
installAsyncErrorHandling();

app.set("trust proxy", 1);

const rootDir = process.cwd();

app.use(
    helmet({
        contentSecurityPolicy: false
    })
);

app.use(
    cors({
        origin: (origin, callback) => {
            if (!origin) return callback(null, true);
            const allowed = checkRequestOrigin(origin, [appConfig.appUrl, ...appConfig.appUrlAliases]).allowed;
            return callback(null, allowed ? origin : false);
        },
        credentials: true
    })
);

app.use(compression());

app.use(cookieParser());

/**
 * Guardamos el cuerpo crudo de las peticiones JSON para poder validar
 * la firma X-Hub-Signature-256 de los webhooks de Meta.
 */
app.use(
    express.json({
        limit: "2mb",
        verify: (req, _res, buf) => {
            (req as Request).rawBody = buf.toString("utf8");
        }
    })
);

app.use(express.urlencoded({ extended: true }));

app.use(csrfProtection);

app.use(
    rateLimit({
        windowMs: 15 * 60 * 1000,
        /**
         * Defensa de borde, no el cupo de trabajo. El límite real del panel es
         * **por usuario** (`panelRateLimiter`, después de autenticar): este solo
         * corta un abuso evidente desde una misma dirección. Con 300 aquí,
         * quince agentes en la misma oficina se tumbaban entre sí.
         */
        max: Number(process.env.EDGE_RATE_LIMIT_MAX) || 3000,
        standardHeaders: true,
        legacyHeaders: false,
        /**
         * Meta entrega los webhooks en ráfagas. Si los limitamos por IP
         * terminamos respondiendo 429 y Meta reintenta o pierde eventos.
         * Los webhooks tienen su propio límite en webhook.routes.ts.
         */
        skip: (req) =>
            req.originalUrl.startsWith("/webhooks") ||
            req.originalUrl.startsWith("/health") ||
            req.originalUrl.startsWith("/media")
    })
);

/**
 * El service worker debe actualizarse pronto: si el navegador conserva uno
 * viejo, las notificaciones y el clic en la conversación se quedan atrás.
 */
app.get("/sw.js", (_req, res) => {
    res.setHeader("cache-control", "no-cache, no-store, must-revalidate");
    res.sendFile(path.join(rootDir, "src", "public", "sw.js"));
});

app.use(
    "/angular",
    express.static(path.join(rootDir, "src", "public", "angular"), {
        index: false
    })
);
app.use(express.static(path.join(rootDir, "src", "public")));

/**
 * Versión desplegada, disponible en todas las plantillas.
 *
 * Se usa para "romper" la caché del navegador en el CSS y los favicons: sin
 * esto, un despliegue cambia los archivos pero el navegador sigue mostrando los
 * viejos, y el síntoma clásico es el logo de la pestaña (el favicon se cachea
 * durante días). Cambia en cada despliegue porque lleva el commit.
 */
app.use((_req, res, next) => {
    res.locals.assetVersion = appConfig.commit || appConfig.version;
    next();
});

app.set("view engine", "ejs");

app.set("views", path.join(rootDir, "src", "views"));

app.use("/health", healthRoutes);

/** Demo pública: solo responde si DEMO_ENABLED=true; si no, 404. */
app.use("/", demoRoutes);

app.use("/", indexRoutes);

/**
 * Manejador final de errores. Evita que se filtre un stack trace al
 * navegador y deja el incidente en los logs del servidor.
 */
app.use(
    (
        error: Error,
        _req: Request,
        res: express.Response,
        _next: express.NextFunction
    ) => {
        logger.error({ err: error }, "Error no controlado en una petición");

        if (res.headersSent) {
            return;
        }

        res.status(500).type("html").send(
            "<h1>500</h1><p>Ocurrió un error inesperado. Intenta de nuevo.</p>"
        );
    }
);

export default app;
