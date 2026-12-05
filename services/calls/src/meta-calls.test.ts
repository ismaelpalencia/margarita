import assert from "node:assert/strict";
import test from "node:test";
import { callEventMatchesBusinessAccount, MetaCallApiError, parseCallWebhooks, sendMetaCallAction } from "./meta-calls";

test("parsea WABA, llamadas entrantes con offer y llamadas salientes correlacionadas", () => {
  const result = parseCallWebhooks({ entry: [{ id: "waba-id", changes: [{ field: "calls", value: { metadata: { phone_number_id: "pnid" }, calls: [
    { id: "meta-call", event: "connect", direction: "USER_INITIATED", from: "5215550000000", session: { sdp_type: "offer", sdp: "SDP-OFFER" } },
    { id: "meta-out", event: "connect", direction: "BUSINESS_INITIATED", biz_opaque_callback_data: "internal-id", session: { sdp_type: "answer", sdp: "SDP-ANSWER" } }
  ] } }] }] });
  assert.equal(result.length, 2);
  assert.equal(result[0].sdp, "SDP-OFFER");
  assert.equal(result[0].businessAccountId, "waba-id");
  assert.equal(result[1].callbackData, "internal-id");
});

test("rechaza eventos de llamada cuya WABA no coincide y conserva compatibilidad sin entry.id", () => {
  const [call] = parseCallWebhooks({ entry: [{ id: "waba-a", changes: [{ field: "calls", value: { metadata: { phone_number_id: "phone-a" }, calls: [{ id: "call-a", event: "connect", from: "5215550000000" }] } }] }] });
  assert.equal(callEventMatchesBusinessAccount(call, "waba-a"), true);
  assert.equal(callEventMatchesBusinessAccount(call, "waba-b"), false);
  assert.equal(callEventMatchesBusinessAccount({ ...call, businessAccountId: undefined }, "waba-b"), true);
});

test("envía accept con la respuesta SDP sin registrar el token", async () => {
  let sent: Record<string, unknown> = {};
  await sendMetaCallAction({ apiVersion: "v23.0", phoneNumberId: "pnid", accessToken: "secret-token", action: "accept", callId: "call-1", sdp: "answer-sdp", fetcher: async (_url, init) => { sent = JSON.parse(String(init?.body)); assert.equal((init?.headers as Record<string, string>).Authorization, "Bearer secret-token"); return Response.json({ success: true }); } });
  assert.deepEqual(sent, { messaging_product: "whatsapp", action: "accept", call_id: "call-1", session: { sdp_type: "answer", sdp: "answer-sdp" } });
});

test("envía pre_accept con el SDP answer requerido por Meta", async () => {
  let sent: Record<string, unknown> = {};
  await sendMetaCallAction({ apiVersion: "v23.0", phoneNumberId: "pnid", accessToken: "secret-token", action: "pre_accept", callId: "call-1", sdp: "answer-sdp", fetcher: async (_url, init) => { sent = JSON.parse(String(init?.body)); return Response.json({ success: true }); } });
  assert.deepEqual(sent, { messaging_product: "whatsapp", action: "pre_accept", call_id: "call-1", session: { sdp_type: "answer", sdp: "answer-sdp" } });
});

test("envía terminate con el identificador Meta de la llamada", async () => {
  let sent: Record<string, unknown> = {};
  await sendMetaCallAction({ apiVersion: "v23.0", phoneNumberId: "pnid", accessToken: "secret-token", action: "terminate", callId: "meta-call-1", fetcher: async (_url, init) => { sent = JSON.parse(String(init?.body)); return Response.json({ success: true }); } });
  assert.deepEqual(sent, { messaging_product: "whatsapp", action: "terminate", call_id: "meta-call-1" });
});

test("expone solo estado y códigos de error de Meta, nunca su mensaje sensible", async () => {
  await assert.rejects(
    sendMetaCallAction({ apiVersion: "v23.0", phoneNumberId: "pnid", accessToken: "secret-token", action: "connect", to: "+5215550000000", sdp: "private-sdp", fetcher: async () => Response.json({ error: { code: 190, error_subcode: 123, message: "secret-token private-sdp" } }, { status: 400 }) }),
    (error: unknown) => {
      assert.ok(error instanceof MetaCallApiError);
      assert.equal(error.httpStatus, 400);
      assert.equal(error.metaCode, 190);
      assert.equal(error.metaSubcode, 123);
      assert.match(error.message, /HTTP 400, código 190\/123/);
      assert.doesNotMatch(error.message, /secret-token|private-sdp/);
      return true;
    }
  );
});
