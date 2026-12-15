import { lazy, Suspense, useState, useMemo, useRef, useEffect } from "react";
import UpasView from "./UpasView";
import type { HospitalData, CaseRow, IntelRow } from "../lib/types";
import {
  HOSPITALS,
  SM,
  TUTORIAL_STEPS,
  getIntelType,
} from "../lib/constants";
import { scoreToColor, NEUTRAL_STYLE } from "../lib/colors";
import { generateTutorialData, type TutorialDataResult } from "../lib/tutorialData";
import { useHospitals } from "../hooks/useHospitals";
import { useCreateCase, useRemoveCase, useUpdateCase } from "../hooks/useCases";
import { useIntel, useCreateIntel, useRemoveIntel } from "../hooks/useIntel";
import { useChefia, useCreateChefia, useRemoveChefia, useUpdateChefia, usePinDispensado } from "../hooks/useChefia";
import HospitalCard from "./HospitalCard";
import OperatorGate from "./OperatorGate";
import NewCaseModal, { type CaseFormInput } from "./NewCaseModal";
import IntelModal from "./IntelModal";
import ChefiaModal from "./ChefiaModal";
import ReportModal from "./ReportModal";
import ConfirmDialog from "./ConfirmDialog";
import PinDialog from "./PinDialog";
import Tutorial from "./Tutorial";
import SummaryDrawer from "./SummaryDrawer";
import EncaminharView from "./EncaminharView";
import FrotaView from "./frota/FrotaView";
import AlertasFrota from "./frota/AlertasFrota";
const DetalheViatura = lazy(() => import("./frota/DetalheViatura"));
import type { Foco } from "./frota/MapaFrota";
import { useFrota, useAlertasFrota } from "../hooks/useFrota";

