// ═══════════════════════════════════════════════════════════════
// Bloqueio do PIN da chefia: regra de tempo (pura, sem banco).
//
// 5 PINs errados em 5 min bloqueiam o computador (IP).
// - IP comum: bloqueio permanente (só o admin libera).
// - IP corporativo (tabela chefia_ips_corporativos — ex.: a Central inteira
//   sai por um IP só da rede da Prefeitura): NUNCA permanente. Bloqueio
//   progressivo: 1 h, 4 h, 12 h, 24 h, 48 h, 96 h, e daí 7 dias no máximo.
//   Um PIN certo zera a escada; 7 dias sem novo bloqueio também.
// ═══════════════════════════════════════════════════════════════

const HORA = 60 * 60_000;

/** Duração do bloqueio por nível (1 = primeiro bloqueio). */
export const ESCADA_HORAS = [1, 4, 12, 24, 48, 96, 168] as const;

/** Depois de quanto tempo sem novo bloqueio a escada volta ao primeiro degrau. */
export const ESQUECE_APOS_MS = 7 * 24 * HORA;

export function duracaoDoNivel(nivel: number): number {
    const i = Math.min(Math.max(1, Math.floor(nivel)), ESCADA_HORAS.length) - 1;
    return ESCADA_HORAS[i]! * HORA;
}

/**
 * Próximo nível de bloqueio de um IP corporativo.
 * `anterior` é o último bloqueio guardado (pode já ter vencido) ou null.
 */
export function proximoNivel(
    anterior: { nivel: number; ate: Date | null } | null,
    agora: Date
): number {
    if (!anterior || !anterior.ate || anterior.nivel < 1) return 1;
    if (agora.getTime() - anterior.ate.getTime() > ESQUECE_APOS_MS) return 1;
    return anterior.nivel + 1;
}

/** "1 h", "12 h", "2 dias", "7 dias". */
export function duracaoEmPalavras(ms: number): string {
    const h = Math.round(ms / HORA);
    if (h < 24) return `${h} h`;
    const d = Math.round(h / 24);
    return d === 1 ? "24 h" : `${d} dias`;
}

/** "18/12 às 15:40" no fuso de Salvador. */
export function horaDeSalvador(d: Date): string {
    const dia = d.toLocaleDateString("pt-BR", { timeZone: "America/Bahia", day: "2-digit", month: "2-digit" });
    const hora = d.toLocaleTimeString("pt-BR", { timeZone: "America/Bahia", hour: "2-digit", minute: "2-digit" });
    return `${dia} às ${hora}`;
}

/** Mensagem da tela para computador bloqueado — diz a regra, o porquê e quando volta. */
export function mensagemBloqueio(ate: Date | null): string {
    if (!ate) {
        return "Este computador foi bloqueado por errar o PIN 5 vezes seguidas. Contate o administrador.";
    }
    return (
        "PIN bloqueado neste computador: foram 5 erros seguidos. " +
        `Volta a aceitar o PIN em ${horaDeSalvador(ate)}. ` +
        "Se precisar antes, peça ao administrador."
    );
}
