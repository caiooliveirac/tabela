// ═══════════════════════════════════════════════════════════════
// API Client + WebSocket
// ═══════════════════════════════════════════════════════════════

import type {
  CaseRow,
  IntelRow,
  ChefiaAlert,
  HospitalsResponse,
  CreateCasePayload,
  UpdateCasePayload,
  CreateIntelPayload,
  CreateChefiaPayload,
  UpdateChefiaPayload,
  ReportRequestPayload,
  ReportPreviewResponse,
  UpaRestriction,
  UpaRestrictionsResponse,
  CreateUpaRestrictionPayload,
  PerfilEncaminhamento,
  EncaminhamentoResponse,
  HospitalPonto,
  EncaminhamentoConfig,
  PainelFrota,
  DetalheViaturaFrota,
  LinhaDoTempoFrota,
  DesativacaoFrota,
  DesativarViaturaPayload,
  WsEvent,
} from "../lib/types";
import { semSessao, transitorio } from "./resposta";
import type { RetencaoApi } from "../components/frota/retencao/estatistica";

export { semSessao };

const API_BASE =
  import.meta.env.VITE_API_URL || `${window.location.origin}/tabela/api`;

// ── Sessão do portal (login único, ADR 0013 do kairos) ──
// O nginx do host confere o cookie mnrs_sso antes de /tabela/. Sem sessão, a
// API responde 401 (e a página, 302 para o portal) — critério em ./resposta.ts.
// Recarregar leva ao login; se já recarregou há menos de 30 s, é laço: para e
// mostra o aviso.
const LOGIN_URL = "https://mnrs.com.br/?proximo=tabela";
const RELOAD_KEY = "tabela:sessao-reload";
const RELOAD_JANELA_MS = 30_000;

function avisoSessao(): void {
  if (document.getElementById("tabela-sessao-aviso")) return;
  const el = document.createElement("div");
  el.id = "tabela-sessao-aviso";
  el.setAttribute("role", "alert");
  el.style.cssText =
    "position:fixed;top:0;left:0;right:0;z-index:9999;padding:12px 16px;" +
    "background:#b91c1c;color:#fff;font:600 15px system-ui,sans-serif;text-align:center";
  el.textContent = "Sua sessão expirou. ";
  const link = document.createElement("a");
  link.href = LOGIN_URL;
  link.textContent = "Entre de novo.";
  link.style.cssText = "color:#fff;text-decoration:underline";
  el.appendChild(link);
  document.body.appendChild(el);
}

export function sessaoExpirada(): void {
  let ultimo: number;
  try {
    ultimo = Number(sessionStorage.getItem(RELOAD_KEY)) || 0;
    if (Date.now() - ultimo >= RELOAD_JANELA_MS) {
      sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
      window.location.reload();
      return;
    }
  } catch {
    // sem sessionStorage não há trava contra laço: só avisa
  }
  avisoSessao();
}

// ── Sistema atualizando (deploy / restart: 502, 503, 504) ──
// Não é sessão (S2OUT-61): aviso discreto que some na próxima resposta boa
// (o React Query tenta de novo sozinho) ou em 30 s.
const AVISO_TRANSITORIO_ID = "tabela-transitorio-aviso";
let avisoTransitorioTimer: ReturnType<typeof setTimeout> | null = null;
function avisoTransitorio(): void {
  let el = document.getElementById(AVISO_TRANSITORIO_ID);
  if (!el) {
    el = document.createElement("div");
    el.id = AVISO_TRANSITORIO_ID;
    el.setAttribute("role", "status");
    el.style.cssText =
      "position:fixed;bottom:16px;left:50%;transform:translateX(-50%);z-index:9998;" +
      "padding:8px 14px;border-radius:8px;background:#92400e;color:#fff;" +
      "font:600 14px system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.25)";
    el.textContent = "Sistema atualizando — reconectando…";
    document.body.appendChild(el);
  }
  if (avisoTransitorioTimer) clearTimeout(avisoTransitorioTimer);
  avisoTransitorioTimer = setTimeout(esconderAvisoTransitorio, 30_000);
}
function esconderAvisoTransitorio(): void {
  document.getElementById(AVISO_TRANSITORIO_ID)?.remove();
}

// ── Fora do plantão (portão de turno do plantoes, via porteiro) ──
// Sessão válida, mas a conta não está de plantão agora: o nginx responde 403
// (API e WebSocket em JSON; a tela, com a página "Tabela fechada fora do
// plantão"). Nada da Tabela pode ficar aberto: fecha o WebSocket e troca a
// tela inteira por essa página — ela se reconfere sozinha a cada 2 min.
let fechandoFora = false;
export function foraDoPlantao(): void {
  if (fechandoFora) return;
  fechandoFora = true;
  disconnectWs();
  document.body.replaceChildren();
  window.location.replace(window.location.href);
}

