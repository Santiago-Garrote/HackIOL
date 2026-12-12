import type { Option, RecommendResponse } from "../../contracts.js";
import type { McpClient } from "../../mcp/types.js";
import { addStep } from "../../traces/store.js";

type Intent = RecommendResponse["intent"];

/** Respuesta de `get_caucion_rate`. `rate` es TNA en porcentaje (20.1 = 20,1%). */
interface CaucionRate {
  days: number;
  due_date: string;
  rate: number;
  min_amount: number;
}

/** Mínimo de IOL para una caución colocadora en pesos, si la tool no lo informa. */
const DEFAULT_MIN_AMOUNT = 100_000;

const CAUCION_ARGS = { caucion_type: "colocadora", currency: "ARS" } as const;

/**
 * Caución colocadora en pesos para el monto y el plazo del intent (#43).
 * La tasa sale de `get_caucion_rate` y las comisiones de `validate_caucion`.
 * Devuelve `null` si no aplica (otra moneda, monto bajo el mínimo, plazo sin tasa)
 * o si IOL no responde: una opción caída no tira abajo la recomendación.
 */
export async function buildCaucionOption(intent: Intent, mcp: McpClient, traceId: string): Promise<Option | null> {
  const amount = intent.amount.amount;
  const days = intent.termDays;

  if (intent.amount.currency !== "ARS") return skip(traceId, "la caución en pesos necesita un monto en ARS");
  if (!Number.isInteger(days) || days < 1) return skip(traceId, `plazo inválido (${days} días)`);
  if (!(amount > 0)) return skip(traceId, "monto inválido");

  let quote: CaucionRate;
  try {
    const res = unwrap(await mcp.callTool("get_caucion_rate", { ...CAUCION_ARGS, days }));
    if (!isRate(res)) {
      return skip(traceId, `IOL no tiene tasa de caución a ${days} días`, res);
    }
    quote = res;
  } catch (err) {
    return skip(traceId, "no se pudo consultar la tasa de caución", String(err));
  }

  const minAmount = quote.min_amount > 0 ? quote.min_amount : DEFAULT_MIN_AMOUNT;
  if (amount < minAmount) {
    return skip(traceId, `el monto es menor al mínimo de ${ars(minAmount)} para ${days} días`, quote);
  }
  addStep(traceId, "data", `Caución a ${days} días: TNA ${pct(quote.rate)} según IOL`, quote);

  let fees: number;
  try {
    const validation = unwrap(await mcp.callTool("validate_caucion", { ...CAUCION_ARGS, amount, days }));
    if (!isRecord(validation) || validation.valid === false || "error" in validation) {
      return skip(traceId, "IOL rechazó la caución al validarla", validation);
    }
    const reported = readFees(validation);
    fees = reported ?? 0;
    addStep(
      traceId,
      "data",
      reported === null
        ? "validate_caucion no informó comisiones: se toman como $0"
        : `Comisiones de la caución según IOL: ${ars(reported)}`,
      validation,
    );
  } catch (err) {
    return skip(traceId, "no se pudo validar la caución", String(err));
  }

  const tna = quote.rate / 100;
  const interest = amount * tna * (days / 365);
  const finalAmount = round2(amount + interest - fees);
  const netResult = round2(finalAmount - amount);
  const dueDate = formatDate(quote.due_date);
  const plazo = days === 1 ? "1 día" : `${days} días`;

  const feesText =
    fees > 0 ? `menos ${ars(fees)} de comisiones` : "IOL no informó comisiones al validarla";

  const option: Option = {
    id: "opt-caucion",
    kind: "caucion",
    instrument: `Caución ${plazo}`,
    title: `Caución colocadora a ${plazo}`,
    amount: { currency: "ARS", amount },
    termDays: days,
    finalAmount: { currency: "ARS", amount: finalAmount },
    netResult: { currency: "ARS", amount: netResult },
    tna,
    fees: { currency: "ARS", amount: round2(fees) },
    riskLevel: "bajo",
    risks: [
      `La plata queda inmovilizada hasta el ${dueDate}: no la podés retirar antes.`,
      "La tasa es fija en pesos: si la inflación o el dólar suben más, perdés poder de compra.",
      ...(fees > 0 ? [] : ["IOL no informó comisiones al validar: el resultado final puede ser algo menor."]),
    ],
    explanation:
      `Le prestás tus ${ars(amount)} a otros inversores por ${plazo} y el mercado garantiza que te los devuelvan. ` +
      `IOL paga hoy una tasa nominal anual de ${pct(quote.rate)} para ese plazo. ` +
      `El ${dueDate} cobrás ${ars(finalAmount)} (ganás ${ars(netResult)}), antes de impuestos; ${feesText}.`,
    order: { type: "caucion", currency: "ARS", amount, termDays: days },
    traceId,
  };

  addStep(traceId, "reasoning", `Caución: ${ars(amount)} → ${ars(finalAmount)} en ${plazo}`, {
    tna,
    interest: round2(interest),
    fees,
  });
  return option;
}

function skip(traceId: string, reason: string, detail?: unknown): null {
  addStep(traceId, "alternatives", `Caución descartada: ${reason}`, detail);
  return null;
}

/** Las tools que devuelven listas vienen envueltas en `{ result: ... }`; los objetos, no. */
function unwrap(res: unknown): unknown {
  return isRecord(res) && "result" in res ? res.result : res;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isRate(v: unknown): v is CaucionRate {
  return isRecord(v) && typeof v.rate === "number" && v.rate > 0 && typeof v.due_date === "string";
}

/**
 * Comisiones informadas por `validate_caucion`, o `null` si no trae ninguna.
 * Al 12/12/2026 el simulador solo devuelve `valid` y `validation_id`.
 */
function readFees(v: Record<string, unknown>): number | null {
  for (const key of ["fees", "estimated_fees", "commission", "commissions"]) {
    const n = asNumber(v[key]);
    if (n !== null) return n;
  }
  const cost = v.cost ?? v.estimated_cost;
  if (isRecord(cost)) {
    for (const key of ["fees", "commission", "commissions"]) {
      const n = asNumber(cost[key]);
      if (n !== null) return n;
    }
  }
  return null;
}

function asNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (isRecord(v) && typeof v.amount === "number" && Number.isFinite(v.amount)) return v.amount;
  return null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

const arsFormat = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ars = (n: number) => `$${arsFormat.format(n)}`;

const pct = (ratePct: number) =>
  `${new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 }).format(ratePct)}%`;

/** "2027-01-11T00:00:00" → "11/01/2027". */
function formatDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return y && m && d ? `${d}/${m}/${y}` : iso;
}
