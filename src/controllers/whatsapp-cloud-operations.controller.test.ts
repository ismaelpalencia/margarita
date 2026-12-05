import assert from "node:assert/strict";
import test from "node:test";

import { activeWhatsAppAccountId } from "../utils/active-whatsapp-account";

function request(query: { accountId?: unknown }, whatsappAccountId?: string) {
    return { query, activeNumber: whatsappAccountId ? { whatsappAccountId } : null };
}

test("usa la WABA seleccionada y puede llamarse sin contexto de clase", () => {
    assert.equal(activeWhatsAppAccountId(request({ accountId: "waba-selected" }, "waba-number")), "waba-selected");
});

test("usa la WABA del número activo cuando no hay selección explícita", () => {
    assert.equal(activeWhatsAppAccountId(request({}, "waba-number")), "waba-number");
});

test("permite resolver la cuenta cuando todavía no hay número activo", () => {
    assert.equal(activeWhatsAppAccountId(request({})), undefined);
});
