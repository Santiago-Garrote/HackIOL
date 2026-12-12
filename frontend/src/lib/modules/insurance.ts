/**
 * Seguro con opciones (#94): para una posición en acciones con opciones en BYMA, sugerir la compra de un put
 * de protección. Solo perfil agresivo, y solo compra de puts (lo garantiza
 * `checkPolicy`, que corre igual antes de validar).
 *
 * Datos: `get_options_chain` (M0-B12, chequeado contra el simulador el 12/12/2026).
 * Los tickers de BYMA son base + V (put) + ejercicio + vencimiento: GFGV4600FE es un
 * put de GGAL a $ 4.600 que vence en febrero. Cuántas acciones cubre cada contrato lo informa
 * IOL (`units_per_lot` de `get_asset_quote` sobre el put, vía `GET /reference/contract/:symbol`).
 */
import type { Option, Profile } from "@/lib/contracts";
import type { ModuleTraceRequest, Position, PutQuote } from "./types";

/** Vencimiento mínimo para que la cobertura sirva de algo (días corridos). */
export const MIN_DAYS = 30;
/** Ejercicio buscado: ~7 % por debajo del precio (deducible del seguro). */
export const TARGET_STRIKE_RATIO = 0.93;

export interface PutSuggestion {
  put: PutQuote;
  contracts: number;
  /** Acciones que cubre cada contrato, según IOL. */
  contractSize: number;
  /** Prima total a pagar: ask × acciones por contrato × contratos. */
  premium: number;
  /** Cuánto podés perder como máximo hasta el vencimiento, con prima incluida. */
  maxLoss: number;
  /** Prima como % de lo que vale la posición. */
  premiumPct: number;
  daysToExpiry: number;
  /** Los otros puts mirados, para la traza. */
  considered: PutQuote[];
}

const DAY_MS = 86_400_000;
const days = (from: string, to: string) => Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / DAY_MS);
const ars = (n: number) =>
  new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(n);
const day = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/**
 * El put que proponemos: el vencimiento más cercano con al menos `MIN_DAYS` días y,
 * dentro de ese vencimiento, el ejercicio más alto que quede en o debajo del 93 % del
 * precio. `null` si la tenencia no llega a un contrato o no hay puts con precio.
 * `contractSize`: acciones por contrato, como las informa IOL para la serie de puts.
 */
export function suggestProtectivePut(position: Position, puts: PutQuote[], today: string, contractSize: number): PutSuggestion | null {
  if (!(contractSize > 0)) return null;
  const contracts = Math.floor(position.quantity / contractSize);
  if (contracts < 1) return null;
  const candidates = puts.filter(
    (p) => p.underlying === position.symbol && p.ask !== null && p.ask > 0 && days(today, p.expiration) >= MIN_DAYS && p.strike < position.price,
  );
  if (candidates.length === 0) return null;
  const expiration = candidates.map((p) => p.expiration).sort()[0];
  const sameExpiry = candidates.filter((p) => p.expiration === expiration).sort((a, b) => b.strike - a.strike);
  const target = position.price * TARGET_STRIKE_RATIO;
  const put = sameExpiry.find((p) => p.strike <= target) ?? sameExpiry[sameExpiry.length - 1];
  const premium = (put.ask ?? 0) * contractSize * contracts;
  const covered = contracts * contractSize;
  const maxLoss = (position.price - put.strike) * covered + premium;
  return {
    put,
    contracts,
    contractSize,
    premium,
    maxLoss,
    premiumPct: premium / (position.price * position.quantity),
    daysToExpiry: days(today, put.expiration),
    considered: sameExpiry,
  };
}

/**
 * La compra del put, lista para el flujo de ejecución (validar → confirmar). `feeRate`: la comisión
 * que IOL cobró en las últimas órdenes de la cuenta (`GET /reference`); `null` si no se pudo medir,
 * y entonces el costo va sin comisión (IOL la informa al validar).
 */