function fmt(ts: string): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function fAgo(ts: string): string {
  const m = Math.floor((Date.now() - new Date(ts).getTime()) / 60000);
  if (m < 0) return "";
  if (m < 60) return `${m}min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r > 0 ? `${h}h${String(r).padStart(2, "0")}` : `${h}h`;
}

const NO_INFO_GERAL_ORDER = [
  "municipal",
  "hgrs",
  "suburbio",
  "hgesf",
  "hge",
  "eladio",
  "metropolitano",
  "menandro",
] as const;

const NO_INFO_GERAL_ORDER_INDEX: Record<string, number> = Object.fromEntries(
  NO_INFO_GERAL_ORDER.map((id, idx) => [id, idx])
);

function isNoInfoHospital(h: HospitalData): boolean {
  return h.total === 0 && h.intel.length === 0;
}

function compareHospitals(a: HospitalData, b: HospitalData): number {
  const aNoInfo = isNoInfoHospital(a);
  const bNoInfo = isNoInfoHospital(b);

  if (aNoInfo !== bNoInfo) return aNoInfo ? -1 : 1;

  if (aNoInfo && bNoInfo && a.cat === "geral" && b.cat === "geral") {
    const aIdx = NO_INFO_GERAL_ORDER_INDEX[a.id] ?? Number.MAX_SAFE_INTEGER;
    const bIdx = NO_INFO_GERAL_ORDER_INDEX[b.id] ?? Number.MAX_SAFE_INTEGER;
    if (aIdx !== bIdx) return aIdx - bIdx;
  }

  return b.score - a.score;
}

const Badge = ({
  v,
  children,
}: {
  v: "aceito" | "zero";
  children: React.ReactNode;
}) => {
  const s =
    v === "aceito"
      ? { bg: "#dcfce7", c: "#166534", b: "#86efac" }
      : { bg: "#fee2e2", c: "#991b1b", b: "#fca5a5" };
  return (
    <span
      className="inline-flex items-center px-2 py-[2px] text-xs font-extrabold rounded-[5px] whitespace-nowrap"
      style={{
        backgroundColor: s.bg,
        color: s.c,
        border: `1.5px solid ${s.b}`,
      }}
    >
      {children}
    </span>
  );
};

// Abas do painel. "destino" fica logo depois do semáforo porque é a mesma
// pergunta vista de outro ângulo: o semáforo diz quem está aceitando agora, o
// destino diz quem PODE receber este paciente e a que distância.
const TAB_LABELS = [
  ["semaphore", "Semáforo"],
  ["destino", "Destino"],
  ["timeline", "Casos"],
  ["upas", "UPAs"],
  ["frota", "Frota"],
] as const;
const TABS = TAB_LABELS.map(([k]) => k);
type Tab = (typeof TAB_LABELS)[number][0];

export default function Dashboard() {
  // API data
  const { data: hospitalsData, isLoading, error } = useHospitals();
  const { data: allIntel = [] } = useIntel();
  const { data: chefiaAlerts = [] } = useChefia();
  const semPin = usePinDispensado(); // chefe na Mesa da 2031: sem PIN
  const createCase = useCreateCase();
  const updateCase = useUpdateCase();
  const removeCase = useRemoveCase();
  const createIntel = useCreateIntel();
  const removeIntel = useRemoveIntel();
  const createChefia = useCreateChefia();
  const removeChefia = useRemoveChefia();
  const updateChefia = useUpdateChefia();
  // Frota: lida em todas as abas, porque o aviso de 40 min não espera ninguém
  // abrir a aba.
  const frota = useFrota();
  const { alertas: alertasFrota, pendentes: avisosFrota, pendentesFora: foraFrota, ciente: frotaCiente } =
    useAlertasFrota(frota.data?.viaturas, frota.data?.limites.foraCercaMin);
  const [focoFrota, setFocoFrota] = useState<Foco | null>(null);
  // Detalhe da viatura (modal): abre do mapa, da tabela de hospitais e dos avisos, em qualquer aba.
  const [detalheFrota, setDetalheFrota] = useState<string | null>(null);

  // UI state
  const [selH, setSelH] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [editingCase, setEditingCase] = useState<CaseRow | null>(null);
  const [showIntel, setShowIntel] = useState(false);
  const [showChefia, setShowChefia] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [editingChefia, setEditingChefia] = useState<typeof chefiaAlerts[number] | null>(null);
  const [op, setOp] = useState(() => localStorage.getItem("tabela:op") || "");
  // A aba vem só do endereço (?tab=... ou /tabela/destino); sem nada, Semáforo.
  // Não lembrar a última aba: /tabela sempre abre no Semáforo.
  const [tab, setTab] = useState<Tab>(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("tab")
      ?? window.location.pathname.slice(import.meta.env.BASE_URL.length);
    return (TABS as readonly string[]).includes(fromUrl) ? (fromUrl as Tab) : "semaphore";
  });
  const [confirm, setConfirm] = useState<{
    msg: string;
    detail?: string;
    onConfirm: () => void;
  } | null>(null);

  // PIN da chefia — ação pendente de autorização (apagar ou editar alerta)
  const [pinAction, setPinAction] = useState<
    | { kind: "delete"; id: number; detail: string }
    | { kind: "edit"; id: number; data: { mensagem: string; autor: string }; detail: string }
    | null
  >(null);
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinBusy, setPinBusy] = useState(false);
  // Cache em memória do último PIN válido (some ao recarregar a página)
  const chefiaPinCache = useRef("");

  // Summary drawer state — persisted in localStorage
  const [showSummary, setShowSummary] = useState(
    () => localStorage.getItem("tabela:showSummary") === "true"
  );

  // Tutorial state
  const [tutActive, setTutActive] = useState(false);
  const [tutStep, setTutStep] = useState(0);
  const [tutorialData, setTutorialData] = useState<TutorialDataResult | null>(null);
  // Marca se o nome "Tutorial" foi atribuído automaticamente, para reverter ao sair
  const tutOpApplied = useRef(false);

  // Limpa nome "Tutorial" preso em clientes de sessões anteriores (bug antigo)
  useEffect(() => {
    if (op === "Tutorial") setOp("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist op, tab, showSummary to localStorage
  // Nunca persiste o nome enquanto o tutorial está ativo — evita vazar "Tutorial"
  useEffect(() => {
    if (!tutActive && op !== "Tutorial") localStorage.setItem("tabela:op", op);
  }, [op, tutActive]);
  // Cada aba com endereço próprio, para copiar e mandar. /tabela/destino e
  // /tabela/upas são páginas do portal (prévia de link própria no WhatsApp)
  // que voltam para /tabela/?tab=...; aqui só se reescreve a barra.
  useEffect(() => {
    const base = import.meta.env.BASE_URL;
    const url = tab === "destino" || tab === "upas" ? `${base}${tab}`
      : tab === "semaphore" ? base : `${base}?tab=${tab}`;
    history.replaceState(history.state, "", url + location.hash);
  }, [tab]);
  useEffect(() => { localStorage.setItem("tabela:showSummary", String(showSummary)); }, [showSummary]);

  // Derived data — substitui fonte quando tutorial ativo
  const effectiveData = tutActive && tutorialData
    ? tutorialData.hospitalsResponse
    : hospitalsData;
  const displayIntel = tutActive && tutorialData
    ? tutorialData.allIntel
    : allIntel;
  const hospitals = effectiveData?.hospitals ?? [];
  const timelineCases = effectiveData?.timelineCases ?? [];

  const geral = useMemo(
    () =>
      hospitals
        .filter((h) => h.cat === "geral")
        .sort(compareHospitals),
    [hospitals]
  );
  const psiq = useMemo(
    () =>
      hospitals
        .filter((h) => h.cat === "psiq")
        .sort(compareHospitals),
    [hospitals]
  );
  const infecto = useMemo(
    () => hospitals.filter((h) => h.cat === "infecto").sort(compareHospitals),
    [hospitals]
  );

  const sel = hospitals.find((h) => h.id === selH);
  const detailRef = useRef<HTMLDivElement>(null);
  const prevSelH = useRef<string | null>(null);

  // Exit animation: keep previous hospital visible while fading out
  const [visibleH, setVisibleH] = useState<string | null>(null);
  const [detailPhase, setDetailPhase] = useState<"enter" | "exit" | null>(null);

  useEffect(() => {
    if (selH) {
      // Opening or switching
      setVisibleH(selH);
      setDetailPhase("enter");
      // Scroll into view after paint
      requestAnimationFrame(() => {
        if (detailRef.current) {
          detailRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      });
    } else if (prevSelH.current && !selH) {
      // Closing — play exit then unmount
      setDetailPhase("exit");
      const timer = setTimeout(() => {
        setVisibleH(null);
        setDetailPhase(null);
      }, 300);
      return () => clearTimeout(timer);
    }
    prevSelH.current = selH;
  }, [selH]);

  const visibleSel = hospitals.find((h) => h.id === visibleH);
  const detailClass = detailPhase === "enter" ? "detail-enter" : detailPhase === "exit" ? "detail-exit" : "";

  const semaphoreCases = useMemo(() => {
    const rst = effectiveData?.resetTimestamp ?? 0;
    return (effectiveData?.timelineCases ?? []).filter(
      (c) => c.ativo && new Date(c.timestamp).getTime() >= rst
    );
  }, [effectiveData]);

  const totC = semaphoreCases.length;
  const totZ = semaphoreCases.filter((c) => c.situacao === "ZERO").length;
  const txG = totC > 0 ? Math.round(((totC - totZ) / totC) * 100) : 0;

  const noOp = !op.trim();

  // Tutorial handlers
  const startTutorial = () => {
    setTutorialData(generateTutorialData());
    setTutStep(0);
    setTutActive(true);
    setSelH(null);
    setTab("semaphore");
    if (!op.trim()) {
      setOp("Tutorial");
      tutOpApplied.current = true;
    }
  };
  const endTutorial = () => {
    setTutActive(false);
    setTutStep(0);
    setSelH(null);
    setTab("semaphore");
    setTutorialData(null);
    // Reverte o nome "Tutorial" atribuído automaticamente ao iniciar
    if (tutOpApplied.current) {
      setOp("");
      tutOpApplied.current = false;
    }
  };
  const tutNavigate = (idx: number) => {
    const step = TUTORIAL_STEPS[idx];
    setTutStep(idx);
    setSelH(step.selectHospital || null);
    setTab(step.tab || "semaphore");
  };
  const tutNext = () =>
    tutNavigate(Math.min(tutStep + 1, TUTORIAL_STEPS.length - 1));
  const tutPrev = () => tutNavigate(Math.max(0, tutStep - 1));

  // Case removal with confirmation
  const handleRemoveCase = (c: CaseRow) => {
    if (tutActive) return; // não mutamos nada no tutorial
    const hosp = HOSPITALS.find((h) => h.id === c.hospitalId);
    setConfirm({
      msg: `Remover esta regulação de ${hosp?.name || c.hospitalId}?`,
      detail: `${fmt(c.timestamp)} · ${c.situacao === "ACEITO" ? "✅ Aceito" : "🚫 Vaga Zero"} · ${c.caso || "Sem caso"} · MR: ${c.mr || "—"} · OC: ${c.oc || "—"}`,
      onConfirm: () => {
        if (!op.trim()) return;
        removeCase.mutate({ id: c.id, removidoPor: op });
        setConfirm(null);
      },
    });
  };

  const handleOpenEditCase = (c: CaseRow) => {
    if (tutActive || !c.ativo) return;
    setEditingCase(c);
    setShowNew(true);
  };

  // Remoção de alerta da chefia — bloqueia tutorial, exige operador identificado
  // (sem fallback "sistema") e PIN da chefia (validado no servidor).
  const handleRemoveChefia = (a: typeof chefiaAlerts[number]) => {
    if (tutActive) return; // nunca mutar dados reais no tutorial
    if (!op.trim()) return; // exige nome real — remove o fallback "sistema"
    setPinError(null);
    setPinAction({
      kind: "delete",
      id: a.id,
      detail: `Remover: ${a.autor} · ${fmt(a.timestamp)} · ${a.mensagem}`,
    });
  };

  // Executa a ação pendente (apagar/editar) usando o PIN informado.
  const submitPin = async (pin: string) => {
    if (!pinAction || !op.trim()) return;
    setPinBusy(true);
    setPinError(null);
    try {
      if (pinAction.kind === "delete") {
        await removeChefia.mutateAsync({ id: pinAction.id, removidoPor: op, pin });
      } else {
        await updateChefia.mutateAsync({ id: pinAction.id, data: pinAction.data, pin });
        setEditingChefia(null);
        setShowChefia(false);
      }
      chefiaPinCache.current = pin; // guarda o PIN válido p/ próximas ações da sessão
      setPinAction(null);
    } catch (e) {
      chefiaPinCache.current = ""; // PIN pode estar errado — não reaproveita
      setPinError(e instanceof Error ? e.message : "Falha ao validar o PIN");
    } finally {
      setPinBusy(false);
    }
  };

  // Chefe na Mesa da 2031: executa direto, sem abrir o diálogo do PIN. Se a API
  // recusar (erro), o diálogo aparece com a mensagem.
  const semPinDisparado = useRef<unknown>(null);
  useEffect(() => {
    if (!semPin || !pinAction || pinBusy || pinError) return;
    if (semPinDisparado.current === pinAction) return;
    semPinDisparado.current = pinAction;
    void submitPin("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [semPin, pinAction, pinBusy, pinError]);

  const handleSubmitCase = (data: CaseFormInput) => {
    if (!op.trim()) return;

    if (editingCase) {
      updateCase.mutate({
        id: editingCase.id,
        data: {
          ...data,
          atualizadoPor: op,
        },
      });
    } else {
      createCase.mutate({
        ...data,
        criadoPor: op,
      });
    }

    setShowNew(false);
    setEditingCase(null);
  };

  const handleCloseCaseModal = () => {
    setShowNew(false);
    setEditingCase(null);
  };

  const Grid = ({ hospitals }: { hospitals: HospitalData[] }) => (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-7">
      {hospitals.map((h) => (
        <HospitalCard
          key={h.id}
          h={h}
          onSelect={setSelH}
          isSel={selH === h.id}
          highlight={
            tutActive && TUTORIAL_STEPS[tutStep]?.target === `hospital-${h.id}`
          }
        />
      ))}
    </div>
  );

  const SH = ({
    icon,
    label,
    n,
  }: {
    icon: string;
    label: string;
    n: number;
  }) => (
    <div className="flex items-center gap-2 mb-3">
      <span className="text-xl">{icon}</span>
      <h2 className="m-0 text-base font-black">{label}</h2>
      <span className="text-xs text-slate-400 font-semibold">({n})</span>
    </div>
  );

  /** Conteúdo interno do painel de detalhes — reutilizado em geral/psiq/infecto */
  const DetailContent = ({ h }: { h: HospitalData }) => (
    <>
      <div className="flex items-center gap-3 mb-4">
        <div
          className="w-2 h-11 rounded"
          style={{ backgroundColor: scoreToColor(h.score).bd }}
        />
        <div className="flex-1">
          <h3 className="m-0 text-xl font-black">{h.name}</h3>
          <span className="text-[13px] text-slate-500">
            {h.total} regulações ·
            Taxa:{" "}
            {h.taxa !== null
              ? `${Math.round(h.taxa * 100)}%`
              : "N/A"}
          </span>
        </div>
        <button
          onClick={() => setSelH(null)}
          className="bg-transparent border-none cursor-pointer text-[22px] text-slate-400"
        >
          ✕
        </button>
      </div>

      {/* Active intel */}
      {h.intel.length > 0 && (
        <div data-tutorial-id="detail-intel" className="mb-[14px]">
          <div className="text-[11px] font-extrabold text-slate-600 mb-[6px] uppercase">
            Intel ativa
          </div>
          {h.intel.map((i) => {
            const t = getIntelType(i.tipo);
            return (
              <div
                key={i.id}
                className="flex items-center gap-2 p-[10px] rounded-lg mb-1"
                style={{
                  backgroundColor: t.bg,
                  border: `1px solid ${t.bd}`,
                }}
              >
                <span className="text-[15px]">{t.icon}</span>
                <div className="flex-1">
                  <div
                    className="text-[13px] font-bold"
                    style={{ color: t.color }}
                  >
                    {t.label}
                    {i.nota ? `: ${i.nota}` : ""}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {i.autor} · {fmt(i.timestamp)} (
                    {fAgo(i.timestamp)} atrás)
                  </div>
                </div>
                <OperatorGate operador={op}>
                  <button
                    onClick={() => {
                      if (tutActive) return;
                      op.trim() &&
                        removeIntel.mutate({
                          id: i.id,
                          removidoPor: op,
                        });
                    }}
                    className="px-[10px] py-1 text-[11px] rounded-[10px] bg-red-50 text-red-700 border border-red-300 font-bold cursor-pointer"
                  >
                    ✕ Remover
                  </button>
                </OperatorGate>
              </div>
            );
          })}
        </div>
      )}

      {/* Removed intel log */}
      {(() => {
        const rm = displayIntel.filter(
          (i) => !i.ativo && i.hospitalId === h.id
        );
        if (!rm.length) return null;
        return (
          <div className="mb-[14px] p-[10px] rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-[10px] font-extrabold text-slate-400 uppercase mb-1">
              Histórico de remoções
            </div>
            {rm.map((i) => {
              const t = getIntelType(i.tipo);
              return (
                <div
                  key={i.id}
                  className="text-[11px] text-slate-400 mb-[2px]"
                >
                  <span className="line-through">
                    {t.icon} {t.label}
                    {i.nota ? `: ${i.nota}` : ""} (
                    {i.autor} às {fmt(i.timestamp)})
                  </span>
                  <span className="font-bold text-slate-500">
                    {" "}
                    → removido por {i.removidoPor} às{" "}
                    {i.removidoEm
                      ? fmt(i.removidoEm)
                      : "?"}
                  </span>
                </div>
              );
            })}
          </div>
        );
      })()}

      {/* Cases table */}
      <div data-tutorial-id="detail-cases" className="overflow-x-auto">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="border-b-2 border-slate-200">
              {[
                "Hora",
                "Resultado",
                "Caso",
                "MR",
                "Médico",
                "OC",
                "",
              ].map((c) => (
                <th
                  key={c}
                  className="text-left p-2 text-slate-500 font-bold text-[11px] uppercase"
                >
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...h.cases]
              .sort(
                (a, b) =>
                  new Date(b.timestamp).getTime() -
                  new Date(a.timestamp).getTime()
              )
              .map((c) => (
                <tr
                  key={c.id}
                  className="border-b border-slate-100"
                >
                  <td className="p-2 font-bold">
                    {fmt(c.timestamp)}
                  </td>
                  <td className="p-2">
                    {c.situacao === "ACEITO" ? (
                      <Badge v="aceito">
                        ✅ Aceito
                      </Badge>
                    ) : (
                      <Badge v="zero">
                        🚫 Vaga Zero
                      </Badge>
                    )}
                  </td>
                  <td className="p-2 max-w-[200px]">
                    {c.caso || "—"}
                  </td>
                  <td className="p-2">{c.mr || "—"}</td>
                  <td className="p-2">
                    {c.medico || "—"}
                  </td>
                  <td className="p-2 text-slate-400">
                    {c.oc || "—"}
                  </td>
                  <td className="p-[6px]">
                    <OperatorGate operador={op}>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() =>
                            handleOpenEditCase(c)
                          }
                          className="bg-transparent border border-blue-300 rounded-md text-blue-700 cursor-pointer py-[3px] px-2 text-xs font-bold"
                        >
                          ✎
                        </button>
                        <button
                          onClick={() =>
                            handleRemoveCase(c)
                          }
                          className="bg-transparent border border-red-300 rounded-md text-red-600 cursor-pointer py-[3px] px-2 text-xs font-bold"
                        >
                          ✕
                        </button>
                      </div>
                    </OperatorGate>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {/* Removed cases log */}
      {(() => {
        const rm = (effectiveData?.timelineCases ?? []).filter(
          (c) => !c.ativo && c.hospitalId === h.id
        );
        if (!rm.length) return null;
        return (
          <div className="mt-3 p-[10px] rounded-lg bg-red-50 border border-red-200">
            <div className="text-[10px] font-extrabold text-red-700 uppercase mb-1">
              Casos removidos
            </div>
            {rm.map((c) => (
              <div
                key={c.id}
                className="text-[11px] text-slate-400 mb-[2px]"
              >
                <span className="line-through">
                  {fmt(c.timestamp)} · {c.situacao} ·{" "}
                  {c.caso || "—"} · MR: {c.mr || "—"}
                </span>
                <span className="font-bold text-red-700">
                  {" "}
                  → removido por {c.removidoPor} às{" "}
                  {c.removidoEm
                    ? fmt(c.removidoEm)
                    : "?"}
                </span>
              </div>
            ))}
          </div>
        );
      })()}
    </>
  );

  if (isLoading && !tutActive) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-lg text-slate-500 font-semibold">
          Carregando painel...
        </div>
      </div>
    );
  }

  if (error && !tutActive) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-lg text-red-600 font-semibold">
          Erro ao carregar dados. Verifique a conexão com o servidor.
        </div>
      </div>
    );
  }

  return (
    <div className="font-sans bg-slate-50 h-screen flex flex-col text-slate-900 overflow-hidden">
      {/* HEADER */}
      <header
        className="px-6 py-3 flex items-center justify-between flex-wrap gap-[10px] sticky top-0 z-[100] shadow-lg"
        style={{
          background: tutActive
            ? "linear-gradient(135deg, #5b21b6 0%, #3b0764 100%)"
            : "linear-gradient(135deg, #1e3a5f 0%, #0f172a 100%)",
        }}
      >
        <div>
          <div className="text-slate-400 text-[10px] font-bold tracking-[0.12em] uppercase">
            Regulação SAMU · Salvador{" "}
            {tutActive && (
              <span className="text-purple-300">· MODO TUTORIAL</span>
            )}
          </div>
          <h1 className="text-white text-xl font-black m-0">
            Painel de Vagas
          </h1>
        </div>
        <div className="flex gap-2 items-center flex-wrap">
          {/* Operator input */}
          <div className="relative">
            <input
              placeholder="Seu nome"
              value={op}
              onChange={(e) => setOp(e.target.value)}
              className="py-[5px] px-[10px] rounded-md text-xs text-white w-[120px] outline-none"
              style={{
                border: noOp
                  ? "1.5px solid #f59e0b"
                  : "1px solid #ffffff33",
                backgroundColor: noOp ? "#78350f44" : "#ffffff15",
              }}
            />
            {noOp && (
              <div className="absolute top-full left-0 mt-1 text-[10px] text-amber-400 font-bold whitespace-nowrap">
                ← Obrigatório para registrar
              </div>
            )}
          </div>

          {/* Tab switcher */}
          <div data-tutorial-id="tab-switcher" className="flex gap-[2px] bg-white/[.15] rounded-lg p-[3px]">
            {TAB_LABELS.map(([k, l]) => (
              <button
                key={k}
                onClick={() => setTab(k)}
                className="py-[5px] px-[14px] rounded-md border-none text-xs font-bold cursor-pointer"
                style={{
                  backgroundColor:
                    tab === k ? "#fff" : "transparent",
                  color: tab === k ? "#0f172a" : "#94a3b8",
                }}
              >
                {l}
                {k === "frota" && alertasFrota.length > 0 && (
                  <span
                    className="ml-[6px] inline-flex items-center justify-center min-w-[16px] h-[16px] px-[4px] rounded-full text-[10px] font-black text-white"
                    style={{ backgroundColor: "#dc2626" }}
                    title={`${alertasFrota.length} viatura(s) há 40 min ou mais em hospital`}
                  >
                    {alertasFrota.length}
                  </span>
                )}
              </button>
            ))}
          </div>

          <OperatorGate operador={op}>
            <button
              data-tutorial-id="btn-intel"
              onClick={() => { if (!tutActive) setShowIntel(true); }}
              className="py-[7px] px-[14px] text-xs rounded-[10px] border-none bg-amber-500 text-amber-900 font-bold cursor-pointer"
            >
              ⚠ Alertas
            </button>
          </OperatorGate>
          <button
            onClick={() => { if (!tutActive) setShowChefia(true); }}
            className="py-[7px] px-[14px] text-xs rounded-[10px] border-none font-bold cursor-pointer relative"
            style={{ backgroundColor: "#dc2626", color: "#fff" }}
          >
            🚨 Chefia
            {chefiaAlerts.filter((a) => a.ativo).length > 0 && (
              <span className="absolute -top-1 -right-1 w-[16px] h-[16px] rounded-full bg-white text-red-600 text-[9px] font-black flex items-center justify-center shadow">
                {chefiaAlerts.filter((a) => a.ativo).length}
              </span>
            )}
          </button>
          <OperatorGate operador={op}>
            <button
              data-tutorial-id="btn-new-case"
              onClick={() => {
                if (tutActive) return;
                setEditingCase(null);
                setShowNew(true);
              }}
              className="py-[7px] px-[14px] text-xs rounded-[10px] border-none bg-blue-700 text-white font-bold cursor-pointer"
            >
              + Caso
            </button>
          </OperatorGate>

          <button
            onClick={() => { if (!tutActive) setShowReport(true); }}
            className="py-[7px] px-[12px] text-xs rounded-lg border border-white/20 bg-white/[.12] text-slate-200 font-bold cursor-pointer"
            title="Gerar relatório do plantão"
          >
            📄 Relatório
          </button>

          <button
            onClick={() => setShowSummary((v) => !v)}
            className="py-[7px] px-[14px] text-xs rounded-lg border border-white/20 font-bold cursor-pointer transition-colors"
            style={{
              backgroundColor: showSummary ? "rgba(255,255,255,0.3)" : "rgba(255,255,255,0.1)",
              color: showSummary ? "#fff" : "#94a3b8",
            }}
          >
            📊 Resumo
          </button>

          {tutActive ? (
            <button
              onClick={endTutorial}
              className="py-[7px] px-[14px] text-xs rounded-lg border-2 border-purple-300 bg-purple-600/10 text-purple-200 font-bold cursor-pointer"
            >
              Sair Tutorial
            </button>
          ) : (
            <button
              onClick={startTutorial}
              className="py-[7px] px-[14px] text-xs rounded-lg border border-white/20 bg-white/[.15] text-slate-400 font-bold cursor-pointer"
            >
              📖 Tutorial
            </button>
          )}

          <a
            href="https://mnrs.com.br/"
            title="Voltar ao portal mnrs.com.br"
            className="py-[7px] px-[12px] text-xs rounded-lg border border-white/20 bg-white/[.12] text-slate-200 font-bold no-underline inline-flex items-center gap-[6px]"
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z" />
              <path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65" />
              <path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65" />
            </svg>
            Portal
          </a>
        </div>
      </header>

      {/* BODY = content + drawer side by side (desktop) or stacked (mobile) */}
      <div className="flex flex-col md:flex-row flex-1 overflow-hidden">
        {/* Left: main content */}
        <div className="flex-1 min-w-0 overflow-y-auto flex flex-col">

          {/* KPIs */}
          <div className="flex gap-[1px] bg-slate-200 border-b border-slate-200">
            {[
              { l: "Regulações", v: String(totC), c: "#1a56db" },
              { l: "Vagas Zero", v: String(totZ), c: "#dc2626" },
              {
                l: "Taxa aceite",
                v: `${txG}%`,
                c: txG >= 60 ? "#16a34a" : "#ca8a04",
              },
              {
                l: "Aceitando",
                v: `${geral.filter((h) => h.sem === "green").length}/${geral.length}`,
                c: "#16a34a",
              },
            ].map((k, i) => (
              <div
                key={i}
                className="flex-1 py-[10px] px-4 bg-white flex items-baseline gap-2"
              >
                <span
                  className="text-2xl font-black"
                  style={{ color: k.c }}
                >
                  {k.v}
                </span>
                <span className="text-[11px] font-semibold text-slate-500 uppercase">
                  {k.l}
                </span>
              </div>
            ))}
          </div>

          {/* MAIN */}
          <div className="px-6 py-[18px] max-w-[1400px] mx-auto w-full">

            {/* CHEFIA ALERT BANNER — glass, inside content column */}
            {chefiaAlerts.filter((a) => a.ativo).length > 0 && (
              <div className="mb-[14px] space-y-2">
                {chefiaAlerts
                  .filter((a) => a.ativo)
                  .map((a) => (
                    <div
                      key={a.id}
                      className="flex items-start gap-[10px] w-full rounded-[10px] border border-red-200 px-4 py-[10px] backdrop-blur"
                      style={{ backgroundColor: "rgba(220, 38, 38, 0.07)" }}
                    >
                      <span className="text-base leading-none mt-[2px] flex-shrink-0">🚨</span>
                      <div className="flex-1 min-w-0">
                        <span className="text-[11px] font-black text-red-600 uppercase tracking-wide">
                          Alerta da chefia:{" "}
                        </span>
                        <span className="text-[13px] font-bold text-red-900 leading-snug">
                          {a.mensagem}
                        </span>
                        <div className="text-[10px] text-red-400 mt-[3px] font-semibold">
                          {a.autor} · {fmt(a.timestamp)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0 mt-[2px]">
                        <button
                          onClick={() => { setEditingChefia(a); setShowChefia(true); }}
                          className="text-blue-300 hover:text-blue-600 text-xs font-bold bg-transparent border border-blue-200 rounded-md px-[6px] py-[2px] cursor-pointer"
                          title="Editar alerta"
                        >
                          ✎
                        </button>
                        <button
                          onClick={() => handleRemoveChefia(a)}
                          disabled={noOp}
                          className="text-red-300 hover:text-red-600 text-xs font-bold bg-transparent border border-red-200 rounded-md px-[6px] py-[2px] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          title={noOp ? "Preencha seu nome para remover" : "Remover alerta"}
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            )}

            {tab === "frota" ? (
              <FrotaView
                painel={frota.data}
                carregando={frota.isLoading}
                erro={frota.error}
                foco={focoFrota}
                focar={(f) => setFocoFrota({ ...f, vez: Date.now() })}
                operador={op}
                onDetalhe={setDetalheFrota}
              />
            ) : tab === "upas" ? (
              <UpasView operador={op} />
            ) : tab === "destino" ? (
              <EncaminharView hospitals={hospitals} timelineCases={timelineCases} />
            ) : tab === "semaphore" ? (
              <>
                {/* Legend — gradient bar */}
                <div className="flex gap-4 mb-[18px] flex-wrap items-center py-2 px-[14px] bg-white rounded-[10px] border border-slate-200">
                  <span className="text-[11px] font-extrabold text-slate-600 uppercase">
                    Legenda:
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold" style={{ color: "hsl(0,85%,33%)" }}>Negando</span>
                    <div
                      className="w-36 h-[10px] rounded-full"
                      style={{
                        background: "linear-gradient(to right, hsl(0,85%,33%), hsl(12,80%,38%), hsl(30,72%,40%), hsl(45,68%,42%), hsl(55,65%,40%), hsl(75,62%,40%), hsl(110,70%,40%), hsl(140,75%,38%))",
                      }}
                    />
                    <span className="text-[11px] font-bold" style={{ color: "hsl(140,75%,30%)" }}>Aceitando</span>
                  </div>
                  <span className="text-[11px] text-slate-500">
                    🚫 vaga zero · 🚑 envio planejado · ⚠️ alerta
                  </span>
                </div>

                <div data-tutorial-id="section-geral">
                  <SH
                    icon="🏥"
                    label="Emergência Geral — para onde regular?"
                    n={geral.length}
                  />
                  <Grid hospitals={geral} />

                  {/* DETAIL PANEL — aparece logo abaixo dos cards gerais */}
                  {visibleSel && visibleSel.cat === "geral" && (
                    <div
                      ref={detailRef}
                      className={`bg-white border-2 border-slate-200 rounded-[14px] p-5 mb-6 shadow-sm origin-top ${detailClass}`}
                    >
                      <DetailContent h={visibleSel} />
                    </div>
                  )}
                </div>

                <div data-tutorial-id="section-specialty" className="grid grid-cols-2 gap-6">
                  <div>
                    <SH icon="🧠" label="Psiquiatria" n={psiq.length} />
                    <div className="flex flex-col gap-[10px]">
                      {psiq.map((h) => (
                        <HospitalCard
                          key={h.id}
                          h={h}
                          onSelect={setSelH}
                          isSel={selH === h.id}
                        />
                      ))}
                    </div>
                    {/* Detail panel psiq */}
                    {visibleSel && visibleSel.cat === "psiq" && (
                      <div
                        ref={detailRef}
                        className={`bg-white border-2 border-slate-200 rounded-[14px] p-5 mt-3 shadow-sm origin-top ${detailClass}`}
                      >
                        <DetailContent h={visibleSel} />
                      </div>
                    )}
                  </div>
                  <div>
                    <SH
                      icon="🦠"
                      label="Infectologia (HIV/TB)"
                      n={infecto.length}
                    />
                    <div className="flex flex-col gap-[10px]">
                      {infecto.map((h) => (
                        <HospitalCard
                          key={h.id}
                          h={h}
                          onSelect={setSelH}
                          isSel={selH === h.id}
                        />
                      ))}
                    </div>
                    {/* Detail panel infecto */}
                    {visibleSel && visibleSel.cat === "infecto" && (
                      <div
                        ref={detailRef}
                        className={`bg-white border-2 border-slate-200 rounded-[14px] p-5 mt-3 shadow-sm origin-top ${detailClass}`}
                      >
                        <DetailContent h={visibleSel} />
                      </div>
                    )}
                  </div>
                </div>
              </>
            ) : (
              /* TIMELINE TAB */
              <div className="bg-white rounded-[14px] border-2 border-slate-200 overflow-hidden">
                <div className="py-3 px-[18px] border-b-2 border-slate-200 flex justify-between">
                  <h2 className="m-0 text-[15px] font-extrabold">
                    Casos — últimas 24h
                  </h2>
                  <span className="text-xs text-slate-400">
                    {timelineCases.length} regulações
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-[13px]">
                    <thead>
                      <tr className="border-b-2 border-slate-200 bg-slate-50">
                        {[
                          "Hora",
                          "Hospital",
                          "Resultado",
                          "Caso",
                          "MR",
                          "Médico",
                          "OC",
                          "Ações",
                        ].map((c) => (
                          <th
                            key={c}
                            className="text-left py-[10px] px-3 text-slate-500 font-bold text-[11px] uppercase"
                          >
                            {c}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {[...timelineCases]
                        .sort(
                          (a, b) =>
                            new Date(b.timestamp).getTime() -
                            new Date(a.timestamp).getTime()
                        )
                        .map((c) => {
                          const hosp = HOSPITALS.find(
                            (hh) => hh.id === c.hospitalId
                          );
                          return (
                            <tr
                              key={c.id}
                              className="border-b border-slate-100"
                              style={{ opacity: c.ativo ? 1 : 0.4 }}
                            >
                              <td className="py-[10px] px-3 font-bold">
                                {fmt(c.timestamp)}
                              </td>
                              <td className="py-[10px] px-3 font-bold">
                                {hosp?.name}
                              </td>
                              <td className="py-[10px] px-3">
                                {c.situacao === "ACEITO" ? (
                                  <Badge v="aceito">✅ Aceito</Badge>
                                ) : (
                                  <Badge v="zero">🚫 Vaga Zero</Badge>
                                )}
                              </td>
                              <td className="py-[10px] px-3 max-w-[250px]">
                                {c.caso || "—"}
                              </td>
                              <td className="py-[10px] px-3">
                                {c.mr || "—"}
                              </td>
                              <td className="py-[10px] px-3">
                                {c.medico || "—"}
                              </td>
                              <td className="py-[10px] px-3 text-slate-400">
                                {c.oc || "—"}
                              </td>
                              <td className="py-[10px] px-3">
                                {c.ativo && (
                                  <OperatorGate operador={op}>
                                    <div className="flex items-center gap-1">
                                      <button
                                        onClick={() =>
                                          handleOpenEditCase(c)
                                        }
                                        className="bg-transparent border border-blue-300 rounded-md text-blue-700 cursor-pointer py-[3px] px-2 text-xs font-bold"
                                      >
                                        ✎
                                      </button>
                                      <button
                                        onClick={() =>
                                          handleRemoveCase(c)
                                        }
                                        className="bg-transparent border border-red-300 rounded-md text-red-600 cursor-pointer py-[3px] px-2 text-xs font-bold"
                                      >
                                        ✕
                                      </button>
                                    </div>
                                  </OperatorGate>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

        </div>{/* end left content */}

        {/* Right: summary drawer (inline, no overlap) */}
        <SummaryDrawer
          open={showSummary}
          onClose={() => setShowSummary(false)}
          hospitals={hospitals}
        />
      </div>{/* end flex body */}

      {/* MODALS */}
      {showNew && (
        <NewCaseModal
          operador={op}
          initialData={editingCase}
          title={editingCase ? "Editar Regulação" : "Registrar Regulação"}
          submitLabel={editingCase ? "Salvar" : "Registrar"}
          onSubmit={handleSubmitCase}
          onClose={handleCloseCaseModal}
        />
      )}

      {showIntel && (
        <IntelModal
          operador={op}
          allIntel={displayIntel}
          onSubmit={(data) => {
            createIntel.mutate(data);
          }}
          onRemove={(id) => {
            if (op.trim()) {
              removeIntel.mutate({ id, removidoPor: op });
            }
          }}
          onClose={() => setShowIntel(false)}
        />
      )}

      {showChefia && (
        <ChefiaModal
          operador={op}
          alerts={chefiaAlerts}
          editingAlert={editingChefia}
          onSubmit={(data) => {
            if (tutActive || !op.trim()) return;
            createChefia.mutate(data);
          }}
          onUpdate={(id, data) => {
            if (tutActive || !op.trim()) return;
            setPinError(null);
            setPinAction({ kind: "edit", id, data, detail: `Editar alerta: ${data.mensagem}` });
          }}
          onRemove={(id) => {
            if (tutActive || !op.trim()) return; // exige nome real — sem fallback "sistema"
            const a = chefiaAlerts.find((x) => x.id === id);
            setPinError(null);
            setPinAction({
              kind: "delete",
              id,
              detail: a ? `Remover: ${a.autor} · ${a.mensagem}` : "Remover alerta de chefia",
            });
          }}
          onClose={() => { setShowChefia(false); setEditingChefia(null); }}
        />
      )}

      {showReport && (
        <ReportModal
          operador={op}
          onClose={() => setShowReport(false)}
        />
      )}

      {confirm && (
        <ConfirmDialog
          msg={confirm.msg}
          detail={confirm.detail}
          onConfirm={confirm.onConfirm}
          onCancel={() => setConfirm(null)}
        />
      )}

      {pinAction && (!semPin || pinError) && (
        <PinDialog
          detail={pinAction.detail}
          initialPin={chefiaPinCache.current}
          error={pinError}
          busy={pinBusy}
          onConfirm={submitPin}
          onCancel={() => { setPinAction(null); setPinError(null); }}
        />
      )}

      {tutActive && (
        <Tutorial
          current={tutStep}
          onNext={tutNext}
          onPrev={tutPrev}
          onExit={endTutorial}
        />
      )}

      {!tutActive && (
        <AlertasFrota
          pendentes={avisosFrota}
          fora={foraFrota}
          alertaMin={frota.data?.limites.alertaMin ?? 40}
          onCiente={frotaCiente}
          onVer={(v) => {
            setTab("frota");
            if (v.posicao) setFocoFrota({ lat: v.posicao.lat, lng: v.posicao.lng, zoom: 17, vez: Date.now() });
          }}
          onDetalhe={(v) => setDetalheFrota(v.chave)}
        />
      )}

      {detalheFrota && (
        <Suspense fallback={null}>
          <DetalheViatura
            chave={detalheFrota}
            onClose={() => setDetalheFrota(null)}
            onVerNoMapa={(v) => {
              setTab("frota");
              if (v.posicao) setFocoFrota({ lat: v.posicao.lat, lng: v.posicao.lng, zoom: 17, vez: Date.now() });
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