// ── Conta só do Painel de Vagas (interno) ──
// O porteiro marca o login com o cookie mnrs_painel=1 (sem HttpOnly, só dica)
// e barra no portão tudo que não for leitura (e só de PC da Central). Aqui a
// escrita nem sai: qualquer ação volta ao portal.
const PORTAL_URL = "https://mnrs.com.br/";
export const somentePainel = /(?:^|;\s*)mnrs_painel=1(?:;|$)/.test(document.cookie);

async function request<T>(
  path: string,
  options?: RequestInit
): Promise<T> {
  if (somentePainel && (options?.method ?? "GET") !== "GET") {
    window.location.href = PORTAL_URL;
    throw new Error("Somente leitura");
  }
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options?.headers,
    },
  });

  if (res.status === 403) {
    foraDoPlantao();
    throw new Error("Fora do plantão");
  }

  if (semSessao(res)) {
    sessaoExpirada();
    throw new Error("Sessão expirada");
  }

  if (transitorio(res)) {
    avisoTransitorio();
    throw new Error("Sistema atualizando — tente de novo em instantes");
  }
  esconderAvisoTransitorio();

  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error || `HTTP ${res.status}`);
  }

  return res.json();
}

// ── Cases ──
export const api = {
  getCases: () => request<CaseRow[]>("/cases"),

  createCase: (data: CreateCasePayload) =>
    request<CaseRow>("/cases", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updateCase: (id: number, data: UpdateCasePayload) =>
    request<CaseRow>(`/cases/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  removeCase: (id: number, removidoPor: string) =>
    request<CaseRow>(`/cases/${id}`, {
      method: "DELETE",
      body: JSON.stringify({ removidoPor }),
    }),

  // ── Intel ──
  getIntel: () => request<IntelRow[]>("/intel"),

  createIntel: (data: CreateIntelPayload) =>
    request<IntelRow>("/intel", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  removeIntel: (id: number, removidoPor: string) =>
    request<IntelRow>(`/intel/${id}`, {
      method: "DELETE",
      body: JSON.stringify({ removidoPor }),
    }),

  // ── Chefia ──
  getChefia: () => request<ChefiaAlert[]>("/chefia"),

  createChefia: (data: CreateChefiaPayload) =>
    request<ChefiaAlert>("/chefia", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  getPinDispensado: () =>
    request<{ dispensado: boolean }>("/chefia/pin").then((r) => r.dispensado),

  removeChefia: (id: number, removidoPor: string, pin: string) =>
    request<ChefiaAlert>(`/chefia/${id}`, {
      method: "DELETE",
      body: JSON.stringify({ removidoPor, pin }),
    }),

  updateChefia: (id: number, data: UpdateChefiaPayload, pin: string) =>
    request<ChefiaAlert>(`/chefia/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ ...data, pin }),
    }),

  previewReport: (data: ReportRequestPayload) =>
    request<ReportPreviewResponse>("/reports/preview", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  // ── Hospitals (scores) ──
  getHospitals: () => request<HospitalsResponse>("/hospitals"),

  // ── Restrições de UPA (escrita exige PIN da chefia) ──
  getUpaRestrictions: () =>
    request<UpaRestrictionsResponse>("/upas/restrictions").then((r) => r.restrictions),

  restrictUpa: (data: CreateUpaRestrictionPayload, pin: string) =>
    request<UpaRestriction>("/upas/restrictions", {
      method: "POST",
      body: JSON.stringify({ ...data, pin }),
    }),

  liberateUpa: (id: number, removidoPor: string, pin: string) =>
    request<UpaRestriction>(`/upas/restrictions/${id}`, {
      method: "DELETE",
      body: JSON.stringify({ removidoPor, pin }),
    }),

  // ── Encaminhamento (só leitura) ──
  getPerfisEncaminhamento: () =>
    request<PerfilEncaminhamento[]>("/encaminhamento/perfis"),

  getEncaminhamento: (local: string, perfil: string) =>
    request<EncaminhamentoResponse>(
      `/encaminhamento?local=${encodeURIComponent(local)}&perfil=${encodeURIComponent(perfil)}`,
    ),

  getEncaminhamentoPorPonto: (lat: number, lng: number, perfil: string) =>
    request<EncaminhamentoResponse>(
      `/encaminhamento?lat=${lat}&lng=${lng}&perfil=${encodeURIComponent(perfil)}`,
    ),

  getHospitaisMapa: () => request<HospitalPonto[]>("/encaminhamento/hospitais"),

  getEncaminhamentoConfig: () => request<EncaminhamentoConfig>("/encaminhamento/config"),

  getFrota: () => request<PainelFrota>("/frota"),
  getDetalheViatura: (chave: string, minutos: number | null = null) =>
    request<DetalheViaturaFrota>(`/frota/viaturas/${encodeURIComponent(chave)}${minutos ? `?minutos=${minutos}` : ""}`),
  getLinhaDoTempoFrota: (horas: number) =>
    request<LinhaDoTempoFrota>(`/frota/linha-do-tempo?horas=${horas}`),

  desativarViatura: (data: DesativarViaturaPayload) =>
    request<DesativacaoFrota>("/frota/desativacoes", { method: "POST", body: JSON.stringify(data) }),

  informarMotivoViatura: (id: number, data: Pick<DesativarViaturaPayload, "motivos" | "observacao" | "informadoPor">) =>
    request<DesativacaoFrota>(`/frota/desativacoes/${id}/motivo`, { method: "POST", body: JSON.stringify(data) }),

  reativarViatura: (id: number, reativadaPor: string) =>
    request<DesativacaoFrota>(`/frota/desativacoes/${id}/reativar`, {
      method: "POST",
      body: JSON.stringify({ reativadaPor }),
    }),
};

