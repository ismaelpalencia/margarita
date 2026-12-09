import assert from "node:assert/strict";
import test from "node:test";

import { parseWorkspaceCleanupSlug } from "./clean-workspace-operational-data-args";

test("requiere confirmación exacta para el workspace nombrado", () => {
    assert.equal(
        parseWorkspaceCleanupSlug([
            "--workspace-slug=palencia",
            "--confirm=CLEAN-palencia-OPERATIONAL-DATA"
        ]),
        "palencia"
    );
});

test("no acepta ejecutar la limpieza sin confirmación", () => {
    assert.throws(
        () => parseWorkspaceCleanupSlug(["--workspace-slug=palencia"]),
        /Uso:/
    );
});

test("no acepta una confirmación que nombre otro workspace", () => {
    assert.throws(
        () => parseWorkspaceCleanupSlug([
            "--workspace-slug=palencia",
            "--confirm=CLEAN-otro-OPERATIONAL-DATA"
        ]),
        /Uso:/
    );
});
