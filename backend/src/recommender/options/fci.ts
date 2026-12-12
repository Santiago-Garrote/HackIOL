import type { Option, RecommendResponse } from "../../contracts.js";
import type { McpClient } from "../../mcp/types.js";
import { addStep } from "../../traces/store.js";

type Intent = RecommendResponse["intent"];

/** Fondo de `get_fci_funds`. No trae rendimientos: salen de la historia de la cuotaparte. */
interface FciFund {
  description: string;
  fciType: string;
  asset: string;
  market: string;
  currency: string;
  operable: boolean;
}

/** Barra diaria de `get_price_history`: en un FCI, `close` es el valor de la cuotaparte. */
interface Bar {
  date: string;
  close: number;
}

/** Ventana de historia que pedimos: el rendimiento se mide sobre los últimos 7 a 30 días. */
const WINDOW_DAYS = 30;
const MIN_SPAN_DAYS = 7;
const DAY_MS = 86_400_000;

/**
 * FCI money market en pesos (#69): fondo `plazo_fijo_pesos` de `get_fci_funds`, operable y en ARS.
 * El rendimiento es la TNA implícita en la cuotaparte de los últimos 7 a 30 días (`get_price_history`),
 * proyectada al plazo del pedido. Se prueba fondo por fondo en el orden de IOL hasta uno con historia;
 * si ninguno tiene, devuelve `null` y lo explica en la traza.
 *
 * `today` (YYYY-MM-DD) fija la ventana; por defecto, la fecha de hoy en Argentina.
 */
export async function buildFciOption(
  intent: Intent,
  mcp: McpClient,
  traceId: string,
  today: string = todayArt(),
): Promise<Option | null> {
  const amount = intent.amount.amount;
  const days = intent.termDays;

  if (intent.amount.currency !== "ARS") return skip(traceId, "el FCI money market en pesos necesita un monto en ARS");
  if (!Number.isInteger(days) || days < 1) return skip(traceId, `plazo inválido (${days} días)`);
  if (!(amount > 0)) return skip(traceId, "monto inválido");

  let funds: FciFund[];
  try {
    const res = unwrap(await mcp.callTool("get_fci_funds", { fci_type: "plazo_fijo_pesos" }));
    funds = Array.isArray(res) ? res.filter(isFund).filter((f) => f.operable && f.currency === "ARS") : [];
  } catch (err) {
    return skip(traceId, "no se pudo consultar la lista de FCI", String(err));
  }
  if (funds.length === 0) return skip(traceId, "IOL no lista FCI money market en pesos operables");

  const fromDate = shiftDate(today, -WINDOW_DAYS);
  const tried: Array<{ asset: string; reason: string }> = [];
  for (const fund of funds) {
    let bars: Bar[];
    try {
      const res = await mcp.callTool("get_price_history", {
        symbol: fund.asset,
        market: fund.market || "BCBA",
        from_date: fromDate,
        to_date: today,
      });
      bars = readBars(res);
    } catch (err) {
      tried.push({ asset: fund.asset, reason: `falló get_price_history: ${String(err)}` });
      continue;
    }
    const yieldInfo = impliedTna(bars);
    if (!yieldInfo) {
      tried.push({ asset: fund.asset, reason: `sin historia suficiente de la cuotaparte (${bars.length} barras)` });
      continue;
    }
    return buildOption(fund, yieldInfo, amount, days, traceId, tried);
  }
  return skip(traceId, "ningún FCI money market tiene historia de la cuotaparte para medir el rendimiento", { tried });
}

