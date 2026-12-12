import type { Option, RecommendResponse } from "../../contracts.js";
import type { McpClient } from "../../mcp/types.js";
import { addStep } from "../../traces/store.js";
import { splitOrderFee } from "./fees.js";
import { FIXED_FEE_RATE, feePercent, feeRateText, type FeeRate } from "./fee-rate.js";

type Intent = RecommendResponse["intent"];

/** Bono soberano en dólares (ley argentina) que usamos: el más operado de la curva. */
export const USD_BOND = "AL30D";

const DISCARD = "Bono en dólares descartado: ";

interface FixedIncomeSimulation {
  ticker: string;
  payment_currency: string;
  applied_exchange_rate: number;
  amount_invested: number;
  maturity_date: string;
  tir: number;
}

function unwrap<T>(raw: unknown): T {
  if (raw && typeof raw === "object" && "result" in raw) return (raw as { result: T }).result;
  return raw as T;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const usd = (n: number) => `US$${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const ars = (n: number) => `$${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const percent = (n: number) => `${(n * 100).toLocaleString("es-AR", { maximumFractionDigits: 1 })}%`;

/**
 * Opción bono en dólares (#81): pasar los pesos a dólar MEP y comprar AL30D, vendiéndolo al final del plazo.
 * `simulate_fixed_income_by_amount` con pesos da los dólares invertidos (al MEP de IOL) y la TIR;
 * el valor al final del plazo supone que el bono sigue rindiendo esa TIR (precio estable).
 */
export async function buildBondUsdOption(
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

  const sim = unwrap<FixedIncomeSimulation>(
    await mcp.callTool("simulate_fixed_income_by_amount", { ticker: USD_BOND, amount: amount.amount, currency: "ARS" }),
  );
  if (sim.payment_currency !== "USD" || !(sim.amount_invested > 0) || !(sim.applied_exchange_rate > 0)) {
    addStep(traceId, "alternatives", `${DISCARD}la simulación de ${USD_BOND} no paga en dólares`, sim);
    return null;
  }
  addStep(traceId, "data", `Simulación de IOL: ${USD_BOND} por ${ars(amount.amount)}`, sim);

  const fx = sim.applied_exchange_rate;
  // Una punta para comprar y otra para vender al final del plazo.
  const { invested } = splitOrderFee(amount.amount, fee.rate);
  const usdIn = sim.amount_invested * (invested / amount.amount);
  const usdGross = usdIn * Math.pow(1 + sim.tir, termDays / 365);
  const sellFeeUsd = usdGross * fee.rate;
  const usdNet = round2(usdGross - sellFeeUsd);
  const fees = round2(amount.amount - invested + sellFeeUsd * fx);
  const breakeven = round2(amount.amount / usdNet);

  addStep(traceId, "reasoning", `${USD_BOND}: ${ars(amount.amount)} → ${usd(usdNet)} en ${termDays} días`, {
    tir: sim.tir,
    fx,
    usdIn,
    usdGross,
    feeRate: fee.rate,
    feeSource: fee.source,
    feeSample: fee.sample,
    feesArs: fees,
    breakevenMep: breakeven,
  });

  return {
    id: `opt-bono-usd-${USD_BOND.toLowerCase()}`,
    kind: "bono_usd",
    instrument: USD_BOND,
    title: "Bono del Tesoro en dólares",
    amount: { currency: "ARS", amount: amount.amount },
    termDays,
    finalAmount: { currency: "USD", amount: usdNet },
    netResult: { currency: "USD", amount: usdNet },
    tna: sim.tir,
    fees: { currency: "ARS", amount: fees },
    riskLevel: "alto",
    risks: [
      "Riesgo soberano en dólares: depende de que el Tesoro pague sus bonos en dólares.",
      `El precio del bono se mueve todos los días: al final de los ${termDays} días podés tener menos dólares de los que mostramos.`,
      `Primero pasás tus pesos a dólar MEP (IOL usó ${ars(fx)}). Si el dólar baja de ${ars(breakeven)}, te hubiera convenido quedarte en pesos.`,
      `Las comisiones son estimadas: ${feePercent(fee)} al comprar y otro tanto al vender, ${feeRateText(fee)}. IOL confirma el costo exacto después de firmar la DDJJ.`,
    ],
    explanation:
      `Pasás tus ${ars(amount.amount)} a dólar MEP y comprás el bono ${USD_BOND} del Tesoro, que paga en dólares. ` +
      `Rinde ${percent(sim.tir)} anual en dólares: si su precio no cambia, en ${termDays} días lo vendés y te quedan ` +
      `${usd(usdNet)}, neto de comisiones y antes de impuestos. Te conviene si al final del plazo el dólar está por encima de ${ars(breakeven)}.`,
    breakevenMep: breakeven,
    order: { type: "order", symbol: USD_BOND, market: "BCBA", side: "buy", amount: round2(usdIn), settlementTerm: "t1" },
    traceId,
  };
}
