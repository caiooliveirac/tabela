// ═══════════════════════════════════════════════════════════════
// Guarda de chefia — reusável por qualquer rota que exija PIN.
//
// Extraído de routes/chefia.ts quando a restrição de UPA passou a exigir a
// mesma autorização: alerta de chefia e restrição de UPA são duas ações da
// mesma pessoa, com o mesmo PIN, o mesmo rate limit e o mesmo bloqueio de IP.
// ═══════════════════════════════════════════════════════════════
import type { Request, Response } from "express";
import { z } from "zod";
import {
    chefiaPinConfigured,
    verifyChefiaPin,
    bloqueioAtivo,
    registerPinFailure,
    registerPinSuccess,
} from "./chefiaPin.js";
import { mensagemBloqueio } from "./chefiaBloqueio.js";

export function clientIp(req: Request): string {
    return req.ip || req.socket.remoteAddress || "unknown";
}

/**
 * Garante que a ação foi autorizada por um PIN de chefia válido.
 * Responde e retorna false se bloqueada; retorna true para prosseguir.
 */
/**
 * Chefe de plantão na Mesa da 2031 agora (regra do plantoes) não digita PIN.
 * Quem diz é o porteiro, no /portao: `X-Mnrs-Chefe-2031: 1`, e o nginx do host
 * SOBRESCREVE esse cabeçalho em /tabela/api/ (o do cliente nunca chega).
 */
export function pinDispensado(req: Request): boolean {
    return req.get("x-mnrs-chefe-2031") === "1";
}

export async function enforceChefiaPin(req: Request, res: Response, pin: string | undefined): Promise<boolean> {
    if (pinDispensado(req)) return true;
    const ip = clientIp(req);

    // IP bloqueado (5 erros em curto espaço) — nem tenta validar. Corporativo
    // é temporário e a mensagem diz quando volta; comum é permanente.
    const bloqueio = await bloqueioAtivo(ip);
    if (bloqueio) {
        res.status(403).json({ error: mensagemBloqueio(bloqueio.ate) });
        return false;
    }

    if (!(await chefiaPinConfigured())) {
        res.status(503).json({
            error: "PIN da chefia não configurado no servidor. Contate o administrador.",
        });
        return false;
    }

    if (!(await verifyChefiaPin(pin ?? ""))) {
        await registerPinFailure(ip); // pode bloquear o IP e avisar o admin
        res.status(403).json({ error: "PIN incorreto." });
        return false;
    }

    await registerPinSuccess(ip);
    return true;
}

// Nomes reservados/placeholder que não identificam uma pessoa real.
// Bloqueados no servidor para que exclusões/edições fiquem sempre atribuíveis,
// mesmo vindas de um frontend em cache ou de chamada direta à API.
const RESERVED_NAMES = ["sistema", "tutorial"];

export const realName = (label: string) =>
    z
        .string()
        .trim()
        .min(1, `${label} obrigatório`)
        .refine(
            (v) => !RESERVED_NAMES.includes(v.toLowerCase()),
            `${label} inválido (nome reservado)`
        );
