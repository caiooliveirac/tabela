import assert from "node:assert/strict";
import { test } from "node:test";
import { compactarOcorrencias } from "./ocorrencias-viatura.js";

test("compacta só horários, em ms, com abertura e livre opcionais", () => {
    const r = compactarOcorrencias([
        { chave: "pp20", abertura: "2026-12-08T09:50:00Z", primeira_vez: "2026-12-08T09:55:00Z", ultima_vez: "2026-12-08T11:00:00Z", livre: "2026-12-08T10:58:00Z" },
        { chave: "CB02", abertura: null, primeira_vez: new Date("2026-12-08T10:00:00Z"), ultima_vez: "2026-12-08T10:30:00Z", livre: null },
        { chave: "XX01", abertura: null, primeira_vez: null, ultima_vez: null, livre: null },
    ]);
    assert.deepEqual(r, [
        ["PP20", Date.parse("2026-12-08T09:50:00Z"), Date.parse("2026-12-08T09:55:00Z"), Date.parse("2026-12-08T11:00:00Z"), Date.parse("2026-12-08T10:58:00Z")],
        ["CB02", Date.parse("2026-12-08T10:00:00Z"), Date.parse("2026-12-08T10:00:00Z"), Date.parse("2026-12-08T10:30:00Z"), 0],
    ]);
});
