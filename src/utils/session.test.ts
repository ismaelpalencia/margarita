import assert from "node:assert/strict";
import test from "node:test";

import { isSessionIdle, sessionRevokeWhere } from "./session";

const HOUR = 60 * 60 * 1000;

test("una sesión usada hace poco no está inactiva", () => {
    const now = new Date("2026-10-15T18:00:00.000Z");

    assert.equal(
        isSessionIdle(
            {
                lastSeenAt: new Date(now.getTime() - 2 * HOUR),
                createdAt: new Date(now.getTime() - 30 * HOUR)
            },
            12 * HOUR,
            now
        ),
        false
    );
});

test("una sesión abandonada se marca inactiva al pasar el límite", () => {
    const now = new Date("2026-10-15T18:00:00.000Z");

    assert.equal(
        isSessionIdle(
            {
                lastSeenAt: new Date(now.getTime() - 13 * HOUR),
                createdAt: new Date(now.getTime() - 40 * HOUR)
            },
            12 * HOUR,
            now
        ),
        true
    );
});

test("sin actividad registrada se toma la fecha de creación", () => {
    const now = new Date("2026-10-15T18:00:00.000Z");

    assert.equal(
        isSessionIdle(
            {
                lastSeenAt: null,
                createdAt: new Date(now.getTime() - 1 * HOUR)
            },
            12 * HOUR,
            now
        ),
        false
    );

    assert.equal(
        isSessionIdle(
            {
                lastSeenAt: null,
                createdAt: new Date(now.getTime() - 20 * HOUR)
            },
            12 * HOUR,
            now
        ),
        true
    );
});

test("la revocación administrativa limita la sesión al workspace", () => {
    assert.deepEqual(
        sessionRevokeWhere("session-1", { workspaceId: "workspace-a" }),
        {
            tokenId: "session-1",
            isActive: true,
            user: { is: { workspaceId: "workspace-a" } }
        }
    );
});

test("la revocación personal limita la sesión al usuario", () => {
    assert.deepEqual(sessionRevokeWhere("session-1", { userId: "user-a" }), {
        tokenId: "session-1",
        isActive: true,
        userId: "user-a"
    });
});

test("la revocación rechaza un alcance vacío, ambiguo o sin token", () => {
    assert.throws(() =>
        sessionRevokeWhere("session-1", {} as { userId: string })
    );
    assert.throws(() =>
        sessionRevokeWhere("session-1", {
            userId: "user-a",
            workspaceId: "workspace-a"
        } as { userId: string })
    );
    assert.throws(() => sessionRevokeWhere("", { userId: "user-a" }));
});
