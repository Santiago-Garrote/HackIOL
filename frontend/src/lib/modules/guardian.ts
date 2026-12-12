/**
 * Guardián de stop-loss / take-profit (#94).
 *
 * Por cada tenencia el usuario pone un % de pérdida (stop-loss) y un % de ganancia
 * (take-profit) respecto de su precio promedio de compra. `evaluateGuardian` compara
 * los precios de la cartera con esos umbrales y devuelve qué reglas saltaron. Nunca
 * ejecuta: cada alerta se convierte en una venta propuesta que pasa por el flujo de
 * siempre (validar → confirmar → DDJJ si hace falta).
 *
 * Precios: en vivo, el último precio de IOL (`GET /quotes` → `get_asset_quote`) se pisa
 * sobre la cartera con `withQuotes`. Los SL/TP que ya están armados en IOL (`get_stop_loss_and_take_profit`)
 * se muestran al lado con `guardPrice`; este módulo no crea ni borra órdenes.
 *
 * Funciones puras, sin imports en tiempo de ejecución, para poder testearlas con
 * `node --test` sin compilar.
 */
import type { Option, Profile } from "@/lib/contracts";
import type { IolGuard, ModuleTraceRequest, Position, Quote } from "./types";

/** Umbrales de una tenencia, en decimales (0.1 = 10 %). Sin valor = sin regla. */
export interface GuardianRule {
  symbol: string;
  stopLossPct?: number;
  takeProfitPct?: number;
}

export type GuardianTrigger = "stop_loss" | "take_profit";

export interface GuardianAlert {
  symbol: string;
  trigger: GuardianTrigger;
  /** Variación contra el precio promedio de compra, decimal (−0.12 = −12 %). */
  changePct: number;
  /** El umbral que saltó, decimal positivo. */
  thresholdPct: number;
  /** Precio que dispara la regla. */
  triggerPrice: number;
  price: number;
  quantity: number;
  /** Lo que entraría por vender todo al precio de hoy, antes de comisiones. */
  proceeds: number;
}

/** Tolerancia para que 4500 contra 5000 cuente como −10 % exacto pese al redondeo binario. */
const EPS = 1e-9;

const ars = (n: number) =>
  new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(n);
const pct = (d: number) => `${d > 0 ? "+" : ""}${(d * 100).toLocaleString("es-AR", { maximumFractionDigits: 1 })} %`;

export const TRIGGER_LABEL: Record<GuardianTrigger, string> = {
  stop_loss: "Stop-loss",
  take_profit: "Take-profit",
};

/**
 * La cartera con el último precio real de cada activo. Si no hay cotización (o no es un
 * número positivo), queda el precio de la cartera. No toca las posiciones originales.
 */
export function withQuotes(positions: Position[], quotes: Quote[]): Position[] {
  const bySymbol = new Map(quotes.map((q) => [q.symbol.toUpperCase(), q]));
  return positions.map((p) => {
    const q = bySymbol.get(p.symbol.toUpperCase());
    return q && Number.isFinite(q.price) && q.price > 0 ? { ...p, price: q.price } : p;
  });
}

/**
 * Precio al que salta un SL/TP armado en IOL. Con condición "percent", el % se aplica
 * desde el precio de referencia: hacia abajo para stop-loss, hacia arriba para el resto.
 */
export function guardPrice(guard: IolGuard): number | null {
  if (guard.triggerPrice === null) return null;
  if (guard.condition === "price") return guard.triggerPrice;
  if (guard.referencePrice === null) return null;
  const sign = guard.type === "stop_loss" ? -1 : 1;
  return guard.referencePrice * (1 + (sign * Math.abs(guard.triggerPrice)) / 100);
}

/** Los SL/TP/alarmas activos de IOL para un activo. */
export function guardsFor(symbol: string, guards: IolGuard[]): IolGuard[] {
  return guards.filter((g) => g.enabled && g.symbol.toUpperCase() === symbol.toUpperCase());
}

/**
 * Qué reglas saltaron. Una tenencia dispara a lo sumo una alerta: si el precio está
 * por debajo del stop-loss no puede estar a la vez por encima del take-profit.
 * Umbrales en 0, negativos o ausentes no cuentan. Ordena por la variación más extrema.
 */
export function evaluateGuardian(positions: Position[], rules: GuardianRule[]): GuardianAlert[] {
  const alerts: GuardianAlert[] = [];
  for (const rule of rules) {
    const p = positions.find((x) => x.symbol === rule.symbol);
    if (!p || p.quantity <= 0 || p.averageEntryPrice <= 0) continue;
    const changePct = p.price / p.averageEntryPrice - 1;
    const base = { symbol: p.symbol, changePct, price: p.price, quantity: p.quantity, proceeds: p.price * p.quantity };
    const sl = rule.stopLossPct ?? 0;
    const tp = rule.takeProfitPct ?? 0;
    if (sl > 0 && changePct <= -sl + EPS) {
      alerts.push({ ...base, trigger: "stop_loss", thresholdPct: sl, triggerPrice: p.averageEntryPrice * (1 - sl) });
    } else if (tp > 0 && changePct >= tp - EPS) {
      alerts.push({ ...base, trigger: "take_profit", thresholdPct: tp, triggerPrice: p.averageEntryPrice * (1 + tp) });
    }
  }
  return alerts.sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct));
}

