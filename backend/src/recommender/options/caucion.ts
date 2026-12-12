import type { Option, RecommendResponse } from "../../contracts.js";
import type { McpClient } from "../../mcp/types.js";
import { addStep } from "../../traces/store.js";
import { FEE_UNKNOWN_PREFIX, FEE_UNKNOWN_TEXT, reportedFees } from "./fees.js";

type Intent = RecommendResponse["intent"];

/** Respuesta de `get_caucion_rate`. `rate` es TNA en porcentaje (20.1 = 20,1%). */
interface CaucionRate {
  days: number;
  due_date: string;
  rate: number;
  min_amount?: number;
}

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

  // El mínimo lo informa IOL en la tasa; si no lo informa, lo controla validate_caucion más abajo.
  const minAmount = typeof quote.min_amount === "number" && quote.min_amount > 0 ? quote.min_amount : null;
  if (minAmount != null && amount < minAmount) {
    return skip(traceId, `el monto es menor al mínimo de ${ars(minAmount)} para ${days} días`, quote);
  }
  addStep(
    traceId,
    "data",
    `Caución a ${days} días: TNA ${pct(quote.rate)} según IOL` +
      (minAmount != null ? `, mínimo ${ars(minAmount)}` : "; IOL no informó el mínimo (lo controla validate_caucion)"),
    quote,
  );

  let fees: number | null;
  try {
    const validation = unwrap(await mcp.callTool("validate_caucion", { ...CAUCION_ARGS, amount, days }));
    if (!isRecord(validation) || validation.valid === false || "error" in validation) {
      return skip(traceId, "IOL rechazó la caución al validarla", validation);
    }
    fees = reportedFees(validation);
    addStep(
      traceId,
      "data",
      fees === null
        ? "validate_caucion no informó comisiones: quedan sin informar y no se restan"
        : `Comisiones de la caución según IOL: ${ars(fees)}`,
      validation,
    );
  } catch (err) {
    return skip(traceId, "no se pudo validar la caución", String(err));
  }

  const tna = quote.rate / 100;
  const interest = amount * tna * (days / 365);
  const finalAmount = round2(amount + interest - (fees ?? 0));
  const netResult = round2(finalAmount - amount);
  const dueDate = formatDate(quote.due_date);
  const plazo = days === 1 ? "1 día" : `${days} días`;

  const feesText =
    fees === null ? "IOL no informó la comisión al validarla, así que no está restada" : `menos ${ars(fees)} de comisiones`;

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
    fees: { currency: "ARS", amount: round2(fees ?? 0) },
    riskLevel: "bajo",
    risks: [
      `La plata queda inmovilizada hasta el ${dueDate}: no la podés retirar antes.`,
      "La tasa es fija en pesos: si la inflación o el dólar suben más, perdés poder de compra.",
      ...(fees === null
        ? [`${FEE_UNKNOWN_PREFIX}: ${FEE_UNKNOWN_TEXT}, pero validate_caucion no la dio; no está restada y el resultado final puede ser algo menor.`]
        : []),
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
    minAmount: minAmount ?? "IOL no lo informó",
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
