import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";

import { resolveAppUrl } from "../utils/url";
import { parseOptOutKeywords } from "../utils/opt-out";

dotenv.config();

const runtimeEnvironment = process.env.NODE_ENV || "development";
const configuredJwtSecret = process.env.JWT_SECRET?.trim() || "";
const developmentJwtSecret = "dev_secret_change_me";

if (
    runtimeEnvironment === "production" &&
    (configuredJwtSecret.length < 32 ||
        configuredJwtSecret === developmentJwtSecret)
) {
    throw new Error(
        "JWT_SECRET debe estar configurado en producción con al menos 32 caracteres aleatorios. " +
            "Genéralo con `npm run secrets:generate`."
    );
}

/**
 * URL pública de la instalación.
 *
 * Si no hay `APP_URL`, se usa el dominio público que Railway expone en
 * `RAILWAY_PUBLIC_DOMAIN`. En una instalación recién creada desde la
 * plantilla nadie ha configurado nada todavía, y sin este respaldo la
 * validación de origen (CSRF) quedaría desactivada y el webhook aparecería
 * incompleto: era el error número uno del alta manual.
 */
const resolvedAppUrl = resolveAppUrl({
    APP_URL: process.env.APP_URL,
    RAILWAY_PUBLIC_DOMAIN: process.env.RAILWAY_PUBLIC_DOMAIN
});

const appUrl = resolvedAppUrl.url;
const appUrlAliases = (process.env.APP_URL_ALIASES || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value) => resolveAppUrl({ APP_URL: value }).url.url);

/**
 * Dominios donde vive la **página de venta** (la landing), separados por
 * coma. En cualquier otro dominio —los subdominios de cada operación, tipo
 * `palencia.margaritaapp.org`— la raíz manda al inicio de sesión en lugar de
 * mostrar la oferta.
 *
 * Si no se define, la aplicación se comporta como antes y sirve la landing en
 * su propia raíz: así una instalación suelta (o las pruebas) sigue
 * funcionando sin configurar nada.
 */
const productDomains = (process.env.PRODUCT_DOMAIN || "")
    .split(",")
    .map((domain) => domain.trim().toLowerCase())
    .filter(Boolean);

if (resolvedAppUrl.source === "RAILWAY_PUBLIC_DOMAIN") {
    console.warn(
        `[config] APP_URL no está definida: se usa el dominio público de Railway (${appUrl.url}). ` +
            "Puedes fijarla como variable para no depender de él."
    );
}

/**
 * Versión en ejecución. Sirve para saber qué está corriendo cada
 * instalación cuando hay varias desplegadas.
 */
function readPackageVersion(): string {
    try {
        const raw = fs.readFileSync(
            path.join(process.cwd(), "package.json"),
            "utf8"
        );

        const parsed = JSON.parse(raw) as { version?: string };

        return parsed.version || "desconocida";
    } catch {
        return "desconocida";
    }
}

if (appUrl.normalized && process.env.APP_URL) {
    console.warn(
        `[config] APP_URL no incluía el esquema ("${process.env.APP_URL}"). Se usará "${appUrl.url}". ` +
            "Ajusta la variable en Railway para evitar sorpresas."
    );
}

if (
    process.env.NODE_ENV === "production" &&
    /localhost|127\.0\.0\.1/.test(appUrl.url)
) {
    console.warn(
        `[config] APP_URL apunta a "${appUrl.url}" en producción. Configúrala con el dominio público: ` +
            "rompe CORS, la validación de origen y la URL del webhook que se muestra en el panel."
    );
}

const metaAppSecret = process.env.META_APP_SECRET || "";
const metaAppId = process.env.META_APP_ID?.trim() || "";

/**
 * El App Secret real de Meta son 32 caracteres hexadecimales. Un valor
 * corto casi siempre es un relleno, y con él la firma de los webhooks
 * nunca coincide: Meta recibe 401 en cada intento y los mensajes se
 * quedan sin actualizar de estado.
 */
