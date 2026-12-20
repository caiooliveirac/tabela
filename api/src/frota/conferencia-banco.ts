import { distanciaM } from "./regras.js";

/** Primeira entrada depois da última observação do caso, precedida de posição fora da cerca. */
export function chegadaBaseDepoisDaOcorrencia(
    pontos: readonly { em: string | Date; lat: number; lng: number }[],
    base: { lat: number; lng: number },
    ultimaVez: string | Date,
): string | null {
    let fora = false;
    const limite = new Date(ultimaVez).getTime();
    for (const ponto of pontos) {
        const distancia = distanciaM(ponto, base);
        if (distancia > 200) fora = true;
        else if (fora && distancia <= 150) {
            if (new Date(ponto.em).getTime() >= limite) return new Date(ponto.em).toISOString();
            fora = false;
        }
    }
    return null;
}
