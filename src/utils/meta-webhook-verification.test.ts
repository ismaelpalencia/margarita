import assert from "node:assert/strict";
import test from "node:test";

import { resolveMetaVerifyToken } from "./meta-webhook-verification";

test("usa META_VERIFY_TOKEN como fuente compartida aunque existan valores legados", () => {
    assert.deepEqual(resolveMetaVerifyToken(" app-token ", ["legacy-a", "legacy-b"]), {
        token: "app-token",
        source: "environment"
    });
});

test("mantiene compatibilidad con una instalación antigua de una WABA", () => {
    assert.deepEqual(resolveMetaVerifyToken("", ["legacy-token"]), {
        token: "legacy-token",
        source: "legacy-account"
    });
});

test("acepta varias WABA legadas cuando todas comparten el mismo token", () => {
    assert.deepEqual(resolveMetaVerifyToken(undefined, ["shared", "shared", null]), {
        token: "shared",
        source: "legacy-account"
    });
});

test("rechaza cuentas legadas con verify tokens incompatibles", () => {
    assert.deepEqual(resolveMetaVerifyToken(undefined, ["account-a", "account-b"]), {
        token: null,
        source: "ambiguous"
    });
});

test("no resuelve un token si no hay configuración", () => {
    assert.deepEqual(resolveMetaVerifyToken("  ", [null, undefined, ""]), {
        token: null,
        source: "none"
    });
});