if (metaAppSecret && !/^[0-9a-f]{32}$/i.test(metaAppSecret)) {
    console.warn(
        `[config] META_APP_SECRET no parece el App Secret de Meta (se esperan 32 caracteres hexadecimales y tiene ${metaAppSecret.length}). ` +
            "Si es un valor de relleno, la validación de firma rechazará todos los webhooks."
    );
}

const encryptionKey = process.env.ENCRYPTION_KEY || "";

if (encryptionKey && encryptionKey.length < 32) {
    console.warn(
        `[config] ENCRYPTION_KEY es muy corta (${encryptionKey.length} caracteres). ` +
            "Usa 64 caracteres hexadecimales: `npm run secrets:generate`."
    );
}

/**
 * ¿Este host sirve la página de venta?
 *
 * Sin `PRODUCT_DOMAIN` configurado se responde que sí, que es el
 * comportamiento de siempre: una instalación sola (o las pruebas) sirve la
 * landing en su raíz. Con la variable puesta, sólo la sirven esos dominios; los
 * subdominios de cada operación mandan al inicio de sesión.
 */
export function servesLanding(
    host: string,
    domains: string[] = productDomains
): boolean {
    if (domains.length === 0) {
        return true;
    }

    const clean = host.split(":")[0].trim().toLowerCase();

    return domains.includes(clean);
}

