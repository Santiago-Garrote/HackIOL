import type { Option, RecommendResponse } from "../../contracts.js";
import type { McpClient } from "../../mcp/types.js";
import { addStep } from "../../traces/store.js";
import { FEE_UNKNOWN_PREFIX, FEE_UNKNOWN_TEXT, reportedFees } from "./fees.js";

type Intent = RecommendResponse["intent"];
type OrderMarket = Extract<Option["order"], { type: "order" }>["market"];

const MARKETS: readonly string[] = ["BCBA", "NYSE", "NASDAQ"] satisfies OrderMarket[];
const isMarket = (m: unknown): m is OrderMarket => typeof m === "string" && MARKETS.includes(m);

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
/** Cuántos fondos money market se miden como máximo (una `get_price_history` por fondo). */
export const MAX_FUNDS_MEASURED = 8;

/** Categoría de `fciType` que IOL usa para los fondos de dinero (money market): "plazo_fijo_pesos". */
export function isMoneyMarket(f: { fciType: string }): boolean {
  return /plazo_fijo|money|dinero/i.test(f.fciType ?? "");
}

/**
 * FCI money market en pesos (#69): de todos los fondos que lista `get_fci_funds`, los operables en ARS
 * de la categoría money market de IOL (`isMoneyMarket`). El rendimiento es la TNA implícita en la
 * cuotaparte de los últimos 7 a 30 días (`get_price_history`), proyectada al plazo del pedido. Se miden
 * hasta `MAX_FUNDS_MEASURED` fondos y gana el de mayor TNA que IOL valide; si ninguno tiene historia,
 * devuelve `null` y lo explica en la traza.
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

  let all: FciFund[];
  try {
    const res = unwrap(await mcp.callTool("get_fci_funds", {}));
    all = Array.isArray(res) ? res.filter(isFund) : [];
  } catch (err) {
    return skip(traceId, "no se pudo consultar la lista de FCI", String(err));
  }
  const types = [...new Set(all.map((f) => f.fciType))];
  const tried: Array<{ asset: string; reason: string }> = [];
  const funds = all.filter((f) => {
    if (!isMoneyMarket(f) || !f.operable || f.currency !== "ARS") return false;
    if (!isMarket(f.market)) {
      tried.push({ asset: f.asset, reason: `IOL no informó un mercado operable para el fondo (${String(f.market || "sin dato")})` });
      return false;
    }
    return true;
  });
  addStep(traceId, "data", `IOL lista ${all.length} FCI; ${funds.length} money market en pesos operables`, {
    tool: "get_fci_funds",
    types,
    candidates: funds.map((f) => f.asset),
  });
  if (funds.length === 0) return skip(traceId, "IOL no lista FCI money market en pesos operables", { types, tried });

  const fromDate = shiftDate(today, -WINDOW_DAYS);
  const measured = await Promise.all(
    funds.slice(0, MAX_FUNDS_MEASURED).map(async (fund) => {
      try {
        const bars = readBars(
          await mcp.callTool("get_price_history", { symbol: fund.asset, market: fund.market, from_date: fromDate, to_date: today }),
        );
        const y = impliedTna(bars);
        if (!y) tried.push({ asset: fund.asset, reason: `sin historia suficiente de la cuotaparte (${bars.length} barras)` });
        return y ? { fund, y } : null;
      } catch (err) {
        tried.push({ asset: fund.asset, reason: `falló get_price_history: ${String(err)}` });
        return null;
      }
    }),
  );
  if (funds.length > MAX_FUNDS_MEASURED) {
    tried.push(...funds.slice(MAX_FUNDS_MEASURED).map((f) => ({ asset: f.asset, reason: `no se midió (se miden los primeros ${MAX_FUNDS_MEASURED} que lista IOL)` })));
  }
  const ranked = measured.filter((m): m is NonNullable<typeof m> => m != null).sort((a, b) => b.y.tna - a.y.tna);
  for (const { fund, y } of ranked) {
    const check = await validateSubscription(mcp, fund.asset, amount);
    addStep(traceId, "data", `IOL respondió validate_fci_subscription para ${fund.asset}`, check.raw);
    if (check.kind === "rejected") {
      tried.push({ asset: fund.asset, reason: `IOL no validó la suscripción: ${check.reason}` });
      continue;
    }
    const others = ranked.filter((r) => r.fund !== fund).map((r) => ({ asset: r.fund.asset, tna: r.y.tna }));
    return buildOption(fund, y, amount, days, traceId, tried, check, others);
  }
  return skip(
    traceId,
    ranked.length
      ? "IOL no validó la suscripción a ningún FCI money market medido"
      : "ningún FCI money market tiene historia de la cuotaparte para medir el rendimiento",
    { tried },
  );
}

/** Lo que dijo `validate_fci_subscription`: comisión informada (o no), DDJJ pendiente o rechazo. */
type SubscriptionCheck =
  | { kind: "ok"; fees: number | undefined; raw: unknown }
  | { kind: "requires_ddjj"; raw: unknown }
  | { kind: "rejected"; reason: string; raw: unknown };

