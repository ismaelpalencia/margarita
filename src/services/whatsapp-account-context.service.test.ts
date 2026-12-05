import assert from "node:assert/strict";
import test from "node:test";

import { selectSingleActiveAccount } from "./whatsapp-account-context.service";

test("el contexto legado resuelve una única cuenta activa", () => {
    assert.deepEqual(selectSingleActiveAccount([{ id: "waba-a" }]), { id: "waba-a" });
});

test("el contexto legado no escoge arbitrariamente cuando hay varias WABA", () => {
    assert.throws(
        () => selectSingleActiveAccount([{ id: "waba-a" }, { id: "waba-b" }]),
        /Selecciona la cuenta de WhatsApp/
    );
});

test("el contexto legado conserva el error cuando no hay una WABA activa", () => {
    assert.throws(
        () => selectSingleActiveAccount([]),
        /No hay cuenta de WhatsApp configurada/
    );
});
