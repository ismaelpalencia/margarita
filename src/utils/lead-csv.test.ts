import assert from "node:assert/strict";
import test from "node:test";

import { buildLeadsCsv } from "./lead-csv";

test("exporta los campos del flujo en columnas separadas", () => {
    const csv = buildLeadsCsv([
        {
            id: "lead-1",
            email: "ana@example.com",
            name: "Ana",
            phone: "2221234567",
            interest: "Ortodoncia",
            fields: { servicio: "Ortodoncia", deudas: "Sí" },
            source: "GUIDED_FLOW",
            status: "NUEVO",
            createdAt: new Date("2026-11-11T12:00:00.000Z")
        },
        {
            id: "lead-2",
            email: null,
            name: "Luis",
            phone: "2227654321",
            interest: null,
            fields: { servicio: "Limpieza" },
            source: "MANUAL",
            status: "CONTACTADO",
            createdAt: new Date("2026-11-11T13:00:00.000Z")
        }
    ]);

    const [header, first, second] = csv.replace(/^\uFEFF/, "").split("\r\n");

    assert.match(header, /dato_deudas/);
    assert.match(header, /dato_servicio/);
    assert.doesNotMatch(header, /datos_flujo/);
    assert.match(first, /Ana/);
    assert.match(first, /Sí/);
    assert.match(first, /Ortodoncia/);
    assert.match(second, /Limpieza/);
    assert.match(second, /CONTACTADO/);
});

test("permite elegir columnas y omitir campos del flujo", () => {
    const csv = buildLeadsCsv(
        [
            {
                id: "lead-1",
                email: "ana@example.com",
                name: "Ana",
                phone: "2221234567",
                interest: "Ortodoncia",
                fields: { servicio: "Ortodoncia" },
                source: "MANUAL",
                status: "NUEVO",
                createdAt: new Date("2026-11-11T12:00:00.000Z")
            }
        ],
        { columns: ["nombre", "telefono"], includeFields: false }
    );

    const [header, row] = csv.replace(/^\uFEFF/, "").split("\r\n");

    assert.equal(header, "nombre,telefono");
    assert.equal(row, "Ana,2221234567");
});

test("exporta los comentarios del lead", () => {
    const csv = buildLeadsCsv(
        [
            {
                id: "lead-1",
                email: null,
                name: "Ana",
                phone: "2221234567",
                interest: "Compra de deuda",
                notes: "Paga $4,500 al mes",
                fields: {},
                source: "MANUAL_CHAT",
                status: "NUEVO",
                createdAt: new Date("2026-11-11T12:00:00.000Z")
            }
        ],
        { columns: ["nombre", "notas"], includeFields: false }
    );

    const [header, row] = csv.replace(/^\uFEFF/, "").split("\r\n");
    assert.equal(header, "nombre,notas");
    assert.equal(row, 'Ana,"Paga $4,500 al mes"');
});

test("escapa comas y comillas en los datos del flujo", () => {
    const csv = buildLeadsCsv([
        {
            id: "lead-1",
            email: null,
            name: "Ana",
            phone: "2221234567",
            interest: null,
            fields: { nota: "Dijo \"sí\", pero pidió llamada" },
            source: "GUIDED_FLOW",
            status: "NUEVO",
            createdAt: new Date("2026-11-11T12:00:00.000Z")
        }
    ]);

    assert.match(csv, /"Dijo ""sí"", pero pidió llamada"/);
});

test("neutraliza valores de leads que una hoja de cálculo podría ejecutar", () => {
    const csv = buildLeadsCsv(
        [
            {
                id: "lead-1",
                email: "ana@example.com",
                name: "Ana",
                phone: "2221234567",
                interest: '=HYPERLINK("https://ejemplo.test","abrir")',
                notes: null,
                fields: { extra: "\t=2+2" },
                source: "INBOUND",
                status: "NUEVO",
                createdAt: new Date("2026-11-11T12:00:00.000Z")
            }
        ],
        { columns: ["interes"], includeFields: true }
    );

    assert.match(csv, /'=HYPERLINK/);
    assert.match(csv, /"'\t=2\+2"/);
});
