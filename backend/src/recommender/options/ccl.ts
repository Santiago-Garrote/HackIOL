import type { Option, RecommendResponse } from "../../contracts.js";
import type { McpClient } from "../../mcp/types.js";
import { addStep } from "../../traces/store.js";
import { AR_MARKET, AR_TERM, MarketDiscovery } from "../market-discovery.js";
import { UNKNOWN_FEE_RATE, type FeeRate } from "./fee-rate.js";
import { conversionFeeRisk, convertToDollars } from "./mep.js";

type Intent = RecommendResponse["intent"];

const DISCARD = "CCL descartada: ";

const ars = (n: number) => n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Opción "pasar a dólar CCL" (#81): comprar el bono soberano en pesos y vender su especie `C` en dólares
 * cable. El par es el más operado hoy (`MarketDiscovery.dollarPair("ccl")`). No hay `kind` CCL: va como
 * `mep` con `instrument` "CCL <bono> → <bono>C". Mismo cálculo que MEP.
 */
export async function buildCclOption(
  intent: Intent,
  mcp: McpClient,
  traceId: string,
  fee: FeeRate = UNKNOWN_FEE_RATE,
  discovery: MarketDiscovery = new MarketDiscovery(mcp, traceId),
): Promise<Option | null> {
  const discard = (reason: string): null => {
    addStep(traceId, "alternatives", `${DISCARD}${reason}`);
    return null;
  };
  if (intent.amount.currency !== "ARS") return discard("el monto no está en pesos");
  const amount = intent.amount.amount;
  if (!(amount > 0)) return discard("monto inválido");

  const found = await discovery.dollarPair("ccl");
  if (!found.ok) return discard(found.reason);
  const pair = found.value;
  const { base, usd } = pair;

  const c = await convertToDollars(amount, pair, mcp, fee);
  if (!c) return discard(`el monto no alcanza para un nominal de ${base}`);
  addStep(traceId, "data", `Dólar CCL implícito ${base}/${usd}: $${ars(c.rate)}`, {
    tools: ["get_asset_quote"],
    pair: { base, usd, reason: pair.reason },
    [base]: { last: pair.baseQuote.last, ask: pair.baseQuote.ask, unitsPerLot: pair.baseQuote.unitsPerLot },
    [usd]: { last: pair.usdQuote.last, bid: pair.usdQuote.bid, unitsPerLot: pair.usdQuote.unitsPerLot },
  });
  addStep(traceId, "reasoning", `CCL: $${ars(amount)} → US$${ars(c.usdNet)} cable netos (dólar efectivo $${ars(c.effective)})`, {
    nominals: c.nominals,
    ccl: c.rate,
    validation: c.validation.status,
    feeRate: fee.rate,
    feeSource: fee.source,
    feeSample: fee.sample,
    buyFee: c.buyFee,
    sellFeeUsd: c.sellFeeUsd,
    feesArs: c.feesArs,
  });

  const unknownFee = c.buyFee.source === "desconocida" || c.sellFeeUsd.source === "desconocida";
  return {
    id: "opt-ccl",
    kind: "mep",
    instrument: `CCL ${base} → ${usd}`,
    title: "Pasar a dólar CCL (cable)",
    amount: { currency: "ARS", amount },
    termDays: intent.termDays,
    finalAmount: { currency: "USD", amount: c.usdNet },
    netResult: { currency: "USD", amount: c.usdNet },
    fees: { currency: "ARS", amount: c.feesArs },
    riskLevel: "medio",
    risks: [
      `Parking de 1 día: entre comprar el ${base} y vender el ${usd} tenés que esperar un día hábil, y en ese día el precio puede moverse.`,
      `Si el dólar baja de $${ars(c.effective)}, te hubiera convenido quedarte en pesos.`,
      "Los dólares cable quedan en una cuenta del exterior: sirven para mandar afuera, pero suelen valer más caros que el MEP.",
      conversionFeeRisk(c, fee),
      ...(c.validation.status === "requires_ddjj"
        ? ["IOL pide firmar una declaración jurada (DDJJ) para operarlo; el costo exacto se confirma después."]
        : c.validation.status !== "validated"
          ? [`IOL no validó la orden${c.validation.message ? `: ${c.validation.message}` : "."}`]
          : []),
    ],
    explanation:
      `Comprás ${c.nominals.toLocaleString("es-AR")} nominales del bono ${base} en pesos y, después de un día hábil, ` +
      `los vendés como ${usd} en dólares cable (CCL de hoy: $${ars(c.rate)}). Con $${ars(amount)} te quedan US$${ars(c.usdNet)}, ` +
      `${unknownFee ? "antes de la comisión (IOL la informa al validar)" : "neto de comisiones"} y antes de impuestos: un dólar de $${ars(c.effective)}. ` +
      `Te conviene si al final del plazo el dólar está por encima de ese valor.`,
    breakevenMep: c.effective,
    order: { type: "order", symbol: base, market: AR_MARKET, side: "buy", amount, settlementTerm: AR_TERM },
    traceId,
  };
}
