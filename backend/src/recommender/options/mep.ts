import type { Option, RecommendResponse } from "../../contracts.js";
import type { McpClient } from "../../mcp/types.js";
import { addStep } from "../../traces/store.js";
import { ORDER_FEE_RATE } from "./fees.js";
import { FIXED_FEE_RATE, feePercent, feeRateText, type FeeRate } from "./fee-rate.js";

type Intent = RecommendResponse["intent"];

/**
 * Comisión de IOL por cada punta (compra de AL30 en pesos y venta de AL30D en dólares).
 * Es la misma estimación que usa la LECAP: ver `ORDER_FEE_RATE` en `fees.ts`.
 */
export const MEP_FEE_RATE = ORDER_FEE_RATE;

const MARKET = "BCBA";
const TERM = "t1";

interface QuoteLevel {
  price: number;
}
interface AssetQuote {
  trade?: { lot_price?: { value?: number }; units_per_lot?: number };
  bids?: QuoteLevel[];
  asks?: QuoteLevel[];
  units_per_lot?: number;
}
interface ValidateOrderResult {
  status?: string;
  message?: string;
  validation_id?: string;
  valid?: boolean;
}

/** Algunas tools vienen envueltas en `{ result: ... }` y otras no. */
function unwrap<T>(res: unknown): T {
  if (res && typeof res === "object" && "result" in res) return (res as { result: T }).result;
  return res as T;
}

async function getQuote(mcp: McpClient, symbol: string): Promise<AssetQuote> {
  return unwrap<AssetQuote>(await mcp.callTool("get_asset_quote", { symbol, market: MARKET, term: TERM }));
}

function lastLotPrice(q: AssetQuote, symbol: string): number {
  const p = q.trade?.lot_price?.value;
  if (typeof p !== "number" || !Number.isFinite(p) || p <= 0) {
    throw new Error(`IOL no devolvió un precio válido para ${symbol}`);
  }
  return p;
}

function unitsPerLot(q: AssetQuote): number {
  const u = q.trade?.units_per_lot ?? q.units_per_lot;
  return typeof u === "number" && u > 0 ? u : 100;
}

/** Mejor punta si hay libro; si está vacío (mercado cerrado), el último precio. */
function bestLotPrice(levels: QuoteLevel[] | undefined, last: number): number {
  const p = levels?.[0]?.price;
  return typeof p === "number" && Number.isFinite(p) && p > 0 ? p : last;
}

