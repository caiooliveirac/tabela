import { test } from "node:test";
import { strict as assert } from "node:assert";
import { chegadaBaseDepoisDaOcorrencia } from "./conferencia-banco.js";

const base = { lat: -12.9, lng: -38.4 };
const ponto = (hora: number, fora: boolean) => ({ em: `2026-12-01T${String(hora).padStart(2, "0")}:00:00Z`, lat: base.lat + (fora ? 0.004 : 0), lng: base.lng });
test("chegada exige saída anterior e deve ocorrer após a última observação do caso", () => {
    assert.equal(chegadaBaseDepoisDaOcorrencia([ponto(8, true), ponto(9, false), ponto(10, true), ponto(11, false)], base, "2026-12-01T10:30:00Z"), "2026-12-01T11:00:00.000Z");
    assert.equal(chegadaBaseDepoisDaOcorrencia([ponto(8, false)], base, "2026-12-01T07:00:00Z"), null);
    assert.equal(chegadaBaseDepoisDaOcorrencia([ponto(8, true), ponto(9, false)], base, "2026-12-01T10:00:00Z"), null);
});
