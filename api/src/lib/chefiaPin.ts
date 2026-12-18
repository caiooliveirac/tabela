// ═══════════════════════════════════════════════════════════════
// PIN da chefia — autorização para apagar/editar alertas de chefia
//
// PINs válidos vivem no BANCO (tabela chefia_pins) — fonte única, lida ao
// vivo. Assim o bot do Telegram e o script podem resetar/rotacionar o PIN
// sem reiniciar a API. Na primeira subida a tabela é semeada a partir do
// .env (CHEFIA_PIN / CHEFIA_PIN_PREV), migrando do modelo antigo.
//
// Segurança: 5 PINs errados em pouco tempo => IP bloqueado (chefia_pin_blocks,
// lido ao vivo) e o admin é avisado no Telegram. IP comum: para sempre.
// IP corporativo (chefia_ips_corporativos — vários PCs atrás de um IP só, como a
// Central): bloqueio progressivo 1 h → 4 h → 12 h → 24 h … (chefiaBloqueio.ts).
// ═══════════════════════════════════════════════════════════════
import { timingSafeEqual, randomInt } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "../index.js";
import { notifyAdmin } from "./telegram.js";
import { duracaoDoNivel, duracaoEmPalavras, horaDeSalvador, proximoNivel } from "./chefiaBloqueio.js";

type Row = Record<string, unknown>;
async function rows(query: ReturnType<typeof sql>): Promise<Row[]> {
    return (await db.execute(query)) as unknown as Row[];
}

// Cria as tabelas (idempotente) e semeia os PINs a partir do .env se vazio.
export async function initChefiaSecurity(): Promise<void> {
    await db.execute(sql`
        CREATE TABLE IF NOT EXISTS chefia_pins (
            id serial PRIMARY KEY,
            pin text NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now()
        )
    `);
    await db.execute(sql`
        CREATE TABLE IF NOT EXISTS chefia_pin_blocks (
            ip text PRIMARY KEY,
            blocked_at timestamptz NOT NULL DEFAULT now(),
            attempts integer NOT NULL DEFAULT 0
        )
    `);
    // Bloqueio progressivo: `ate` NULL = permanente; `nivel` = degrau da escada.
    await db.execute(sql`ALTER TABLE chefia_pin_blocks ADD COLUMN IF NOT EXISTS ate timestamptz`);
    await db.execute(sql`ALTER TABLE chefia_pin_blocks ADD COLUMN IF NOT EXISTS nivel integer NOT NULL DEFAULT 0`);
    await db.execute(sql`
        CREATE TABLE IF NOT EXISTS chefia_ips_corporativos (
            ip text PRIMARY KEY,
            nome text NOT NULL DEFAULT '',
            created_at timestamptz NOT NULL DEFAULT now()
        )
    `);
    // Semeia do .env (o repo é público: IP da Central não entra no código).
    // Formato: CHEFIA_IPS_CORPORATIVOS="1.2.3.4=Central SAMU,5.6.7.8=Base X"
    for (const item of (process.env.CHEFIA_IPS_CORPORATIVOS ?? "").split(",")) {
        const [ip, ...resto] = item.split("=");
        const limpo = (ip ?? "").trim();
        if (!limpo) continue;
        await db.execute(sql`
            INSERT INTO chefia_ips_corporativos (ip, nome) VALUES (${limpo}, ${resto.join("=").trim()})
            ON CONFLICT (ip) DO NOTHING
        `);
    }

    const [{ n: nPins }] = (await rows(sql`SELECT count(*)::int AS n FROM chefia_pins`)) as Array<{ n: number }>;
    if (nPins === 0) {
        const seed = [process.env.CHEFIA_PIN, process.env.CHEFIA_PIN_PREV]
            .map((p) => (p ?? "").trim())
            .filter((p) => p.length > 0);
        for (const p of seed) await db.execute(sql`INSERT INTO chefia_pins (pin) VALUES (${p})`);
        if (seed.length) console.log(`🔑 chefia_pins semeado do .env (${seed.length} PIN)`);
    }

    const [{ n: pins }] = (await rows(sql`SELECT count(*)::int AS n FROM chefia_pins`)) as Array<{ n: number }>;
    const [{ n: blocks }] = (await rows(
        sql`SELECT count(*)::int AS n FROM chefia_pin_blocks WHERE ate IS NULL OR ate > now()`
    )) as Array<{ n: number }>;
    const [{ n: corp }] = (await rows(sql`SELECT count(*)::int AS n FROM chefia_ips_corporativos`)) as Array<{ n: number }>;
    console.log(
        `🔒 Segurança do PIN pronta — ${pins} PIN(s) válido(s), ${blocks} IP(s) bloqueado(s), ${corp} IP(s) corporativo(s)`
    );
}