function discard(traceId: string, reason: string): null {
  addStep(traceId, "alternatives", `MEP descartada: ${reason}`);
  return null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const ars = (n: number) => n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Dólar MEP implícito: último precio de AL30 (pesos) / último precio de AL30D (dólares),
 * ambos con liquidación t1 en BCBA.
 */
export async function getMepRate(mcp: McpClient): Promise<number> {
  const [al30, al30d] = await Promise.all([getQuote(mcp, "AL30"), getQuote(mcp, "AL30D")]);
  return round2(lastLotPrice(al30, "AL30") / lastLotPrice(al30d, "AL30D"));
}

/**
 * Opción "pasar a dólar MEP": comprar AL30 en pesos y vender AL30D en dólares.
 * Devuelve `null` si el monto no está en pesos o no alcanza para un nominal.
 */
export async function buildMepOption(
  intent: Intent,
  mcp: McpClient,
  traceId: string,
  fee: FeeRate = FIXED_FEE_RATE,
): Promise<Option | null> {
  if (intent.amount.currency !== "ARS") return discard(traceId, "el monto no está en pesos");
  const amount = intent.amount.amount;
  if (!(amount > 0)) return discard(traceId, "monto inválido");

  const [al30, al30d] = await Promise.all([getQuote(mcp, "AL30"), getQuote(mcp, "AL30D")]);
  const al30Last = lastLotPrice(al30, "AL30");
  const al30dLast = lastLotPrice(al30d, "AL30D");
  const mep = round2(al30Last / al30dLast);
  // Comprar AL30 paga la punta vendedora; vender AL30D cobra la compradora.
  const buyLot = bestLotPrice(al30.asks, al30Last);
  const sellLot = bestLotPrice(al30d.bids, al30dLast);
  addStep(traceId, "data", `Dólar MEP implícito AL30/AL30D: $${ars(mep)}`, {
    tools: ["get_asset_quote"],
    al30: { last: al30Last, ask: buyLot },
    al30d: { last: al30dLast, bid: sellLot },
  });

  // Con una orden por monto, la comisión sale del mismo monto.
  const nominals = Math.floor(amount / (1 + fee.rate) / (buyLot / unitsPerLot(al30)));
  if (nominals < 1) return discard(traceId, "el monto no alcanza para un nominal de AL30");
  const buyCost = (nominals * buyLot) / unitsPerLot(al30);
  const buyFee = buyCost * fee.rate;
  const usdGross = (nominals * sellLot) / unitsPerLot(al30d);
  const sellFeeUsd = usdGross * fee.rate;
  const usdNet = round2(usdGross - sellFeeUsd);
  const pesosSpent = buyCost + buyFee;
  const effectiveMep = round2(pesosSpent / usdNet);
  const fees = round2(buyFee + sellFeeUsd * mep);

  const risks = [
    "Parking de 1 día: entre comprar el AL30 y vender el AL30D tenés que esperar un día hábil, y en ese día el precio de los bonos puede moverse.",
    `Si el dólar MEP baja de $${ars(effectiveMep)}, te hubiera convenido quedarte en pesos.`,
  ];

  const order = { asset: "AL30", market: MARKET, side: "buy", type: "market", settlement_term: TERM, amount: round2(amount) };
  let validation: ValidateOrderResult | undefined;
  try {
    validation = unwrap<ValidateOrderResult>(await mcp.callTool("validate_order", order));
  } catch (err) {
    addStep(traceId, "data", "No se pudo validar la compra de AL30 en IOL", { error: String(err) });
  }
  const feeNote = `Las comisiones son estimadas: ${feePercent(fee)} por punta, ${fee.source === "iol" ? feeRateText(fee) : "lo que IOL cobró hoy en compras reales de AL30 y AL30D"}.`;
  if (validation?.status === "requires_ddjj") {
    risks.push(
      "Para operar dólar MEP IOL pide firmar una declaración jurada (DDJJ). Sin firmarla no puede calcular el costo exacto.",
      `${feeNote} El costo exacto se confirma después de firmar la DDJJ.`,
    );
  } else {
    risks.push(feeNote);
    if (validation && validation.status !== "validated") {
      risks.push(`IOL no validó la orden${validation.message ? `: ${validation.message}` : "."}`);
    }
  }
  addStep(traceId, "reasoning", `MEP: $${ars(amount)} → US$${ars(usdNet)} netos (dólar efectivo $${ars(effectiveMep)})`, {
    tools: ["validate_order"],
    validation: validation?.status ?? "error",
    nominals,
    feeRate: fee.rate,
    feeSource: fee.source,
    feeSample: fee.sample,
    feesArs: fees,
  });

  return {
    id: "opt-mep",
    kind: "mep",
    instrument: "AL30 → AL30D",
    title: "Pasar a dólar MEP",
    amount: { currency: "ARS", amount },
    termDays: intent.termDays,
    finalAmount: { currency: "USD", amount: usdNet },
    netResult: { currency: "USD", amount: usdNet },
    fees: { currency: "ARS", amount: fees },
    riskLevel: "medio",
    risks,
    explanation:
      `Comprás ${nominals.toLocaleString("es-AR")} nominales del bono AL30 en pesos y, después de un día hábil, ` +
      `los vendés como AL30D en dólares. Con $${ars(amount)} te quedan US$${ars(usdNet)}, ` +
      `neto de comisiones y antes de impuestos: un dólar de $${ars(effectiveMep)}. ` +
      `Te conviene si al final del plazo el dólar MEP está por encima de ese valor.`,
    breakevenMep: effectiveMep,
    order: { type: "order", symbol: "AL30", market: "BCBA", side: "buy", amount, settlementTerm: "t1" },
    traceId,
  };
}
