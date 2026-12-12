import type { Option, RecommendResponse } from "../../contracts.js";
import type { McpClient } from "../../mcp/types.js";
import { addStep } from "../../traces/store.js";
import { splitOrderFee } from "./fees.js";
import { FIXED_FEE_RATE, feePercent, feeRateText, type FeeRate } from "./fee-rate.js";
import type { CurvePoint } from "./lecap.js";

type Intent = RecommendResponse["intent"];

/** Curva de IOL con los bonos y letras del Tesoro en pesos que ajustan por CER (inflación). */
export const CER_CURVE_ID = "ars-cer-soberana";
/** Bonos que vencen antes de esto no sirven: la curva de IOL los deja afuera del ajuste. */
export const MIN_BOND_DAYS = 30;

const DISCARD = "Bono en pesos descartado: ";

interface YieldCurve {
  as_of: string;
  points: CurvePoint[];
}

interface FixedIncomeSimulation {
  ticker: string;
  instrument_type: string;
  payment_currency: string;
  maturity_date: string;
  tir: number;
  total_to_collect: number;
  gain: number;
}

function unwrap<T>(raw: unknown): T {
  if (raw && typeof raw === "object" && "result" in raw) return (raw as { result: T }).result;
  return raw as T;
}

/**
 * Elige el bono CER cupón cero que vence más cerca del plazo (y en al menos 30 días).
 * A igual distancia gana el que vence antes. `null` si no hay ninguno.
 */
export function pickCerBond(points: CurvePoint[], termDays: number): CurvePoint | null {
  let best: CurvePoint | null = null;
  for (const p of points) {
    if (p.state === "invalid" || p.coupon_rate != null || p.final_amount == null) continue;
    if (p.days == null || p.days < MIN_BOND_DAYS || p.tir == null) continue;
    const diff = Math.abs(p.days - termDays);
    const bestDiff = best ? Math.abs(best.days! - termDays) : Infinity;
    if (diff < bestDiff || (diff === bestDiff && p.days < best!.days!)) best = p;
  }
  return best;
}

function formatDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;
const percent = (n: number) => `${(n * 100).toLocaleString("es-AR", { maximumFractionDigits: 1 })}%`;

/**
 * Opción bono en pesos (#81): el bono del Tesoro que ajusta por CER que vence más cerca del plazo,
 * comprado en BCBA y tenido al vencimiento. Los montos salen de `simulate_fixed_income_by_amount`,
 * que valúa con el CER de hoy: no proyecta la inflación futura, que se suma a lo que mostramos.
 */
export async function buildBondArsOption(
  intent: Intent,
  mcp: McpClient,
  traceId: string,
  fee: FeeRate = FIXED_FEE_RATE,
): Promise<Option | null> {
  const { amount, termDays } = intent;
  if (amount.currency !== "ARS" || amount.amount <= 0 || termDays <= 0) {
    addStep(traceId, "alternatives", `${DISCARD}el monto no está en pesos`);
    return null;
  }

  const curve = unwrap<YieldCurve>(await mcp.callTool("get_yield_curve", { curve_id: CER_CURVE_ID }));
  const point = pickCerBond(curve.points ?? [], termDays);
  addStep(traceId, "data", "Curva de bonos CER consultada en IOL", {
    curveId: CER_CURVE_ID,
    asOf: curve.as_of,
    candidates: (curve.points ?? [])
      .filter((p) => p.final_amount != null)
      .map((p) => ({ ticker: p.ticker, days: p.days, tir: p.tir })),
  });
  if (!point) {
    addStep(traceId, "alternatives", `${DISCARD}no hay bonos CER cupón cero en la curva`);
    return null;
  }

  const sim = unwrap<FixedIncomeSimulation>(
    await mcp.callTool("simulate_fixed_income_by_amount", { ticker: point.ticker, amount: amount.amount, currency: "ARS" }),
  );
  if (sim.payment_currency !== "ARS" || !(sim.total_to_collect > 0)) {
    addStep(traceId, "alternatives", `${DISCARD}la simulación de ${point.ticker} no paga en pesos`, sim);
    return null;
  }
  addStep(traceId, "data", `Simulación de IOL: ${point.ticker} por ${pesos(amount.amount)}`, sim);

  const { invested, fee: fees } = splitOrderFee(amount.amount, fee.rate);
  const finalAmount = (amount.amount + sim.gain) * (invested / amount.amount);
  const netResult = finalAmount - amount.amount;
  const days = point.days!;
  const maturity = formatDate(sim.maturity_date || point.maturity_date!);
  const gap = days - termDays;

  addStep(traceId, "reasoning", `Bono CER ${point.ticker}: vence el ${maturity}, el más cerca de ${termDays} días`, {
    ticker: point.ticker,
    days,
    termDays,
    realTir: point.tir,
    feeRate: fee.rate,
    feeSource: fee.source,
    feeSample: fee.sample,
    fees,
  });

  return {
    id: `opt-bono-ars-${point.ticker.toLowerCase()}`,
    kind: "bono_ars",
    instrument: point.ticker,
    title: `Bono CER que vence el ${maturity}`,
    amount: { currency: "ARS", amount: amount.amount },
    termDays: days,
    finalAmount: { currency: "ARS", amount: round2(finalAmount) },
    netResult: { currency: "ARS", amount: round2(netResult) },
    fees: { currency: "ARS", amount: round2(fees) },
    riskLevel: "bajo",
    risks: [
      gap > 0
        ? `Vence en ${days} días, ${gap} más de lo que pediste. Si necesitás la plata antes, tenés que venderlo al precio del día.`
        : "Si lo vendés antes del vencimiento, el precio puede ser menor y ganar menos o perder.",
      "Riesgo soberano en pesos: depende de que el Tesoro pague.",
      "Ajusta por inflación (CER): lo que mostramos usa el CER de hoy; si la inflación es baja, ganás poco.",
      `La comisión es estimada: ${feePercent(fee)} de la compra, ${feeRateText(fee)}. IOL confirma el costo exacto después de firmar la DDJJ.`,
    ],
    explanation:
      `Comprás el bono ${point.ticker} del Tesoro, que ajusta por inflación (CER). ` +
      `Si lo tenés hasta que vence (${maturity}, en ${days} días), por tus ${pesos(amount.amount)} ` +
      `cobrás al menos ${pesos(finalAmount)} con el CER de hoy, más lo que suba la inflación hasta ese día. ` +
      `Es neto de una comisión estimada de ${pesos(fees)} y antes de impuestos. ` +
      `Rinde ${percent(point.tir!)} anual por encima de la inflación.`,
    order: { type: "order", symbol: point.ticker, market: "BCBA", side: "buy", amount: amount.amount, settlementTerm: "t1" },
    traceId,
  };
}