async function validPins(): Promise<string[]> {
    return (await rows(sql`SELECT pin FROM chefia_pins`)).map((r) => String(r.pin));
}

export async function chefiaPinConfigured(): Promise<boolean> {
    return (await validPins()).length > 0;
}

function safeEqual(a: string, b: string): boolean {
    const ab = Buffer.from(a, "utf8");
    const bb = Buffer.from(b, "utf8");
    if (ab.length !== bb.length) return false;
    return timingSafeEqual(ab, bb);
}

export async function verifyChefiaPin(pin: string): Promise<boolean> {
    const candidate = (pin ?? "").trim();
    if (!candidate) return false;
    let ok = false; // sem short-circuit
    for (const valid of await validPins()) {
        if (safeEqual(candidate, valid)) ok = true;
    }
    return ok;
}

// Reset "duro": apaga TODOS os PINs e cria um novo de 6 dígitos. Retorna o novo.
export async function resetPin(): Promise<string> {
    const novo = String(randomInt(100000, 1000000));
    await db.execute(sql`DELETE FROM chefia_pins`);
    await db.execute(sql`INSERT INTO chefia_pins (pin) VALUES (${novo})`);
    return novo;
}

// Rotação "suave": cria um novo e mantém apenas os 2 mais recentes (janela de 1 troca).
export async function rotatePin(): Promise<{ novo: string; anteriores: string[] }> {
    const anteriores = await validPins();
    const novo = String(randomInt(100000, 1000000));
    await db.execute(sql`INSERT INTO chefia_pins (pin) VALUES (${novo})`);
    await db.execute(sql`
        DELETE FROM chefia_pins
        WHERE id NOT IN (SELECT id FROM chefia_pins ORDER BY created_at DESC, id DESC LIMIT 2)
    `);
    return { novo, anteriores };
}

// ── Bloqueio de IP ──
const MAX_FAILURES = 5;
const WINDOW_MS = 5 * 60_000;
type Counter = { fails: number; first: number };
const counters = new Map<string, Counter>();

export type Bloqueio = { ip: string; blocked_at: string; attempts: number; ate: string | null; nivel: number };

/** Bloqueio em vigor deste IP (permanente ou ainda não vencido), ou null. */
export async function bloqueioAtivo(ip: string): Promise<{ ate: Date | null } | null> {
    const [r] = await rows(sql`
        SELECT ate FROM chefia_pin_blocks
        WHERE ip = ${ip} AND (ate IS NULL OR ate > now()) LIMIT 1
    `);
    if (!r) return null;
    return { ate: r.ate ? new Date(String(r.ate)) : null };
}

export async function isBlocked(ip: string): Promise<boolean> {
    return (await bloqueioAtivo(ip)) !== null;
}

export async function ipCorporativo(ip: string): Promise<string | null> {
    const [r] = await rows(sql`SELECT nome FROM chefia_ips_corporativos WHERE ip = ${ip} LIMIT 1`);
    return r ? String(r.nome ?? "") : null;
}

/** Só os bloqueios em vigor (os temporários vencidos ficam guardados para a escada). */
export async function listBlocks(): Promise<Bloqueio[]> {
    return (await rows(sql`
        SELECT ip, blocked_at, attempts, ate, nivel FROM chefia_pin_blocks
        WHERE ate IS NULL OR ate > now()
        ORDER BY blocked_at DESC
    `)) as unknown as Bloqueio[];
}

