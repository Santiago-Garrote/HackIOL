import type { Option, RecommendResponse } from "../../contracts.js";
import type { McpClient } from "../../mcp/types.js";
import { addStep } from "../../traces/store.js";
import { AR_MARKET, AR_TERM, MarketDiscovery, type DollarPair, type PairKind } from "../market-discovery.js";
import { feeRisk, legFee, validateOrder, type LegFee } from "./fees.js";
import { UNKNOWN_FEE_RATE, type FeeRate } from "./fee-rate.js";

type Intent = RecommendResponse["intent"];

const round2 = (n: number) => Math.round(n * 100) / 100;
const ars = (n: number) => n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Mejor punta si hay libro; si está vacío (mercado cerrado), el último precio. */
function bestLotPrice(level: number | null, last: number): number {
  return level ?? last;
}

/**
 * Dólar MEP implícito: último precio del bono en pesos / último precio de su especie `D`, ambos t1 en
 * BCBA. El par es el más operado hoy entre los soberanos en dólares (`MarketDiscovery.dollarPair`).
 */
export async function getMepRate(mcp: McpClient, discovery: MarketDiscovery = new MarketDiscovery(mcp)): Promise<number> {
  const found = await discovery.dollarPair("mep");
  if (!found.ok) throw new Error(`IOL no dio el dólar MEP: ${found.reason}`);
  const { baseQuote, usdQuote } = found.value;
  return round2(baseQuote.last / usdQuote.last);
}

/** Lo que tienen en común MEP y CCL: comprar el bono en pesos y vender su especie en dólares. */
export interface DollarConversion {
  pair: DollarPair;
  /** Dólar implícito de hoy (último precio / último precio). */
  rate: number;
  nominals: number;
  buyCost: number;
  buyFee: LegFee;
  sellFeeUsd: LegFee;
  usdNet: number;
  effective: number;
  /** Comisiones conocidas, en pesos. */
  feesArs: number;
  validation: Awaited<ReturnType<typeof validateOrder>>;
}

/**
 * Pasa `amount` pesos a dólares con el par: cuántos nominales del bono en pesos alcanzan, cuántos
 * dólares da vender su especie en dólares, y las comisiones de cada punta (informada por IOL al
 * validar, medida en la cuenta o sin informar). `null` si el monto no alcanza para un nominal.
 */
export async function convertToDollars(
  amount: number,
  pair: DollarPair,
  mcp: McpClient,
  fee: FeeRate,
): Promise<DollarConversion | null> {
  const { baseQuote: b, usdQuote: u } = pair;
  const rate = round2(b.last / u.last);
  // Comprar el bono en pesos paga la punta vendedora; vender la especie en dólares cobra la compradora.
  const buyLot = bestLotPrice(b.ask, b.last);
  const sellLot = bestLotPrice(u.bid, u.last);
  const validation = await validateOrder(mcp, {
    asset: pair.base,
    market: AR_MARKET,
    side: "buy",
    type: "market",
    settlement_term: AR_TERM,
    amount: round2(amount),
  });
  // Con una orden por monto, la comisión sale del mismo monto.
  const room = validation.fees != null ? amount - validation.fees : fee.source === "iol" ? amount / (1 + fee.rate) : amount;
  const nominals = Math.floor(room / (buyLot / b.unitsPerLot));
  if (nominals < 1) return null;
  const buyCost = (nominals * buyLot) / b.unitsPerLot;
  const buyFee = legFee(buyCost, fee, validation.fees);
  const usdGross = (nominals * sellLot) / u.unitsPerLot;
  const sellFeeUsd = legFee(usdGross, fee);
  const usdNet = round2(usdGross - (sellFeeUsd.amount ?? 0));
  const effective = round2((buyCost + (buyFee.amount ?? 0)) / usdNet);
  const feesArs = round2((buyFee.amount ?? 0) + (sellFeeUsd.amount ?? 0) * rate);
  return { pair, rate, nominals, buyCost, buyFee, sellFeeUsd, usdNet, effective, feesArs, validation };
}

export function conversionFeeRisk(c: DollarConversion, fee: FeeRate): string {
  return feeRisk(
    [
      { name: `compra de ${c.pair.base}`, fee: c.buyFee },
      { name: `venta de ${c.pair.usd}`, fee: c.sellFeeUsd },
    ],
    fee,
    (leg, n) => (leg.startsWith("venta") ? `US$${ars(n)}` : `$${ars(n)}`),
  );
}

