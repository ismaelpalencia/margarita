import assert from "node:assert/strict";
import test from "node:test";

import {
    createWhatsAppAccountSchema,
    updateWhatsAppCredentialsSchema
} from "./whatsapp-account.validation";

test("el alta de WABA requiere un nombre diferenciable y conserva el ID técnico", () => {
    const result = createWhatsAppAccountSchema.safeParse({
        displayName: "Ventas México",
        businessAccountId: "123456789012345",
        apiVersion: "v23.0",
        accessToken: "a-token-long-enough-for-validation",
        verifyToken: "verify"
    });

    assert.equal(result.success, true);
    if (result.success) {
        assert.equal(result.data.displayName, "Ventas México");
        assert.equal(result.data.businessAccountId, "123456789012345");
    }
});

test("rechaza nombres vacíos y mayores a 100 caracteres", () => {
    const base = {
        businessAccountId: "123456789012345",
        accessToken: "a-token-long-enough-for-validation",
        verifyToken: "verify"
    };

    assert.equal(createWhatsAppAccountSchema.safeParse({ ...base, displayName: "   " }).success, false);
    assert.equal(createWhatsAppAccountSchema.safeParse({ ...base, displayName: "x".repeat(101) }).success, false);
});

test("permite renombrar una WABA sin modificar credenciales", () => {
    const result = updateWhatsAppCredentialsSchema.safeParse({ displayName: "Soporte MX" });
    assert.equal(result.success, true);
    if (result.success) assert.equal(result.data.displayName, "Soporte MX");
});
