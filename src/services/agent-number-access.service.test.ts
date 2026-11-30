import assert from "node:assert/strict";
import test from "node:test";
import { numberAccessWhere } from "./agent-number-access.service";

test("un agente sin restricción configurada conserva acceso a todos los números", () => {
    assert.deepEqual(numberAccessWhere([]), {});
});

test("una restricción de agente limita consultas a sus números permitidos", () => {
    assert.deepEqual(numberAccessWhere(["number-a", "number-b"]), {
        whatsappNumberId: { in: ["number-a", "number-b"] }
    });
});