// ── WebSocket ──
type WsHandler = (event: WsEvent) => void;

let ws: WebSocket | null = null;
let handlers: WsHandler[] = [];
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let wsFalhas = 0;

// O handshake do WebSocket não expõe o status HTTP: depois de algumas
// reconexões falhas, um GET leve numa rota protegida diz se é sessão vencida.
// (/health fica aberta no portão e não serve para isto.)
async function sondarSessao(): Promise<void> {
  try {
    const res = await fetch(`${API_BASE}/hospitals/list`, { cache: "no-store" });
    if (res.status === 403) foraDoPlantao();
    else if (semSessao(res)) sessaoExpirada();
  } catch {
    // rede fora: segue tentando reconectar
  }
}

// Aba esquecida aberta (inclusive escondida, quando o React Query para de
// consultar) continua recebendo o WebSocket: confere a sessão a cada minuto e
// ao voltar para a aba. O servidor também fecha cada WebSocket a cada 5 min
// (api/src/ws/handler.ts) para o portão reconferir na reconexão.
const SONDAR_A_CADA_MS = 60_000;
let vigiando = false;
function vigiarSessao(): void {
  if (vigiando) return;
  vigiando = true;
  setInterval(() => void sondarSessao(), SONDAR_A_CADA_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void sondarSessao();
  });
}

function getWsUrl(): string {
  if (import.meta.env.VITE_WS_URL) return import.meta.env.VITE_WS_URL;
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/tabela/ws`;
}

/** Fechamento do servidor para reconferir o portão: reconecta na hora. */
const WS_RECONFERIR = 4000;

export function connectWs(): void {
  if (fechandoFora) return;
  if (ws && ws.readyState <= WebSocket.OPEN) return;
  vigiarSessao();

  const url = getWsUrl();
  ws = new WebSocket(url);

  ws.onopen = () => {
    console.log("🔌 WS connected");
    wsFalhas = 0;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  ws.onmessage = (ev) => {
    try {
      const event: WsEvent = JSON.parse(ev.data);
      handlers.forEach((h) => h(event));
    } catch {
      // ignore
    }
  };

  ws.onclose = (ev) => {
    ws = null;
    if (ev.code === WS_RECONFERIR) {
      connectWs();
      return;
    }
    console.log("🔌 WS disconnected — reconnecting in 3s");
    wsFalhas += 1;
    // Handshake recusado (403 fora do plantão, 401 sem sessão) não expõe o
    // status: já na primeira falha pergunta à API.
    if (wsFalhas === 1 || wsFalhas % 3 === 0) void sondarSessao();
    reconnectTimer = setTimeout(connectWs, 3000);
  };

  ws.onerror = () => {
    ws?.close();
  };
}

export function onWsEvent(handler: WsHandler): () => void {
  handlers.push(handler);
  return () => {
    handlers = handlers.filter((h) => h !== handler);
  };
}

export function disconnectWs(): void {
  if (reconnectTimer) clearTimeout(reconnectTimer);
  if (ws) {
    ws.onclose = null;
    ws.close();
    ws = null;
  }
}

// ── Análise de retenção (só chefia e admin) ──
// O porteiro responde 403 a quem não tem papel `chief`/`admin`: aqui 403 é
// "sem acesso", não "fora do plantão" (por isso não passa por request()).
export class SemAcessoRetencao extends Error {}

async function getRetencaoBruta(path: string): Promise<Response> {
  const res = await fetch(`${API_BASE}${path}`);
  if (res.status === 403) throw new SemAcessoRetencao("Sem acesso");
  if (semSessao(res)) {
    sessaoExpirada();
    throw new Error("Sessão expirada");
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error || `HTTP ${res.status}`);
  }
  return res;
}

/** Paradas de 10+ min fora da base, de `de` a `ate` (AAAA-MM-DD, Salvador, `ate` incluído). */
export async function getRetencao(de: string, ate: string): Promise<RetencaoApi> {
  return (await getRetencaoBruta(`/frota/retencao?de=${de}&ate=${ate}`)).json();
}

/** A sessão alcança a análise? (atalho na aba Frota). */
export async function temAcessoRetencao(): Promise<boolean> {
  try {
    await getRetencaoBruta("/frota/retencao/acesso");
    return true;
  } catch {
    return false;
  }
}