/**
 * La venta que propone una alerta, lista para el flujo de ejecución. Vende toda la tenencia.
 * `feeRate`: la comisión que IOL cobró en las últimas órdenes de la cuenta (`GET /reference`);
 * `null` si no se pudo medir, y entonces el resultado va antes de comisiones (IOL las informa al validar).
 */
export function guardianSellOption(alert: GuardianAlert, position: Position, traceId: string, feeRate: number | null): Option {
  const fees = feeRate != null && feeRate > 0 ? alert.proceeds * feeRate : 0;
  const feeNote =
    feeRate != null && feeRate > 0
      ? ` Descontamos ${(feeRate * 100).toLocaleString("es-AR", { maximumFractionDigits: 2 })}% de comisión, lo que IOL te cobró en tus últimas órdenes.`
      : " El resultado es antes de comisiones: la comisión exacta la informa IOL al validar, antes de confirmar.";
  const cost = position.averageEntryPrice * position.quantity;
  const label = TRIGGER_LABEL[alert.trigger];
  return {
    id: `opt-guardian-${alert.trigger}-${alert.symbol.toLowerCase()}`,
    kind: "accion",
    instrument: alert.symbol,
    title: `Vender ${alert.quantity} ${alert.symbol} (${label} ${pct(alert.trigger === "stop_loss" ? -alert.thresholdPct : alert.thresholdPct)})`,
    amount: { currency: "ARS", amount: alert.proceeds },
    termDays: 0,
    finalAmount: { currency: "ARS", amount: alert.proceeds - fees },
    netResult: { currency: "ARS", amount: alert.proceeds - fees - cost },
    fees: { currency: "ARS", amount: fees },
    riskLevel: "bajo",
    risks: [
      "Vendés al precio de mercado: puede ser algo distinto del que ves ahora.",
      alert.trigger === "stop_loss"
        ? "Si el precio rebota después, te perdés la recuperación."
        : "Si el precio sigue subiendo, te perdés esa suba.",
    ],
    explanation: `Tu regla de ${label.toLowerCase()} para ${alert.symbol} saltó: está ${pct(alert.changePct)} contra tu precio de compra.${feeNote}`,
    order: { type: "order", symbol: alert.symbol, market: "BCBA", side: "sell", quantity: alert.quantity, settlementTerm: "t1" },
    traceId,
  };
}

/** Argumentos de `create_stop_loss_or_take_profit` para dejar la regla armada en IOL (camino en vivo). */
export function liveTriggerArgs(rule: GuardianRule, position: Position, trigger: GuardianTrigger) {
  const pctValue = trigger === "stop_loss" ? rule.stopLossPct : rule.takeProfitPct;
  return {
    asset: position.symbol,
    market: "BCBA" as const,
    type: trigger,
    condition: "percent" as const,
    trigger_price: Math.round((pctValue ?? 0) * 1000) / 10,
    reference_price: position.averageEntryPrice,
    quantity: position.quantity,
    order_type: "market" as const,
  };
}

/** Lo que queda en la traza cuando el guardián propone una venta (Disparador = SL/TP). */
export function guardianTraceRequest(alert: GuardianAlert, position: Position, rule: GuardianRule, profile: Profile): ModuleTraceRequest {
  const label = TRIGGER_LABEL[alert.trigger];
  const threshold = alert.trigger === "stop_loss" ? -alert.thresholdPct : alert.thresholdPct;
  return {
    module: "guardian",
    profile,
    trigger: `${label} de ${alert.symbol}: el precio (${ars(alert.price)}) cruzó tu umbral de ${pct(threshold)} (${ars(alert.triggerPrice)})`,
    data: { summary: `Precio y precio promedio de compra de ${alert.symbol} consultados en IOL`, tools: ["get_portfolio", "get_asset_quote"] },
    reasoning: [
      `Compraste ${alert.symbol} a ${ars(position.averageEntryPrice)} en promedio; hoy está a ${ars(alert.price)} (${pct(alert.changePct)}).`,
      `Tu regla dice: si se mueve ${pct(threshold)} o más, proponer vender.`,
      `Proponemos vender las ${alert.quantity} unidades. No se ejecuta nada sin tu confirmación.`,
      "En IOL esta misma regla se puede dejar armada con create_stop_loss_or_take_profit (venta automática a mercado).",
    ],
    alternatives: [
      { label: `Vender ${alert.quantity} ${alert.symbol}`, value: ars(alert.proceeds), verdict: "elegida", why: `Es lo que dice tu regla de ${label.toLowerCase()}.` },
      {
        label: "Mantener la posición",
        verdict: "posible",
        why:
          alert.trigger === "stop_loss"
            ? "Podés esperar un rebote, pero la regla la pusiste para no perder más que esto."
            : "Podés esperar más suba, pero la regla la pusiste para asegurar esta ganancia.",
      },
      ...(rule.stopLossPct && rule.takeProfitPct
        ? [{ label: "Mover el umbral", verdict: "posible" as const, why: "Podés cambiar el % de la regla y volver a revisar." }]
        : []),
    ],
    decision: { summary: `Proponer vender ${alert.quantity} ${alert.symbol} por ${ars(alert.proceeds)}`, why: `Saltó tu ${label.toLowerCase()} (${pct(threshold)}).` },
  };
}
