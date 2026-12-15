import assert from "node:assert/strict";
import test from "node:test";
import { ProductPlan } from "@prisma/client";

import {
    effectiveNumberLimit,
    PLAN_ENTITLEMENTS,
    UNLIMITED_NUMBER_ALLOWANCE
} from "./plan-catalog";

test("PRO incluye números de WhatsApp sin límite", () => {
    assert.equal(PLAN_ENTITLEMENTS[ProductPlan.PRO].maxNumbers, UNLIMITED_NUMBER_ALLOWANCE);
    assert.equal(effectiveNumberLimit(ProductPlan.PRO, null), UNLIMITED_NUMBER_ALLOWANCE);
});

test("un downgrade programado aplica el límite del plan nuevo", () => {
    assert.equal(effectiveNumberLimit(ProductPlan.PRO, ProductPlan.NEGOCIO), 1);
});

test("los planes Autoservicio y Negocio conservan un número", () => {
    assert.equal(effectiveNumberLimit(ProductPlan.AUTOSERVICIO, null), 1);
    assert.equal(effectiveNumberLimit(ProductPlan.NEGOCIO, null), 1);
});
