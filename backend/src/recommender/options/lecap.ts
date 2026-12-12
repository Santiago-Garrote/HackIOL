import type { Option, RecommendResponse } from "../../contracts.js";
import type { McpClient } from "../../mcp/types.js";
import { addStep } from "../../traces/store.js";

type Intent = RecommendResponse["intent"];

/** Curva de IOL con las letras y bonos del Tesoro en pesos a tasa fija (LECAP / BONCAP). */
export const LECAP_CURVE_ID = "ars-fija-soberana";

/**
 * Cuánto puede alejarse el vencimiento del plazo pedido, para los dos lados:
 * el 25% del plazo, y nunca menos de una semana. Con 30 días acepta de 22 a 38.
 */
export const MIN_TOLERANCE_DAYS = 7;
export const TOLERANCE_RATIO = 0.25;

export function toleranceDays(termDays: number): number {
  return Math.max(MIN_TOLERANCE_DAYS, Math.ceil(termDays * TOLERANCE_RATIO));
}

/** Un bono de la curva, tal como lo devuelve `get_yield_curve` (solo lo que usamos). */
export interface CurvePoint {
  ticker: string;
  state: "fitted" | "shown" | "invalid";
  /** Días al vencimiento desde la fecha de liquidación de la curva. */
  days: number | null;
  maturity_date: string | null;
  tir: number | null;
  tna: number | null;
  /** Lo que paga al vencimiento cada 100 nominales; null en bonos con cupón. */
  final_amount: number | null;
  coupon_rate: number | null;
}

interface YieldCurve {
  as_of: string;
  settlement_date: string;
  points: CurvePoint[];
}

interface FixedIncomeSimulation {
  ticker: string;
  instrument_type: string;
  payment_currency: string;
  maturity_date: string;
  amount_invested_ars: number;
  dirty_price_per100: number;
  nominals: number;
  tir: number;
  annual_nominal_rate: number;
  total_to_collect: number;
  gain: number;
}

/** Algunas tools vienen envueltas en `{ result: ... }` y otras no. */
function unwrap<T>(raw: unknown): T {
  if (raw && typeof raw === "object" && "result" in raw) return (raw as { result: T }).result;
  return raw as T;
}

/**
 * Elige la LECAP o BONCAP (cupón cero, tasa fija) cuyo vencimiento queda más cerca del plazo,
 * dentro de la tolerancia. A igual distancia gana la que vence antes. `null` si ninguna sirve.
 */
export function pickLecap(points: CurvePoint[], termDays: number): CurvePoint | null {
  const tolerance = toleranceDays(termDays);
  let best: CurvePoint | null = null;
  for (const p of points) {
    if (p.state === "invalid" || p.coupon_rate != null || p.final_amount == null) continue;
    if (p.days == null || p.days <= 0 || p.tir == null) continue;
    const diff = Math.abs(p.days - termDays);
    if (diff > tolerance) continue;
    if (!best) {
      best = p;
      continue;
    }
    const bestDiff = Math.abs(best.days! - termDays);
    if (diff < bestDiff || (diff === bestDiff && p.days < best.days!)) best = p;
  }
  return best;
}

/** "2027-01-15T00:00:00" → "15/01/2027", sin pasar por zonas horarias. */
function formatDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;
const percent = (n: number) => `${(n * 100).toLocaleString("es-AR", { maximumFractionDigits: 1 })}%`;

/**
 * Opción LECAP (#45): letra del Tesoro en pesos a tasa fija, comprada en BCBA y tenida al vencimiento.
 * Los montos salen de `simulate_fixed_income_by_amount`; la curva solo sirve para elegir la letra.
 */
