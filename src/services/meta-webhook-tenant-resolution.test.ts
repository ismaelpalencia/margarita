import assert from "node:assert/strict";
import test from "node:test";

import { MetaWebhookPayload } from "../types/meta-webhook";
import { resolveMetaWebhookEntries, TenantAccount, TenantPhoneNumber } from "./meta-webhook-tenant-resolution";

const workspaceA: TenantAccount = {
    id: "account-a",
    businessAccountId: "waba-a",
    workspaceId: "workspace-a",
    isActive: true,
    workspace: { status: "ACTIVE" }
};
const workspaceB: TenantAccount = {
    id: "account-b",
    businessAccountId: "waba-b",
    workspaceId: "workspace-b",
    isActive: true,
    workspace: { status: "ACTIVE" }
};
const numberA: TenantPhoneNumber = { phoneNumberId: "phone-a", isActive: true, whatsappAccount: workspaceA };
const numberB: TenantPhoneNumber = { phoneNumberId: "phone-b", isActive: true, whatsappAccount: workspaceB };

function messageEntry(wabaId: string, phoneNumberId: string, body: string): MetaWebhookPayload {
    return {
        object: "whatsapp_business_account",
        entry: [{
            id: wabaId,
            changes: [{ field: "messages", value: {
                metadata: { phone_number_id: phoneNumberId },
                messages: [{ id: `message-${phoneNumberId}`, text: { body } }]
            } }]
        }]
    };
}

test("un lote con dos WABA se separa y conserva el workspace propio de cada entrada", () => {
    const payload: MetaWebhookPayload = {
        object: "whatsapp_business_account",
        entry: [
            messageEntry("waba-a", "phone-a", "mensaje de A").entry![0],
            messageEntry("waba-b", "phone-b", "mensaje de B").entry![0]
        ]
    };

    const result = resolveMetaWebhookEntries(payload, [workspaceA, workspaceB], [numberA, numberB]);

    assert.deepEqual(result.accepted.map(({ account }) => account.workspaceId), ["workspace-a", "workspace-b"]);
    assert.deepEqual(result.accepted.map(({ phoneNumberIds }) => phoneNumberIds), [["phone-a"], ["phone-b"]]);
    assert.notEqual(result.accepted[0].dedupeKey, result.accepted[1].dedupeKey);
    assert.equal(result.rejected.length, 0);
});

test("rechaza una WABA que declara un teléfono de otro workspace", () => {
    const result = resolveMetaWebhookEntries(messageEntry("waba-a", "phone-b", "no enrutar"), [workspaceA, workspaceB], [numberA, numberB]);

    assert.equal(result.accepted.length, 0);
    assert.equal(result.rejected[0].workspaceId, "workspace-a");
    assert.match(result.rejected[0].reason, /pertenecen a cuentas distintas/);
});

test("rechaza una entrada que mezcla teléfonos de dos WABA", () => {
    const result = resolveMetaWebhookEntries({
        object: "whatsapp_business_account",
        entry: [{
            id: "waba-a",
            changes: [
                { field: "messages", value: { metadata: { phone_number_id: "phone-a" } } },
                { field: "messages", value: { metadata: { phone_number_id: "phone-b" } } }
            ]
        }]
    }, [workspaceA, workspaceB], [numberA, numberB]);

    assert.equal(result.accepted.length, 0);
    assert.match(result.rejected[0].reason, /cuentas distintas/);
});

test("rechaza números desconocidos, desactivados y workspaces suspendidos", () => {
    const unknown = resolveMetaWebhookEntries(messageEntry("waba-a", "phone-unknown", "x"), [workspaceA], [numberA]);
    const deactivated = resolveMetaWebhookEntries(messageEntry("waba-a", "phone-a", "x"), [workspaceA], [{ ...numberA, isActive: false }]);
    const suspendedAccount = { ...workspaceA, workspace: { status: "SUSPENDED" } };
    const suspended = resolveMetaWebhookEntries(messageEntry("waba-a", "phone-a", "x"), [suspendedAccount], [{ ...numberA, whatsappAccount: suspendedAccount }]);

    assert.equal(unknown.accepted.length, 0);
    assert.match(unknown.rejected[0].reason, /no está registrado/);
    assert.equal(deactivated.accepted.length, 0);
    assert.match(deactivated.rejected[0].reason, /desactivado/);
    assert.equal(suspended.accepted.length, 0);
    assert.match(suspended.rejected[0].reason, /suspendido/);
});

test("usa el teléfono como resolución cuando Meta no incluye entry.id", () => {
    const result = resolveMetaWebhookEntries(messageEntry("", "phone-b", "mensaje de B"), [workspaceA, workspaceB], [numberA, numberB]);

    assert.equal(result.accepted[0].account.workspaceId, "workspace-b");
    assert.equal(result.rejected.length, 0);
});

test("la deduplicación de llamadas no depende del SDP", () => {
    const payload = (sdp: string): MetaWebhookPayload => ({
        object: "whatsapp_business_account",
        entry: [{ id: "waba-a", changes: [{ field: "calls", value: {
            metadata: { phone_number_id: "phone-a" },
            calls: [{ id: "call-a", session: { sdp } }]
        } }] }]
    });
    const first = resolveMetaWebhookEntries(payload("offer-1"), [workspaceA], [numberA]);
    const retry = resolveMetaWebhookEntries(payload("offer-2"), [workspaceA], [numberA]);

    assert.equal(first.accepted[0].dedupeKey, retry.accepted[0].dedupeKey);
});
