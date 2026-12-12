import type { Option, RecommendResponse } from "../../contracts.js";
import type { McpClient } from "../../mcp/types.js";
import { addStep } from "../../traces/store.js";
import { AR_MARKET, AR_TERM, MarketDiscovery, type CurvePoint } from "../market-discovery.js";
import { feeRisk, splitOrderFee, validateOrder } from "./fees.js";
import { UNKNOWN_FEE_RATE, type FeeRate } from "./fee-rate.js";

export type { CurvePoint } from "../market-discovery.js";

type Intent = RecommendResponse["intent"];

/**
 * Cuánto puede alejarse el vencimiento del plazo pedido, para los dos lados:
 * el 25% del plazo, y nunca menos de una semana. Con 30 días acepta de 22 a 38.
 */
export const MIN_TOLERANCE_DAYS = 7;
export const TOLERANCE_RATIO = 0.25;

export function toleranceDays(termDays: number): number {
  return Math.max(MIN_TOLERANCE_DAYS, Math.ceil(termDays * TOLERANCE_RATIO));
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

const round2 = (n: number) => Math.round(n * 100) / 100;
const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;
const percent = (n: number) => `${(n * 100).toLocaleString("es-AR", { maximumFractionDigits: 1 })}%`;

/**
 * Opción LECAP (#45): letra del Tesoro en pesos a tasa fija, comprada en BCBA y tenida al vencimiento.
 * La curva es la de pesos a tasa fija soberana que lista IOL (`MarketDiscovery.curve("ars-fija")`) y solo
 * sirve para elegir la letra; los montos salen de `simulate_fixed_income_by_amount`.
 */
export async function buildLecapOption(
  intent: Intent,
  mcp: McpClient,
  traceId: string,
  fee: FeeRate = UNKNOWN_FEE_RATE,
  discovery: MarketDiscovery = new MarketDiscovery(mcp, traceId),
): Promise<Option | null> {
  const { amount, termDays } = intent;
  if (amount.currency !== "ARS" || amount.amount <= 0 || termDays <= 0) return null;

  try {
    const found = await discovery.curve("ars-fija");
    if (!found.ok) {
      addStep(traceId, "alternatives", `LECAP descartada: ${found.reason}`);
      return null;
    }
    const { curve, curveId, reason } = found.value;
    const point = pickLecap(curve.points ?? [], termDays);
    addStep(traceId, "data", `Curva de LECAPs y BONCAPs consultada en IOL (${curveId})`, {
      curveId,
      reason,
      asOf: curve.as_of,
      candidates: (curve.points ?? [])
        .filter((p) => p.final_amount != null)
        .map((p) => ({ ticker: p.ticker, days: p.days, tir: p.tir })),
    });
    if (!point) {
      addStep(traceId, "alternatives", `LECAP descartada: ninguna vence cerca de ${termDays} días`, {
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
    if (sim.payment_currency !== "ARS" || !(sim.total_to_collect > 0)) {
      addStep(traceId, "alternatives", `LECAP descartada: la simulación de ${point.ticker} no paga en pesos`, sim);
      return null;
    }
    addStep(traceId, "data", `Simulación de IOL: ${point.ticker} por ${pesos(amount.amount)}`, sim);

    const order = {
      type: "order" as const,
      symbol: point.ticker,
      market: AR_MARKET,
      side: "buy" as const,
      amount: amount.amount,
      settlementTerm: AR_TERM,
    };
    const validation = await validateOrder(mcp, {
      asset: order.symbol,
      market: order.market,
      side: order.side,
      type: "market",
      settlement_term: order.settlementTerm,
      amount: order.amount,
    });
    // Una sola punta: la letra se tiene al vencimiento. Orden por monto: la comisión sale del mismo monto.
    const buy = splitOrderFee(amount.amount, fee, validation.fees);
    const invested = buy.invested;
    const fees = buy.amount ?? 0;
    addStep(
      traceId,
      "data",
      buy.source === "validación"
        ? `Comisión de la LECAP informada por IOL al validar: ${pesos(fees)}`
        : buy.source === "medida"
          ? `Comisión de la LECAP: ${pesos(fees)}, con la tasa que IOL cobró en ${fee.sample} órdenes reales de la cuenta (validate_order no la informó)`
          : "Comisión de la LECAP sin informar: validate_order no la dio y no hay órdenes ejecutadas para medirla (IOL la informa al validar)",
      { feeRate: fee.rate, feeSource: fee.source, feeSample: fee.sample, fee: buy, validation: validation.status, raw: validation.raw },
    );

    const finalAmount = (amount.amount + sim.gain) * (invested / amount.amount);
    const netResult = finalAmount - amount.amount;
    // Para letras (BILL) el simulador devuelve annual_nominal_rate = 0: se usa la TNA de la curva.
    const tna = sim.annual_nominal_rate > 0 ? sim.annual_nominal_rate : (point.tna ?? undefined);
    const name = sim.instrument_type === "BILL" ? "LECAP" : "BONCAP";
    const maturity = formatDate(sim.maturity_date || point.maturity_date!);
    const days = point.days!;

    const explanation =
      `Comprás la ${name} ${point.ticker}, una letra del Tesoro en pesos a tasa fija. ` +
      `Si la tenés hasta que vence (${maturity}, en ${days} días), por tus ${pesos(amount.amount)} ` +
      `cobrás ${pesos(finalAmount)}: ganás ${pesos(netResult)}, ` +
      (buy.source === "desconocida" ? "antes de la comisión (IOL la informa al validar) " : `neto de una comisión de ${pesos(fees)} `) +
      `y antes de impuestos.` +
      (tna !== undefined ? ` La letra rinde una TNA de ${percent(tna)} antes de la comisión.` : "");

    addStep(traceId, "reasoning", `${name} ${point.ticker}: vence el ${maturity}, el más cerca de ${termDays} días`, {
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
      finalAmount: { currency: "ARS", amount: round2(finalAmount) },
      netResult: { currency: "ARS", amount: round2(netResult) },
      ...(tna !== undefined ? { tna } : {}),
      fees: { currency: "ARS", amount: round2(fees) },
      riskLevel: "bajo",
      risks: [
        "Si la vendés antes del vencimiento, el precio puede ser menor y ganar menos o perder.",
        "Riesgo soberano en pesos: depende de que el Tesoro pague, y si la inflación supera la tasa perdés poder de compra.",
        feeRisk([{ name: `compra de ${point.ticker}`, fee: buy }], fee, (_, n) => pesos(n)),
        ...(validation.status === "requires_ddjj"
          ? ["IOL pide firmar una declaración jurada (DDJJ) para operarla; el costo exacto se confirma después."]
          : []),
      ],
      explanation,
      order,
      traceId,
    };
  } catch (err) {
    addStep(traceId, "alternatives", "LECAP descartada: no se pudo armar la opción", {
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}
