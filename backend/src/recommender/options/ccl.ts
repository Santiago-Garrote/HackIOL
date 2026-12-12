import type { Option, RecommendResponse } from "../../contracts.js";
import type { McpClient } from "../../mcp/types.js";
import { addStep } from "../../traces/store.js";
import { FIXED_FEE_RATE, feePercent, feeRateText, type FeeRate } from "./fee-rate.js";

type Intent = RecommendResponse["intent"];

/** Par para el dólar CCL: GD30 en pesos y GD30C en dólares cable, ambos en BCBA t1. */
export const CCL_ARS = "GD30";
export const CCL_USD = "GD30C";

const DISCARD = "CCL descartada: ";

interface QuoteLevel {
  price: number;
}
interface AssetQuote {
  trade?: { lot_price?: { value?: number }; units_per_lot?: number };
  bids?: QuoteLevel[];
  asks?: QuoteLevel[];
  units_per_lot?: number;
}

function unwrap<T>(res: unknown): T {
  if (res && typeof res === "object" && "result" in res) return (res as { result: T }).result;
  return res as T;
}

async function getQuote(mcp: McpClient, symbol: string): Promise<AssetQuote> {
  return unwrap<AssetQuote>(await mcp.callTool("get_asset_quote", { symbol, market: "BCBA", term: "t1" }));
}

function lastLotPrice(q: AssetQuote, symbol: string): number {
  const p = q.trade?.lot_price?.value;
  if (typeof p !== "number" || !Number.isFinite(p) || p <= 0) throw new Error(`IOL no devolvió un precio válido para ${symbol}`);
  return p;
}

function unitsPerLot(q: AssetQuote): number {
  const u = q.trade?.units_per_lot ?? q.units_per_lot;
  return typeof u === "number" && u > 0 ? u : 100;
}

function bestLotPrice(levels: QuoteLevel[] | undefined, last: number): number {
  const p = levels?.[0]?.price;
  return typeof p === "number" && Number.isFinite(p) && p > 0 ? p : last;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const ars = (n: number) => n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Opción "pasar a dólar CCL" (#81): comprar GD30 en pesos y vender GD30C en dólares cable.
 * No hay `kind` CCL: va como `mep` con `instrument` "CCL GD30 → GD30C". Mismo cálculo que MEP.
 */
export async function buildCclOption(
  intent: Intent,
  mcp: McpClient,
  traceId: string,
  fee: FeeRate = FIXED_FEE_RATE,
): Promise<Option | null> {
  const discard = (reason: string): null => {
    addStep(traceId, "alternatives", `${DISCARD}${reason}`);
    return null;
  };
  if (intent.amount.currency !== "ARS") return discard("el monto no está en pesos");
  const amount = intent.amount.amount;
  if (!(amount > 0)) return discard("monto inválido");

  const [qArs, qUsd] = await Promise.all([getQuote(mcp, CCL_ARS), getQuote(mcp, CCL_USD)]);
  const lastArs = lastLotPrice(qArs, CCL_ARS);
  const lastUsd = lastLotPrice(qUsd, CCL_USD);
  const ccl = round2(lastArs / lastUsd);
  const buyLot = bestLotPrice(qArs.asks, lastArs);
  const sellLot = bestLotPrice(qUsd.bids, lastUsd);
  addStep(traceId, "data", `Dólar CCL implícito ${CCL_ARS}/${CCL_USD}: $${ars(ccl)}`, {
    tools: ["get_asset_quote"],
    [CCL_ARS]: { last: lastArs, ask: buyLot },
    [CCL_USD]: { last: lastUsd, bid: sellLot },
  });

  const nominals = Math.floor(amount / (1 + fee.rate) / (buyLot / unitsPerLot(qArs)));
  if (nominals < 1) return discard(`el monto no alcanza para un nominal de ${CCL_ARS}`);
  const buyCost = (nominals * buyLot) / unitsPerLot(qArs);
  const buyFee = buyCost * fee.rate;
  const usdGross = (nominals * sellLot) / unitsPerLot(qUsd);
  const sellFeeUsd = usdGross * fee.rate;
  const usdNet = round2(usdGross - sellFeeUsd);
  const effective = round2((buyCost + buyFee) / usdNet);
  const fees = round2(buyFee + sellFeeUsd * ccl);

  addStep(traceId, "reasoning", `CCL: $${ars(amount)} → US$${ars(usdNet)} cable netos (dólar efectivo $${ars(effective)})`, {
    nominals,
    ccl,
    feeRate: fee.rate,
    feeSource: fee.source,
    feeSample: fee.sample,
    feesArs: fees,
  });

  return {
    id: "opt-ccl",
    kind: "mep",
    instrument: `CCL ${CCL_ARS} → ${CCL_USD}`,
    title: "Pasar a dólar CCL (cable)",
    amount: { currency: "ARS", amount },
    termDays: intent.termDays,
    finalAmount: { currency: "USD", amount: usdNet },
    netResult: { currency: "USD", amount: usdNet },
    fees: { currency: "ARS", amount: fees },
    riskLevel: "medio",
    risks: [
      `Parking de 1 día: entre comprar el ${CCL_ARS} y vender el ${CCL_USD} tenés que esperar un día hábil, y en ese día el precio puede moverse.`,
      `Si el dólar baja de $${ars(effective)}, te hubiera convenido quedarte en pesos.`,
      "Los dólares cable quedan en una cuenta del exterior: sirven para mandar afuera, pero suelen valer más caros que el MEP.",
      `Las comisiones son estimadas: ${feePercent(fee)} por punta, ${feeRateText(fee)}. IOL pide firmar una DDJJ y confirma el costo exacto después.`,
    ],
    explanation:
      `Comprás ${nominals.toLocaleString("es-AR")} nominales del bono ${CCL_ARS} en pesos y, después de un día hábil, ` +
      `los vendés como ${CCL_USD} en dólares cable (CCL de hoy: $${ars(ccl)}). Con $${ars(amount)} te quedan US$${ars(usdNet)}, ` +
      `neto de comisiones y antes de impuestos: un dólar de $${ars(effective)}. ` +
      `Te conviene si al final del plazo el dólar está por encima de ese valor.`,
    breakevenMep: effective,
    order: { type: "order", symbol: CCL_ARS, market: "BCBA", side: "buy", amount, settlementTerm: "t1" },
    traceId,
  };
}
