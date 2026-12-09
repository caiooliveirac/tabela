// ═══════════════════════════════════════════════════════════════
// Ocorrências por viatura, só horários: `GET /frota/ocorrencias-por-viatura`.
// Quem lê, pela porta local, é o plantões (pódio "Preso na ocorrência" do
// Escalas): prova de que a viatura estava em ocorrência na virada do turno.
// Nada de paciente, protocolo, endereço, queixa ou MR.
// ═══════════════════════════════════════════════════════════════

/** [viatura, abertura, primeira vez no mapa, última vez no mapa, livre/retorno à base (0 = sem)] — ms desde a época. */
export type OcorrenciaDaViatura = [string, number, number, number, number];

export interface LinhaOcorrenciaViatura {
    chave: unknown;
    abertura: unknown;
    primeira_vez: unknown;
    ultima_vez: unknown;
    livre: unknown;
}

const ms = (v: unknown): number => {
    const t = v instanceof Date ? v.getTime() : Date.parse(String(v));
    return Number.isFinite(t) ? t : 0;
};

/** Linhas do banco → tuplas compactas. Abertura ausente vale a primeira vez no mapa. */
export function compactarOcorrencias(linhas: LinhaOcorrenciaViatura[]): OcorrenciaDaViatura[] {
    return linhas.flatMap((l) => {
        const primeira = ms(l.primeira_vez);
        const ultima = ms(l.ultima_vez);
        if (!primeira || !ultima) return [];
        return [[String(l.chave).toUpperCase(), ms(l.abertura) || primeira, primeira, ultima, ms(l.livre)] as OcorrenciaDaViatura];
    });
}