export function insuranceOption(s: PutSuggestion, traceId: string, feeRate: number | null): Option {
  const fees = feeRate != null && feeRate > 0 ? s.premium * feeRate : 0;
  const feeNote =
    feeRate != null && feeRate > 0
      ? ` Sumamos ${(feeRate * 100).toLocaleString("es-AR", { maximumFractionDigits: 2 })}% de comisión, lo que IOL te cobró en tus últimas órdenes.`
      : " La comisión exacta la informa IOL al validar, antes de confirmar.";
  return {
    id: `opt-seguro-${s.put.symbol.toLowerCase()}`,
    kind: "opcion",
    instrument: s.put.symbol,
    title: `Comprar ${s.contracts} put ${s.put.symbol} (seguro de ${s.put.underlying} a ${ars(s.put.strike)})`,
    amount: { currency: "ARS", amount: s.premium },
    termDays: s.daysToExpiry,
    finalAmount: { currency: "ARS", amount: 0 },
    netResult: { currency: "ARS", amount: -(s.premium + fees) },
    fees: { currency: "ARS", amount: fees },
    riskLevel: "medio",
    risks: [
      `Si ${s.put.underlying} no baja del ejercicio, el put vence sin valor y perdés la prima entera.`,
      "Las opciones de BYMA tienen poco volumen: el precio de compra puede ser peor que el que ves.",
    ],
    explanation: `Pagás ${ars(s.premium)} para poder vender tus acciones a ${ars(s.put.strike)} hasta el ${day(s.put.expiration)}, aunque el precio caiga más.${feeNote}`,
    order: { type: "order", symbol: s.put.symbol, market: "BCBA", side: "buy", quantity: s.contracts, settlementTerm: "t0" },
    traceId,
  };
}

/** Lo que queda en la traza cuando el usuario pide el seguro. */
export function insuranceTraceRequest(position: Position, s: PutSuggestion, profile: Profile): ModuleTraceRequest {
  const covered = s.contracts * s.contractSize;
  return {
    module: "seguro",
    profile,
    trigger: `Pediste asegurar tus ${position.quantity} ${position.symbol} (${ars(position.price * position.quantity)})`,
    data: { summary: `Cadena de opciones de ${position.symbol} y tu tenencia`, tools: ["get_portfolio", "get_options_chain", "get_asset_quote"] },
    reasoning: [
      `${position.symbol} está a ${ars(position.price)}. Buscamos puts que venzan en ${MIN_DAYS} días o más.`,
      `Elegimos el ejercicio más alto debajo del ${Math.round(TARGET_STRIKE_RATIO * 100)} % del precio: aguantás una caída chica y te cubrís de las grandes.`,
      `Según IOL, cada contrato cubre ${s.contractSize} acciones: ${s.contracts} contrato${s.contracts === 1 ? "" : "s"} cubre${s.contracts === 1 ? "" : "n"} ${covered}. Prima: ${ars(s.premium)} (${(s.premiumPct * 100).toLocaleString("es-AR", { maximumFractionDigits: 1 })} % de la posición).`,
      `Pase lo que pase hasta el ${day(s.put.expiration)}, lo máximo que perdés es ${ars(s.maxLoss)}.`,
      `Tu perfil ${profile} permite opciones, pero solo comprar puts de protección.`,
    ],
    alternatives: s.considered.map((p) => ({
      label: `${p.symbol} · ejercicio ${ars(p.strike)}`,
      value: p.ask === null ? "sin precio" : `${ars(p.ask * s.contractSize * s.contracts)} de prima`,
      verdict: p.symbol === s.put.symbol ? ("elegida" as const) : ("descartada" as const),
      why:
        p.symbol === s.put.symbol
          ? "Equilibra prima y protección."
          : p.strike > s.put.strike
            ? "Protege más, pero la prima es más cara."
            : "Más barato, pero solo cubre caídas muy grandes.",
    })),
    decision: { summary: `Proponer comprar ${s.contracts} ${s.put.symbol} por ${ars(s.premium)}`, why: "Acota la pérdida máxima de tu posición hasta el vencimiento." },
  };
}