function buildOption(
  fund: FciFund,
  y: { tna: number; first: Bar; last: Bar; spanDays: number },
  amount: number,
  days: number,
  traceId: string,
  tried: Array<{ asset: string; reason: string }>,
): Option {
  addStep(
    traceId,
    "data",
    `FCI ${fund.asset}: cuotaparte de ${y.first.close} (${y.first.date}) a ${y.last.close} (${y.last.date}), TNA implícita ${pct(y.tna)}`,
    { fund, first: y.first, last: y.last, spanDays: y.spanDays, tna: y.tna, ...(tried.length ? { skippedFunds: tried } : {}) },
  );

  const interest = amount * y.tna * (days / 365);
  const finalAmount = round2(amount + interest);
  const netResult = round2(finalAmount - amount);
  const plazo = days === 1 ? "1 día" : `${days} días`;

  const option: Option = {
    id: "opt-fci",
    kind: "fci",
    instrument: fund.asset,
    title: `FCI money market ${fund.description}`,
    amount: { currency: "ARS", amount },
    termDays: days,
    finalAmount: { currency: "ARS", amount: finalAmount },
    netResult: { currency: "ARS", amount: netResult },
    tna: y.tna,
    fees: { currency: "ARS", amount: 0 },
    riskLevel: "bajo",
    risks: [
      "Liquidez inmediata: podés rescatar cuando quieras, pero la tasa no es fija y cambia día a día.",
      `El rendimiento pasado no asegura el futuro: la TNA sale de los últimos ${y.spanDays} días de la cuotaparte.`,
      "El resultado es antes de impuestos.",
    ],
    explanation:
      `Suscribís ${ars(amount)} en ${fund.description}, un fondo de dinero en pesos que podés rescatar en el día. ` +
      `En los últimos ${y.spanDays} días su cuotaparte rindió a una tasa nominal anual de ${pct(y.tna)}. ` +
      `Si sigue igual, en ${plazo} tendrías ${ars(finalAmount)} (ganás ${ars(netResult)}), antes de impuestos.`,
    // El contrato todavía no tiene un OrderIntent de FCI: se describe como suscripción en BCBA a t0.
    order: { type: "order", symbol: fund.asset, market: "BCBA", side: "buy", amount, settlementTerm: "t0" },
    traceId,
  };

  addStep(traceId, "reasoning", `FCI ${fund.asset}: ${ars(amount)} → ${ars(finalAmount)} en ${plazo}`, {
    tna: y.tna,
    interest: round2(interest),
    fees: 0,
  });
  return option;
}

/**
 * TNA implícita entre la última cuotaparte y la más vieja dentro de los últimos 30 días.
 * `null` si no hay al menos 7 días de historia con valores positivos.
 */
export function impliedTna(bars: Bar[]): { tna: number; first: Bar; last: Bar; spanDays: number } | null {
  const valid = bars.filter((b) => b.close > 0 && /^\d{4}-\d{2}-\d{2}/.test(b.date)).sort((a, b) => a.date.localeCompare(b.date));
  const last = valid.at(-1);
  if (!last) return null;
  const first = valid.find((b) => daysBetween(b.date, last.date) <= WINDOW_DAYS);
  if (!first) return null;
  const spanDays = daysBetween(first.date, last.date);
  if (spanDays < MIN_SPAN_DAYS) return null;
  const tna = (last.close / first.close - 1) * (365 / spanDays);
  return { tna: Math.round(tna * 1e6) / 1e6, first, last, spanDays };
}

function readBars(res: unknown): Bar[] {
  const raw = isRecord(res) ? (res.bars ?? (isRecord(res.result) ? res.result.bars : res.result)) : res;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isRecord)
    .filter((b) => typeof b.date === "string" && typeof b.close === "number")
    .map((b) => ({ date: b.date as string, close: b.close as number }));
}

function skip(traceId: string, reason: string, detail?: unknown): null {
  addStep(traceId, "alternatives", `FCI descartado: ${reason}`, detail);
  return null;
}

function unwrap(res: unknown): unknown {
  return isRecord(res) && "result" in res ? res.result : res;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isFund(v: unknown): v is FciFund {
  return isRecord(v) && typeof v.asset === "string" && typeof v.description === "string";
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / DAY_MS);
}

function shiftDate(isoDate: string, days: number): string {
  return new Date(Date.parse(isoDate) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Fecha de hoy en Argentina (UTC-3), YYYY-MM-DD. */
function todayArt(): string {
  return new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

const arsFormat = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ars = (n: number) => `$${arsFormat.format(n)}`;

/** 0.187 → "18,7%". */
const pct = (rate: number) => `${new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 }).format(rate * 100)}%`;