/** Libera o IP e zera a escada dele. */
export async function unblock(ip: string): Promise<void> {
    await db.execute(sql`DELETE FROM chefia_pin_blocks WHERE ip = ${ip}`);
}

// Registra um PIN errado; ao atingir o limite, bloqueia o IP e avisa o admin.
export async function registerPinFailure(ip: string): Promise<void> {
    if (await isBlocked(ip)) return;
    const now = Date.now();
    let c = counters.get(ip);
    if (!c || now - c.first > WINDOW_MS) c = { fails: 0, first: now };
    c.fails += 1;
    counters.set(ip, c);
    if (c.fails < MAX_FAILURES) return;
    counters.delete(ip);

    const corporativo = await ipCorporativo(ip);
    let aviso: string;
    try {
        if (corporativo !== null) {
            const [ant] = await rows(sql`SELECT nivel, ate FROM chefia_pin_blocks WHERE ip = ${ip} LIMIT 1`);
            const agora = new Date(now);
            const nivel = proximoNivel(
                ant ? { nivel: Number(ant.nivel ?? 0), ate: ant.ate ? new Date(String(ant.ate)) : null } : null,
                agora
            );
            const ms = duracaoDoNivel(nivel);
            const ate = new Date(now + ms);
            await db.execute(sql`
                INSERT INTO chefia_pin_blocks (ip, attempts, ate, nivel, blocked_at)
                VALUES (${ip}, ${MAX_FAILURES}, ${ate.toISOString()}, ${nivel}, now())
                ON CONFLICT (ip) DO UPDATE
                SET attempts = EXCLUDED.attempts, ate = EXCLUDED.ate, nivel = EXCLUDED.nivel, blocked_at = now()
            `);
            aviso =
                `⏳ <b>PIN da chefia — bloqueio de ${duracaoEmPalavras(ms)}</b>\n\n` +
                `Um computador da rede corporativa${corporativo ? ` (${corporativo})` : ""} errou o PIN <b>${MAX_FAILURES}x</b> em poucos minutos.\n` +
                `Como esse IP é de vários computadores, o bloqueio é temporário (degrau ${nivel}: 1 h, 4 h, 12 h, 24 h…).\n\n` +
                `🖥️ IP: <code>${ip}</code>\n` +
                `🔓 Volta sozinho em ${horaDeSalvador(ate)}\n\n` +
                `Liberar antes pelo bot: /bloqueados`;
        } else {
            await db.execute(sql`
                INSERT INTO chefia_pin_blocks (ip, attempts, ate, nivel, blocked_at)
                VALUES (${ip}, ${MAX_FAILURES}, NULL, 0, now())
                ON CONFLICT (ip) DO UPDATE SET attempts = EXCLUDED.attempts, ate = NULL, nivel = 0, blocked_at = now()
            `);
            aviso =
                `🚫 <b>IP BLOQUEADO — PIN da chefia</b>\n\n` +
                `Um computador errou o PIN <b>${MAX_FAILURES}x</b> em poucos minutos e foi <b>bloqueado permanentemente</b>.\n\n` +
                `🖥️ IP: <code>${ip}</code>\n` +
                `🕒 ${new Date(now).toISOString()}\n\n` +
                `Desbloqueie pelo bot: /bloqueados\n` +
                `Se for IP da Central (vários PCs): <code>scripts/chefia-pin.sh corp-add ${ip} "nome"</code>`;
        }
    } catch (e) {
        console.error("[chefiaPin] falha ao persistir bloqueio:", e);
        return;
    }
    await notifyAdmin(aviso);
}

/** PIN certo: zera a contagem e a escada do IP (o bloqueio já vencido sai). */
export async function registerPinSuccess(ip: string): Promise<void> {
    counters.delete(ip);
    try {
        await db.execute(sql`DELETE FROM chefia_pin_blocks WHERE ip = ${ip} AND ate IS NOT NULL AND ate <= now()`);
    } catch (e) {
        console.error("[chefiaPin] falha ao zerar escada:", e);
    }
}