/**
 * Valida la suscripción en IOL (regla de CLAUDE.md: siempre `validate_*` antes de operar) y toma la
 * comisión de su respuesta. Sin validación no se muestra un costo inventado.
 */
async function validateSubscription(mcp: McpClient, asset: string, amount: number): Promise<SubscriptionCheck> {
  const res = await mcp.callTool("validate_fci_subscription", { asset, amount });
  const r = res && typeof res === "object" && "result" in res ? (res as { result: unknown }).result : res;
  const o = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
  if (o.requires_ddjj === true || o.status === "requires_ddjj") return { kind: "requires_ddjj", raw: o };
  const valid = o.valid !== false && o.status !== "invalid" && o.status !== "rejected" && o.status !== "error";
  if (!valid) {
    const reason =
      [o.messages, o.errors, o.message, o.error, o.detail, o.reason]
        .flatMap((v) => (Array.isArray(v) ? v : [v]))
        .map((v) => (typeof v === "string" ? v : v && typeof v === "object" ? ((v as { message?: string }).message ?? "") : ""))
        .filter(Boolean)
        .join(" ") || "sin detalle";
    return { kind: "rejected", reason, raw: o };
  }
  return { kind: "ok", fees: reportedFees(o) ?? undefined, raw: o };
}

function buildOption(
  fund: FciFund,
  y: { tna: number; first: Bar; last: Bar; spanDays: number },
  amount: number,
  days: number,
  traceId: string,
  tried: Array<{ asset: string; reason: string }>,
  check: Exclude<SubscriptionCheck, { kind: "rejected" }>,
  others: Array<{ asset: string; tna: number }> = [],
): Option {
  addStep(
    traceId,
    "data",
    `FCI ${fund.asset}: cuotaparte de ${y.first.close} (${y.first.date}) a ${y.last.close} (${y.last.date}), TNA implícita ${pct(y.tna)}`,
    {
      fund,
      first: y.first,
      last: y.last,
      spanDays: y.spanDays,
      tna: y.tna,
      reason: others.length ? `la mayor TNA de ${others.length + 1} fondos money market medidos` : "el único fondo money market con historia",
      ...(others.length ? { otherFunds: others } : {}),
      ...(tried.length ? { skippedFunds: tried } : {}),
    },
  );

  const fees = check.kind === "ok" ? (check.fees ?? 0) : 0;
  const feeNote =
    check.kind === "requires_ddjj"
      ? `${FEE_UNKNOWN_PREFIX}: ${FEE_UNKNOWN_TEXT}. IOL pide aceptar el reglamento del fondo (DDJJ) antes de informar el costo; no está restada.`
      : check.fees == null
        ? `${FEE_UNKNOWN_PREFIX}: IOL validó la suscripción y no informó comisión de suscripción; no está restada.`
        : `IOL informó una comisión de suscripción de ${ars(check.fees)}.`;
  const interest = (amount - fees) * y.tna * (days / 365);
  const finalAmount = round2(amount - fees + interest);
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
    fees: { currency: "ARS", amount: fees },
    riskLevel: "bajo",
    risks: [
      "Liquidez inmediata: podés rescatar cuando quieras, pero la tasa no es fija y cambia día a día.",
      `El rendimiento pasado no asegura el futuro: la TNA sale de los últimos ${y.spanDays} días de la cuotaparte.`,
      "El resultado es antes de impuestos.",
      feeNote,
    ],
    explanation:
      `Suscribís ${ars(amount)} en ${fund.description}, un fondo de dinero en pesos que podés rescatar en el día. ` +
      `En los últimos ${y.spanDays} días su cuotaparte rindió a una tasa nominal anual de ${pct(y.tna)}. ` +
      `Si sigue igual, en ${plazo} tendrías ${ars(finalAmount)} (ganás ${ars(netResult)}), antes de impuestos.`,
    // El contrato todavía no tiene un OrderIntent de FCI: se describe como suscripción en el mercado que informa IOL, a t0.
    order: { type: "order", symbol: fund.asset, market: fund.market as OrderMarket, side: "buy", amount, settlementTerm: "t0" },
    traceId,
  };

  addStep(traceId, "reasoning", `FCI ${fund.asset}: ${ars(amount)} → ${ars(finalAmount)} en ${plazo}`, {
    tna: y.tna,
    interest: round2(interest),
    fees,
    feeSource: check.kind === "ok" ? (check.fees == null ? "validate_fci_subscription sin comisión informada" : "validate_fci_subscription") : "pendiente de DDJJ",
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
