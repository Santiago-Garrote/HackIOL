import type { Option, RecommendResponse } from "../../contracts.js";
import type { McpClient } from "../../mcp/types.js";
import { addStep } from "../../traces/store.js";
import { AR_MARKET, AR_TERM, MarketDiscovery } from "../market-discovery.js";
import { feeRisk, legFee, splitOrderFee, validateOrder } from "./fees.js";
import { UNKNOWN_FEE_RATE, type FeeRate } from "./fee-rate.js";

type Intent = RecommendResponse["intent"];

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
 * Opción bono en dólares (#81): pasar los pesos a dólar MEP y comprar la especie `D` del bono soberano
 * más operado hoy (`MarketDiscovery.dollarPair("mep")`), vendiéndola al final del plazo.
 * `simulate_fixed_income_by_amount` con pesos da los dólares invertidos (al MEP de IOL) y la TIR;
 * el valor al final del plazo supone que el bono sigue rindiendo esa TIR (precio estable).
 */
export async function buildBondUsdOption(
  intent: Intent,
  mcp: McpClient,
  traceId: string,
  fee: FeeRate = UNKNOWN_FEE_RATE,
  discovery: MarketDiscovery = new MarketDiscovery(mcp, traceId),
): Promise<Option | null> {
  const { amount, termDays } = intent;
  if (amount.currency !== "ARS" || amount.amount <= 0 || termDays <= 0) {
    addStep(traceId, "alternatives", `${DISCARD}el monto no está en pesos`);
    return null;
  }

  const found = await discovery.dollarPair("mep");
  if (!found.ok) {
    addStep(traceId, "alternatives", `${DISCARD}${found.reason}`);
    return null;
  }
  const USD_BOND = found.value.usd;

  const sim = unwrap<FixedIncomeSimulation>(
    await mcp.callTool("simulate_fixed_income_by_amount", { ticker: USD_BOND, amount: amount.amount, currency: "ARS" }),
  );
  if (sim.payment_currency !== "USD" || !(sim.amount_invested > 0) || !(sim.applied_exchange_rate > 0)) {
    addStep(traceId, "alternatives", `${DISCARD}la simulación de ${USD_BOND} no paga en dólares`, sim);
    return null;
  }
  addStep(traceId, "data", `Simulación de IOL: ${USD_BOND} por ${ars(amount.amount)} (${found.value.reason})`, sim);

  const fx = sim.applied_exchange_rate;
  // La orden que se mandaría: comprar la especie en dólares por los dólares que da la simulación.
  const validation = await validateOrder(mcp, {
    asset: USD_BOND,
    market: AR_MARKET,
    side: "buy",
    type: "market",
    settlement_term: AR_TERM,
    amount: round2(sim.amount_invested),
  });
  // Una punta para comprar y otra para vender al final del plazo. La comisión informada por IOL viene en dólares.
  const buy = splitOrderFee(sim.amount_invested, fee, validation.fees);
  const usdIn = buy.invested;
  const usdGross = usdIn * Math.pow(1 + sim.tir, termDays / 365);
  const sell = legFee(usdGross, fee);
  const usdNet = round2(usdGross - (sell.amount ?? 0));
  const fees = round2(((buy.amount ?? 0) + (sell.amount ?? 0)) * fx);
  const breakeven = round2(amount.amount / usdNet);
  const unknownFee = buy.source === "desconocida" || sell.source === "desconocida";
  const usdFmt = (_: string, n: number) => usd(n);

  addStep(traceId, "reasoning", `${USD_BOND}: ${ars(amount.amount)} → ${usd(usdNet)} en ${termDays} días`, {
    tir: sim.tir,
    fx,
    usdIn,
    usdGross,
    feeRate: fee.rate,
    feeSource: fee.source,
    feeSample: fee.sample,
    buyFee: buy,
    sellFee: sell,
    validation: validation.status,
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
      feeRisk(
        [
          { name: `compra de ${USD_BOND}`, fee: buy },
          { name: `venta de ${USD_BOND}`, fee: sell },
        ],
        fee,
        usdFmt,
      ),
      ...(validation.status === "requires_ddjj"
        ? ["IOL pide firmar una declaración jurada (DDJJ) para operarlo; el costo exacto se confirma después."]
        : []),
    ],
    explanation:
      `Pasás tus ${ars(amount.amount)} a dólar MEP y comprás el bono ${USD_BOND} del Tesoro, que paga en dólares. ` +
      `Rinde ${percent(sim.tir)} anual en dólares: si su precio no cambia, en ${termDays} días lo vendés y te quedan ` +
      `${usd(usdNet)}, ${unknownFee ? "antes de la comisión (IOL la informa al validar)" : "neto de comisiones"} y antes de impuestos. Te conviene si al final del plazo el dólar está por encima de ${ars(breakeven)}.`,
    breakevenMep: breakeven,
    order: { type: "order", symbol: USD_BOND, market: AR_MARKET, side: "buy", amount: round2(sim.amount_invested), currency: "USD", settlementTerm: AR_TERM },
    traceId,
  };
}