export const pairLabel = (kind: PairKind) => (kind === "mep" ? "MEP" : "CCL");

/**
 * Opción "pasar a dólar MEP": comprar el bono soberano en pesos más operado y vender su especie `D`.
 * Devuelve `null` si el monto no está en pesos, no alcanza para un nominal o IOL no tiene un par con volumen.
 */
export async function buildMepOption(
  intent: Intent,
  mcp: McpClient,
  traceId: string,
  fee: FeeRate = UNKNOWN_FEE_RATE,
  discovery: MarketDiscovery = new MarketDiscovery(mcp, traceId),
): Promise<Option | null> {
  const discard = (reason: string): null => {
    addStep(traceId, "alternatives", `MEP descartada: ${reason}`);
    return null;
  };
  if (intent.amount.currency !== "ARS") return discard("el monto no está en pesos");
  const amount = intent.amount.amount;
  if (!(amount > 0)) return discard("monto inválido");

  const found = await discovery.dollarPair("mep");
  if (!found.ok) return discard(found.reason);
  const pair = found.value;
  const { base, usd } = pair;

  const c = await convertToDollars(amount, pair, mcp, fee);
  if (!c) return discard(`el monto no alcanza para un nominal de ${base}`);
  addStep(traceId, "data", `Dólar MEP implícito ${base}/${usd}: $${ars(c.rate)}`, {
    tools: ["get_asset_quote"],
    pair: { base, usd, reason: pair.reason },
    [base]: { last: pair.baseQuote.last, ask: pair.baseQuote.ask, unitsPerLot: pair.baseQuote.unitsPerLot },
    [usd]: { last: pair.usdQuote.last, bid: pair.usdQuote.bid, unitsPerLot: pair.usdQuote.unitsPerLot },
  });

  const risks = [
    `Parking de 1 día: entre comprar el ${base} y vender el ${usd} tenés que esperar un día hábil, y en ese día el precio de los bonos puede moverse.`,
    `Si el dólar MEP baja de $${ars(c.effective)}, te hubiera convenido quedarte en pesos.`,
    conversionFeeRisk(c, fee),
  ];
  if (c.validation.status === "requires_ddjj") {
    risks.push("Para operar dólar MEP IOL pide firmar una declaración jurada (DDJJ). El costo exacto se confirma después de firmarla.");
  } else if (c.validation.status !== "validated") {
    risks.push(`IOL no validó la orden${c.validation.message ? `: ${c.validation.message}` : "."}`);
  }
  addStep(traceId, "reasoning", `MEP: $${ars(amount)} → US$${ars(c.usdNet)} netos (dólar efectivo $${ars(c.effective)})`, {
    tools: ["validate_order"],
    validation: c.validation.status,
    nominals: c.nominals,
    feeRate: fee.rate,
    feeSource: fee.source,
    feeSample: fee.sample,
    buyFee: c.buyFee,
    sellFeeUsd: c.sellFeeUsd,
    feesArs: c.feesArs,
  });

  return {
    id: "opt-mep",
    kind: "mep",
    instrument: `${base} → ${usd}`,
    title: "Pasar a dólar MEP",
    amount: { currency: "ARS", amount },
    termDays: intent.termDays,
    finalAmount: { currency: "USD", amount: c.usdNet },
    netResult: { currency: "USD", amount: c.usdNet },
    fees: { currency: "ARS", amount: c.feesArs },
    riskLevel: "medio",
    risks,
    explanation:
      `Comprás ${c.nominals.toLocaleString("es-AR")} nominales del bono ${base} en pesos y, después de un día hábil, ` +
      `los vendés como ${usd} en dólares. Con $${ars(amount)} te quedan US$${ars(c.usdNet)}, ` +
      `${c.buyFee.source === "desconocida" || c.sellFeeUsd.source === "desconocida" ? "antes de la comisión (IOL la informa al validar)" : "neto de comisiones"} y antes de impuestos: un dólar de $${ars(c.effective)}. ` +
      `Te conviene si al final del plazo el dólar MEP está por encima de ese valor.`,
    breakevenMep: c.effective,
    order: { type: "order", symbol: base, market: AR_MARKET, side: "buy", amount, settlementTerm: AR_TERM },
    traceId,
  };
}