export async function buildLecapOption(intent: Intent, mcp: McpClient, traceId: string): Promise<Option | null> {
  const { amount, termDays } = intent;
  if (amount.currency !== "ARS" || amount.amount <= 0 || termDays <= 0) return null;

  try {
    const curve = unwrap<YieldCurve>(await mcp.callTool("get_yield_curve", { curve_id: LECAP_CURVE_ID }));
    const point = pickLecap(curve.points ?? [], termDays);
    addStep(traceId, "data", "Curva de LECAPs y BONCAPs consultada en IOL", {
      curveId: LECAP_CURVE_ID,
      asOf: curve.as_of,
      candidates: (curve.points ?? [])
        .filter((p) => p.final_amount != null)
        .map((p) => ({ ticker: p.ticker, days: p.days, tir: p.tir })),
    });
    if (!point) {
      addStep(traceId, "reasoning", `Ninguna LECAP vence cerca de ${termDays} días: no se ofrece`, {
        termDays,
        toleranceDays: toleranceDays(termDays),
      });
      return null;
    }

    const sim = unwrap<FixedIncomeSimulation>(
      await mcp.callTool("simulate_fixed_income_by_amount", {
        ticker: point.ticker,
        amount: amount.amount,
        currency: "ARS",
      }),
    );
    if (sim.payment_currency !== "ARS" || !(sim.total_to_collect > 0)) return null;
    addStep(traceId, "data", `Simulación de IOL: ${point.ticker} por ${pesos(amount.amount)}`, sim);

    // Comisiones: solo si IOL las informa al validar la orden. Hoy el simulador pide DDJJ antes de
    // validar y no devuelve costo, así que quedan en 0 y la explicación lo dice.
    const order = {
      type: "order" as const,
      symbol: point.ticker,
      market: "BCBA" as const,
      side: "buy" as const,
      amount: amount.amount,
      settlementTerm: "t1" as const,
    };
    let validation: unknown;
    try {
      validation = unwrap(
        await mcp.callTool("validate_order", {
          asset: order.symbol,
          market: order.market,
          side: order.side,
          type: "market",
          settlement_term: order.settlementTerm,
          amount: order.amount,
        }),
      );
    } catch (err) {
      validation = { error: err instanceof Error ? err.message : String(err) };
    }
    const fees = 0;
    addStep(traceId, "data", "Comisión de la LECAP: IOL no la informa antes de la DDJJ, no se incluye", validation);

    const netResult = sim.gain - fees;
    const finalAmount = amount.amount + netResult;
    // Para letras (BILL) el simulador devuelve annual_nominal_rate = 0: se usa la TNA de la curva.
    const tna = sim.annual_nominal_rate > 0 ? sim.annual_nominal_rate : (point.tna ?? undefined);
    const name = sim.instrument_type === "BILL" ? "LECAP" : "BONCAP";
    const maturity = formatDate(sim.maturity_date || point.maturity_date!);
    const days = point.days!;

    const explanation =
      `Comprás la ${name} ${point.ticker}, una letra del Tesoro en pesos a tasa fija. ` +
      `Si la tenés hasta que vence (${maturity}, en ${days} días), por tus ${pesos(amount.amount)} ` +
      `cobrás ${pesos(finalAmount)}: ganás ${pesos(netResult)}` +
      (tna !== undefined ? `, una TNA de ${percent(tna)}` : "") +
      `, antes de impuestos. La comisión de IOL no está incluida: la ves exacta al validar la orden.`;

    addStep(traceId, "decision", `${name} ${point.ticker}: vence el ${maturity}, el más cerca de ${termDays} días`, {
      ticker: point.ticker,
      days,
      termDays,
      tna,
      tir: sim.tir,
    });

    return {
      id: `opt-lecap-${point.ticker.toLowerCase()}`,
      kind: "lecap",
      instrument: point.ticker,
      title: `${name} que vence el ${maturity}`,
      amount: { currency: "ARS", amount: amount.amount },
      termDays: days,
      finalAmount: { currency: "ARS", amount: finalAmount },
      netResult: { currency: "ARS", amount: netResult },
      ...(tna !== undefined ? { tna } : {}),
      fees: { currency: "ARS", amount: fees },
      riskLevel: "bajo",
      risks: [
        "Si la vendés antes del vencimiento, el precio puede ser menor y ganar menos o perder.",
        "Riesgo soberano en pesos: depende de que el Tesoro pague, y si la inflación supera la tasa perdés poder de compra.",
      ],
      explanation,
      order,
      traceId,
    };
  } catch (err) {
    addStep(traceId, "reasoning", "No se pudo armar la opción LECAP", {
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}