function optionalLimit(value: string | undefined): number | null {
    const parsed = Number(value);

    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/** Entero de entorno con 0 por defecto (0 = sin límite en los contadores). */
function envCount(value: string | undefined, fallback = 0): number {
    const parsed = Number(value);

    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export const appConfig = {
    name: process.env.APP_NAME || "Margarita",
    version: process.env.APP_VERSION?.trim() || readPackageVersion(),
    /** Railway expone el commit desplegado en esta variable. */
    commit: process.env.RAILWAY_GIT_COMMIT_SHA?.trim().slice(0, 7) || "",
    appUrl: appUrl.url,
    appUrlAliases,
    productDomains,
    port: Number(process.env.PORT) || 3000,

    /**
     * Techos que el operador (superadmin) fija desde Railway. Si existen, la
     * app recorta los límites de IA del workspace y no deja que el cliente
     * los suba por encima; en la pantalla se muestran como solo lectura.
     */
    aiMaxRepliesPerDay: optionalLimit(process.env.AI_MAX_REPLIES_PER_DAY),
    aiMaxRepliesPerThread: optionalLimit(process.env.AI_MAX_REPLIES_PER_THREAD),
    aiMaxMonthlyBudgetCents: optionalLimit(
        process.env.AI_MAX_MONTHLY_BUDGET_CENTS
    ),
    /** Tope mensual real de respuestas automáticas (2,000 del plan). */
    aiMonthlyRepliesLimit: envCount(process.env.AI_MONTHLY_REPLIES_LIMIT),
    /** Tope mensual informativo de sugerencias (no bloquea). */
    aiMonthlySuggestionsLimit: envCount(
        process.env.AI_MONTHLY_SUGGESTIONS_LIMIT
    ),
    /** Hard cap mensual en centavos de USD (costo estimado de tokens). */
    aiMonthlyBudgetCents: envCount(
        process.env.AI_MONTHLY_BUDGET_CENTS ||
            process.env.AI_MAX_MONTHLY_BUDGET_CENTS
    ),
    /** Tipo de cambio conservador usado al comparar el costo USD del proveedor con el presupuesto MXN del plan. */
    aiUsdToMxnRate: envCount(process.env.AI_USD_TO_MXN_RATE, 20),
    /** Precio del excedente, para la estimación del panel. */
    aiOveragePriceMxn: envCount(process.env.AI_OVERAGE_PRICE_MXN, 150),
    /** Con true, el hard cap apaga el modo AUTO y entrega a una persona. */
    aiLimitsEnforce: process.env.AI_LIMITS_ENFORCE === "true",
    /** Tope diario de generaciones de sugerencia (costo de tokens). */
    aiMaxSuggestionsPerDay: optionalLimit(
        process.env.AI_MAX_SUGGESTIONS_PER_DAY
    ),
    aiLimitsLocked:
        process.env.AI_LIMITS_LOCKED === "true" ||
        Boolean(process.env.AI_MAX_REPLIES_PER_DAY?.trim()) ||
        Boolean(process.env.AI_MAX_REPLIES_PER_THREAD?.trim()) ||
        Boolean(process.env.AI_MAX_MONTHLY_BUDGET_CENTS?.trim()),
    /** Oculta por completo la tarjeta de límites al cliente. */
    aiLimitsHidden: process.env.AI_LIMITS_HIDDEN === "true",
    env: runtimeEnvironment,
    timezone: process.env.TIMEZONE || "America/Mexico_City",

    jwtSecret: configuredJwtSecret || developmentJwtSecret,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || "7d",
    cookieName: process.env.COOKIE_NAME || "margarita_token",

    /**
     * Cookie donde se recuerda con qué número está trabajando el usuario.
     * Es solo una preferencia de sesión, no de seguridad.
     */
    activeNumberCookieName:
        process.env.ACTIVE_NUMBER_COOKIE_NAME || "margarita_number",

    /**
     * App Secret de la app de Meta. Se usa para validar la firma
     * X-Hub-Signature-256 de los webhooks entrantes.
     */
    metaAppSecret: process.env.META_APP_SECRET || "",
    /** Identificador de la aplicación central usada para confirmar suscripciones por WABA. */
    metaAppId,

    /**
     * Token compartido de verificación del callback de Meta. No pertenece a
     * una WABA individual; todas las WABA suscritas a esta app usan el mismo
     * endpoint de webhook.
     */
    metaVerifyToken: process.env.META_VERIFY_TOKEN?.trim() || "",

    /**
     * Base de la Graph API. Es configurable para poder apuntar a un
     * servidor de prueba en desarrollo; en producción se deja el valor
     * por defecto.
     */
    graphBaseUrl:
        process.env.GRAPH_BASE_URL?.trim().replace(/\/+$/, "") ||
        "https://graph.facebook.com",

    calls: {
        enabled: process.env.CALLS_ENABLED === "true",
        publicOrigin: process.env.CALLS_PUBLIC_ORIGIN?.trim().replace(/\/+$/, "") || "",
        serviceUrl: process.env.CALLS_SERVICE_URL?.trim().replace(/\/+$/, "") || process.env.CALLS_PUBLIC_ORIGIN?.trim().replace(/\/+$/, "") || "",
        internalSecret: process.env.CALLS_INTERNAL_SECRET?.trim() || "",
        jwtSecret: process.env.CALLS_JWT_SECRET?.trim() || ""
    },

    /**
     * Llave para cifrar credenciales de Meta en base de datos (AES-256-GCM).
     * Acepta 64 caracteres hexadecimales o cualquier cadena larga.
     */
    encryptionKey: process.env.ENCRYPTION_KEY || "",

    loginMaxAttempts: Number(process.env.LOGIN_MAX_ATTEMPTS) || 5,
    loginLockMinutes: Number(process.env.LOGIN_LOCK_MINUTES) || 15,

    /**
     * Intentos de acceso permitidos por IP cada 15 minutos.
     *
     * Es configurable porque las pruebas de integración entran muchas veces
     * desde la misma IP —todas salen de 127.0.0.1— y el tope de producción
     * terminaba tumbando la propia suite con un 429.
     */
    loginRateLimitMax: Number(process.env.LOGIN_RATE_LIMIT_MAX) || 10,

    /**
     * Tope de acciones **por usuario** cada 15 minutos en el panel.
     *
     * El anterior era por IP: quince agentes en la misma oficina compartían el
     * cupo y los últimos del día recibían 429. Ahora cada persona tiene el
     * suyo, y el límite por IP queda como defensa de borde, mucho más alto.
     */
    panelRateLimitMax: Number(process.env.PANEL_RATE_LIMIT_MAX) || 300,
    panelRateLimitWindowMinutes:
        Number(process.env.PANEL_RATE_LIMIT_WINDOW_MINUTES) || 15,

    /**
     * Tramo de mensajes de **servicio** gratis por número al mes y tarifas con
     * las que se estima el costo. WhatsApp cobra aparte las plantillas; por eso
     * hay tres tarifas. Se configuran porque Meta cambia precios por país.
     */
    serviceFreeMessages: Number(process.env.SERVICE_FREE_MESSAGES) || 1000,
    serviceMessageRate: Number(process.env.SERVICE_MESSAGE_RATE) || 0.05,
    utilityTemplateRate: Number(process.env.UTILITY_TEMPLATE_RATE) || 0.03,
    marketingTemplateRate: Number(process.env.MARKETING_TEMPLATE_RATE) || 0.08,
    usageCurrency: process.env.USAGE_CURRENCY?.trim() || "USD",
    /** Porcentaje del tramo a partir del cual se avisa. */
    usageAlertPercent: Number(process.env.USAGE_ALERT_PERCENT) || 80,

    /**
     * Token para ver el detalle de `/health`. Sin él, en producción solo se
     * publica `{ok, status, timestamp}`: el commit, las rutas y los contadores
     * quedan fuera del alcance de un curioso.
     */
    healthToken: process.env.HEALTH_TOKEN?.trim() || "",

    /**
     * Minutos de inactividad tras los cuales la sesión se cierra sola, y
     * cuántos dispositivos puede tener abiertos un usuario a la vez.
     *
     * El tope se aplica al iniciar sesión: si se pasa, se cierra la sesión
     * más vieja. Es preferible a atar la sesión a una IP, que dejaría fuera
     * a cualquiera cuando cambie de red (datos móviles, oficina, casa).
     */
    sessionIdleMinutes: Number(process.env.SESSION_IDLE_MINUTES) || 720,
    maxActiveSessions: Number(process.env.SESSION_MAX_ACTIVE) || 3,

    /**
     * Contacto comercial que se muestra en la página pública. El número va
     * en dígitos con lada país (para wa.me) y el precio del servicio de
     * conexión se escribe tal cual se quiere mostrar.
     */
    /**
     * Contacto comercial de la página pública: el número en dígitos (con lada
     * país, que es lo que necesita wa.me) y el mismo número como se muestra.
     */
    supportWhatsapp:
        process.env.SUPPORT_WHATSAPP?.replace(/\D/g, "") || "5215564870481",
    /**
     * Contacto comercial y de privacidad de la página pública. Por omisión es
     * el del producto; cada instalación puede poner el suyo con
     * `SUPPORT_EMAIL` (y es el correo al que se mandan las solicitudes de
     * datos del aviso de privacidad y las valoraciones de los clientes).
     */
    supportEmail:
        process.env.SUPPORT_EMAIL?.trim() || "contacto@margaritaapp.org",
    supportWhatsappDisplay:
        process.env.SUPPORT_WHATSAPP_DISPLAY?.trim() || "+52 1 55 6487 0481",
    setupServicePrice:
        process.env.SETUP_SERVICE_PRICE?.trim() ||
        "se cotiza aparte",

    /**
     * LEGACY: estos importes alimentan las vistas públicas heredadas
     * (`src/views/pages/home/*`), que solo se sirven en instalaciones con
     * `PRODUCT_DOMAIN` configurado. La oferta oficial es el plan único de
     * `landing/` (Margarita IA, $1,299/mes, 2,000 respuestas, sin instalación).
     *
     * Se dejan con el precio nuevo para que una instalación vieja no muestre
     * cifras atrasadas; no se usan en el landing nuevo.
     */
    installPrice: process.env.INSTALL_PRICE?.trim() || "$0.00 MXN",
    /** Paquete A: instalación + conexión con Meta. */
    installPriceWithMeta:
        process.env.INSTALL_PRICE_WITH_META?.trim() ||
        process.env.SETUP_BUNDLE_PRICE?.trim() ||
        "$0.00 MXN",
    installPricePromo:
        process.env.INSTALL_PRICE_PROMO?.trim() || "$0.00 MXN",
    installPromoLabel:
        process.env.INSTALL_PROMO_LABEL?.trim() ||
        "Precio de instalación vigente",
    /** Hasta cuándo vale la oferta. Pasada la fecha, se deja de anunciar. */
    installPromoUntil:
        process.env.INSTALL_PROMO_UNTIL?.trim() || "2026-12-31",
    /**
     * Lugares que quedan de la oferta de lanzamiento.
     *
     * Se lleva a mano (la app no vende): al llegar a 0, la página deja de
     * anunciar el precio de captación y muestra el de lista, sin tocar HTML.
     */
    installPromoSpotsLeft:
        process.env.INSTALL_PROMO_SPOTS_LEFT !== undefined
            ? Number(process.env.INSTALL_PROMO_SPOTS_LEFT)
            : 3,
    installMonthlyPrice:
        process.env.INSTALL_MONTHLY_PRICE?.trim() || "$1,299.00 MXN",
    installMonthlyListPrice:
        process.env.INSTALL_MONTHLY_LIST_PRICE?.trim() || "$1,299.00 MXN",
    /**
     * Mensualidad con compromiso opcional. No hay mínimo obligatorio: el primer
     * mes es un piloto pagado y, al día 30, el cliente decide si sigue.
     */
    monthlyCommit3:
        process.env.MONTHLY_3?.trim() ||
        process.env.MONTHLY_COMMIT_3?.trim() ||
        "$649.00 MXN",
    monthlyCommit6:
        process.env.MONTHLY_6?.trim() ||
        process.env.MONTHLY_COMMIT_6?.trim() ||
        "$599.00 MXN",
    monthlyCommit12:
        process.env.MONTHLY_12?.trim() ||
        process.env.MONTHLY_COMMIT_12?.trim() ||
        "$549.00 MXN",
    /** Ahorro contra el precio de lista, para las tarjetas de la landing. */
    installSavingWithMeta:
        process.env.INSTALL_SAVING_WITH_META?.trim() || "$1,400.00 MXN",
    installSavingBasic:
        process.env.INSTALL_SAVING_BASIC?.trim() || "$2,400.00 MXN",
    /**
     * Complemento de IA. Se suma al paquete base; no lo sustituye.
     *
     * Aprobado el 2026-11-04. Los importes viven aquí para que la página
     * pública y la facturación no puedan decir cosas distintas.
     */
    aiEssentialInstallPrice:
        process.env.AI_ESSENTIAL_INSTALL_PRICE?.trim() ||
        "$0.00 MXN",
    aiEssentialMonthlyPrice:
        process.env.AI_ESSENTIAL_MONTHLY_PRICE?.trim() ||
        "$1,299.00 MXN",
    aiSupportInstallPrice:
        process.env.AI_SUPPORT_INSTALL_PRICE?.trim() ||
        "$0.00 MXN",
    aiSupportMonthlyPrice:
        process.env.AI_SUPPORT_MONTHLY_PRICE?.trim() ||
        "$1,299.00 MXN",
    pilotDays: Number(process.env.PILOT_DAYS) || 30,


    logRetentionDays: Number(process.env.LOG_RETENTION_DAYS) || 90,
    webhookEventRetentionDays:
        Number(process.env.WEBHOOK_EVENT_RETENTION_DAYS) || 30,

    webhookQueueEnabled: process.env.WEBHOOK_QUEUE_ENABLED !== "false",
    webhookWorkerIntervalMs:
        Number(process.env.WEBHOOK_WORKER_INTERVAL_MS) || 2000,
    webhookMaxAttempts: Number(process.env.WEBHOOK_MAX_ATTEMPTS) || 5,
    /**
     * Cuánto espera el worker antes de volver a intentar cuando detecta
     * que a la base le faltan migraciones.
     */
    webhookSchemaPauseMs:
        Number(process.env.WEBHOOK_SCHEMA_PAUSE_MS) || 5 * 60 * 1000,

    alertWebhookUrl: process.env.ALERT_WEBHOOK_URL || "",
    alertCooldownMinutes: Number(process.env.ALERT_COOLDOWN_MINUTES) || 10,

    /**
     * Carpeta donde se guardan los archivos que envía Meta. En producción
     * conviene apuntarla a un Volume (por ejemplo /data/media), porque el
     * disco de Railway es efímero.
     */
    mediaStorageDir:
        process.env.MEDIA_STORAGE_DIR?.trim() ||
        path.join(process.cwd(), "uploads", "media"),
    /** `local` (disco) o `r2` (Cloudflare). */
    mediaStorage: (process.env.MEDIA_STORAGE || "local").trim().toLowerCase(),

    /** Tamaño máximo que se descarga de Meta (por defecto 25 MB). */
    mediaMaxBytes: Number(process.env.MEDIA_MAX_BYTES) || 25 * 1024 * 1024,
    /** ClamAV interno. Si falta el host, los adjuntos fallan cerrados. */
    clamavHost: process.env.CLAMAV_HOST?.trim() || "",
    clamavPort: Number(process.env.CLAMAV_PORT) || 3310,
    clamavTimeoutMs: Number(process.env.CLAMAV_TIMEOUT_MS) || 20000,
    /**
     * Palabras que dan de baja a un contacto cuando las escribe un cliente.
     * Varias se separan por coma: `OPT_OUT_KEYWORDS="STOP,BAJA"`.
     */
    optOutKeywords: parseOptOutKeywords(process.env.OPT_OUT_KEYWORDS),

    /**
     * Cuántos intentos sin respuesta hacen que un cliente entre a "sin
     * contestación" en los reportes. No marca nada solo: es el umbral con el
     * que se arma la lista de trabajo.
     */
    outcomeNoAnswerAttempts:
        Number(process.env.OUTCOME_NO_ANSWER_ATTEMPTS) || 3,

    /**
     * Cola de campañas: cada cuánto revisa el worker, cuántos
     * destinatarios procesa por vuelta y cuánto espera entre envíos.
     */
    campaignWorkerIntervalMs:
        Number(process.env.CAMPAIGN_WORKER_INTERVAL_MS) || 5000,
    campaignBatchSize: Number(process.env.CAMPAIGN_BATCH_SIZE) || 10,
    campaignSendIntervalMs:
        Number(process.env.CAMPAIGN_SEND_INTERVAL_MS) || 700,

    /**
     * Respaldos automáticos de la base.
     *
     * Se guardan en un archivo (comprimido y cifrado con `ENCRYPTION_KEY`)
     * dentro de `BACKUP_DIR`. Para que sobrevivan a un deploy en Railway, esa
     * carpeta tiene que ser un Volume.
     */
    backupEnabled: process.env.BACKUP_ENABLED !== "false",
    backupIntervalHours: Number(process.env.BACKUP_INTERVAL_HOURS) || 24,
    backupKeep: Number(process.env.BACKUP_KEEP) || 7,
    /** A partir de esta edad, el panel avisa que el respaldo está viejo. */
    backupMaxAgeHours: Number(process.env.BACKUP_MAX_AGE_HOURS) || 36,
    /**
     * Tope de filas por tabla. Si se rebasa, el respaldo **falla** en lugar de
     * guardar una copia incompleta: un respaldo a medias es peor que no
     * tenerlo, porque nadie se entera hasta que hace falta.
     */
    backupMaxRowsPerTable:
        Number(process.env.BACKUP_MAX_ROWS_PER_TABLE) || 500000,
    backupDir:
        process.env.BACKUP_DIR?.trim() ||
        path.join(
            process.env.MEDIA_STORAGE_DIR?.trim() ||
                path.join(process.cwd(), "uploads", "media"),
            "..",
            "backups"
        ),

    /**
     * Capa de IA (fase 1: sugerencias).
     *
     * `AI_ENABLED` es el interruptor maestro de la instalación; cada
     * workspace además tiene su propio `AiSettings.enabled`. Sin llave o con
     * el interruptor apagado la app funciona exactamente igual que antes.
     *
     * `AI_PROVIDER=mock` existe para pruebas y CI: respuestas deterministas,
     * sin red. `deepseek` usa su API compatible con OpenAI.
     */
    /**
     * Demo pública (/demo + /api/demo/chat). Sin DEMO_ENABLED=true la ruta
     * responde 404. Corre contra una base de conocimiento en memoria, nunca
     * contra las tablas reales del workspace.
     */
    demo: {
        enabled: process.env.DEMO_ENABLED === "true"
    },

    ai: {
        enabled: process.env.AI_ENABLED === "true",
        provider: (process.env.AI_PROVIDER || "deepseek").trim().toLowerCase(),
        baseUrl:
            process.env.AI_BASE_URL?.trim() || "https://api.deepseek.com",
        apiKey: process.env.AI_API_KEY?.trim() || "",
        model: process.env.AI_MODEL?.trim() || "deepseek-chat",
        timeoutMs: Number(process.env.AI_TIMEOUT_MS) || 20000,
        maxContextMessages:
            Number(process.env.AI_MAX_CONTEXT_MESSAGES) || 12,
        maxKnowledgeEntries:
            Number(process.env.AI_MAX_KNOWLEDGE_ENTRIES) || 6,
        debounceSeconds: Number(process.env.AI_DEBOUNCE_SECONDS) || 4,
        workerIntervalMs:
            Number(process.env.AI_WORKER_INTERVAL_MS) || 3000,
        maxAttempts: Number(process.env.AI_MAX_ATTEMPTS) || 2,
        maxTokens: Number(process.env.AI_MAX_TOKENS) || 400,
        temperature: Number(process.env.AI_TEMPERATURE) || 0.3,
        /**
         * RAG está separado del chat y permanece apagado hasta que exista un
         * proveedor de embeddings validado y se active explícitamente.
         */
        rag: {
            enabled: process.env.AI_RAG_ENABLED === "true",
            embeddings: {
                enabled: process.env.AI_EMBEDDINGS_ENABLED === "true",
                baseUrl: process.env.AI_EMBEDDINGS_BASE_URL?.trim() || "",
                apiKey: process.env.AI_EMBEDDINGS_API_KEY?.trim() || "",
                model: process.env.AI_EMBEDDINGS_MODEL?.trim() || "",
                dimensions: Number(process.env.AI_EMBEDDINGS_DIMENSIONS) || 1536,
                minSimilarity:
                    Math.min(
                        1,
                        Math.max(
                            0.7,
                            Number(process.env.AI_RAG_MIN_SIMILARITY) || 0.78
                        )
                    ),
                timeoutMs:
                    Number(process.env.AI_EMBEDDINGS_TIMEOUT_MS) || 15000,
                maxInputChars:
                    Number(process.env.AI_EMBEDDINGS_MAX_INPUT_CHARS) || 12000
            }
        },
        /**
         * Precio de referencia en USD por millón de tokens. Se usa solo para
         * estimar el costo en Admin → IA y para el presupuesto mensual; el
         * cobro real lo hace el proveedor.
         */
        priceInputPerMillion:
            Number(process.env.AI_PRICE_INPUT_PER_MILLION) || 0.27,
        priceOutputPerMillion:
            Number(process.env.AI_PRICE_OUTPUT_PER_MILLION) || 1.1
    }
};

