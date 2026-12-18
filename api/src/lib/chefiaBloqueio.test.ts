import { test } from "node:test";
import assert from "node:assert/strict";
import {
    duracaoDoNivel,
    proximoNivel,
    duracaoEmPalavras,
    mensagemBloqueio,
    ESQUECE_APOS_MS,
} from "./chefiaBloqueio.js";

const H = 60 * 60_000;

test("escada: 1 h, 4 h, 12 h, 24 h, 48 h, 96 h, depois 7 dias no máximo", () => {
    assert.deepEqual(
        [1, 2, 3, 4, 5, 6, 7, 8, 20].map((n) => duracaoDoNivel(n) / H),
        [1, 4, 12, 24, 48, 96, 168, 168, 168]
    );
    assert.equal(duracaoDoNivel(0), 1 * H);
});

test("primeiro bloqueio é nível 1", () => {
    assert.equal(proximoNivel(null, new Date()), 1);
});

test("bloqueio seguinte sobe um degrau, mesmo com o anterior já vencido", () => {
    const agora = new Date("2026-12-18T12:00:00Z");
    const ate = new Date(agora.getTime() - 2 * H);
    assert.equal(proximoNivel({ nivel: 1, ate }, agora), 2);
    assert.equal(proximoNivel({ nivel: 3, ate }, agora), 4);
});

test("7 dias sem bloqueio voltam ao primeiro degrau", () => {
    const agora = new Date("2026-12-18T12:00:00Z");
    const ate = new Date(agora.getTime() - ESQUECE_APOS_MS - 1);
    assert.equal(proximoNivel({ nivel: 4, ate }, agora), 1);
});

test("registro permanente antigo (sem 'ate') recomeça no nível 1", () => {
    assert.equal(proximoNivel({ nivel: 0, ate: null }, new Date()), 1);
});

test("duração em palavras", () => {
    assert.equal(duracaoEmPalavras(1 * H), "1 h");
    assert.equal(duracaoEmPalavras(12 * H), "12 h");
    assert.equal(duracaoEmPalavras(24 * H), "24 h");
    assert.equal(duracaoEmPalavras(48 * H), "2 dias");
    assert.equal(duracaoEmPalavras(168 * H), "7 dias");
});

test("mensagem diz quando volta (temporário) e pede o admin (permanente)", () => {
    const m = mensagemBloqueio(new Date("2026-12-18T18:40:00Z"));
    assert.match(m, /5 erros seguidos/);
    assert.match(m, /18\/12 às 15:40/);
    assert.match(mensagemBloqueio(null), /administrador/);
});
