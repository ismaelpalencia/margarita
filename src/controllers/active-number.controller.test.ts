import assert from "node:assert/strict";
import test from "node:test";
import type { Request, Response } from "express";

import { appConfig } from "../config/app.config";
import { ActiveNumberController } from "./active-number.controller";

function makeResponse(activeNumbers: Array<{ id: string; isActive: boolean }>) {
    const result: {
        cookies: unknown[][];
        statusCode: number | null;
        jsonBody: unknown;
        redirectTo: string | null;
        sentBody: unknown;
        response: Response;
    } = {
        cookies: [],
        statusCode: null,
        jsonBody: null,
        redirectTo: null,
        sentBody: null,
        response: undefined as unknown as Response
    };

    result.response = {
        locals: { activeNumbers },
        cookie: (...args: unknown[]) => { result.cookies.push(args); return result.response; },
        status: (code: number) => { result.statusCode = code; return result.response; },
        json: (body: unknown) => { result.jsonBody = body; return result.response; },
        send: (body: unknown) => { result.sentBody = body; return result.response; },
        redirect: (url: string) => { result.redirectTo = url; return result.response; }
    } as unknown as Response;

    return result;
}

function makeRequest(body: Record<string, string>, json = true) {
    return {
        body,
        accepts: (type: string) => type === "json" && json ? "json" : false
    } as unknown as Request;
}

test("persiste una línea activa disponible y confirma su ID al panel", async () => {
    const result = makeResponse([
        { id: "line-main", isActive: true },
        { id: "line-secondary", isActive: true }
    ]);

    await ActiveNumberController.switch(
        makeRequest({ numberId: "line-secondary", redirectTo: "/panel/admin/dashboard" }),
        result.response
    );

    assert.equal(result.cookies.length, 1);
    assert.equal(result.cookies[0][0], appConfig.activeNumberCookieName);
    assert.equal(result.cookies[0][1], "line-secondary");
    assert.deepEqual(result.jsonBody, { ok: true, activeNumberId: "line-secondary" });
    assert.equal(result.redirectTo, null);
});

test("rechaza una línea desactivada o ajena sin cambiar la cookie activa", async () => {
    const result = makeResponse([
        { id: "line-main", isActive: true },
        { id: "line-disabled", isActive: false }
    ]);

    await ActiveNumberController.switch(
        makeRequest({ numberId: "line-disabled" }),
        result.response
    );

    assert.equal(result.statusCode, 400);
    assert.equal(result.cookies.length, 0);
    assert.deepEqual(result.jsonBody, {
        error: "Ese número no está disponible para tu cuenta."
    });
});
