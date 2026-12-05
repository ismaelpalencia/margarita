export type MetaVerifyTokenResolution = {
    token: string | null;
    source: "environment" | "legacy-account" | "none" | "ambiguous";
};

/**
 * El verify token corresponde al callback configurado en la app de Meta, no
 * a una WABA. La variable de entorno es la fuente canónica; los valores
 * guardados en cuentas solo sirven para compatibilidad con instalaciones
 * anteriores y deben coincidir entre sí.
 */
export function resolveMetaVerifyToken(
    configuredToken: string | null | undefined,
    legacyTokens: readonly (string | null | undefined)[]
): MetaVerifyTokenResolution {
    const configured = configuredToken?.trim();
    if (configured) {
        return { token: configured, source: "environment" };
    }

    const legacy = [...new Set(legacyTokens.map((token) => token?.trim()).filter((token): token is string => Boolean(token)))];

    if (legacy.length > 1) {
        return { token: null, source: "ambiguous" };
    }

    if (legacy.length === 1) {
        return { token: legacy[0], source: "legacy-account" };
    }

    return { token: null, source: "none" };
}
