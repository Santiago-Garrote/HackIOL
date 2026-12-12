/**
 * Contrato de una opción del Recomendador (M0-B6, #22).
 *
 * Misma forma que el `Option` provisorio de los esqueletos de frontend y backend,
 * así que pueden importarlo (o copiarlo) sin cambios. Solo tipos: sin dependencias.
 */

export type Currency = "ARS" | "USD";

export interface Money {
  currency: Currency;
  amount: number;
}

export type Profile = "conservador" | "moderado" | "agresivo";

export type InstrumentKind =
  | "caucion"
  | "lecap"
  | "bono_usd"
  | "bono_ars"
  | "mep"
  | "accion"
  | "cedear"
  | "opcion"
  | "fci";

export type RiskLevel = "bajo" | "medio" | "alto";

/** Lo que haría falta mandarle a IOL para ejecutar una opción. */
export type OrderIntent =
  | {
      type: "order";
      symbol: string;
      market: "BCBA" | "NYSE" | "NASDAQ";
      side: "buy" | "sell";
      amount?: number;
      quantity?: number;
      settlementTerm: "t0" | "t1";
    }
  | {
      type: "caucion";
      currency: Currency;
      amount: number;
      termDays: number;
    };

/** Una opción del Recomendador. */
export interface Option {
  id: string;
  kind: InstrumentKind;
  /** Ticker o nombre corto: "S29E7", "AL30 → AL30D", "Caución 1 día". */
  instrument: string;
  title: string;
  /** Monto que se invierte. */
  amount: Money;
  termDays: number;
  /** Lo que tenés al final del plazo, neto de comisiones y antes de impuestos. */
  finalAmount: Money;
  /**
   * Ganancia neta. En opciones que quedan en otra moneda (dólar MEP) viene en esa
   * moneda y es lo que tenés al final: la ganancia en pesos depende del dólar futuro.
   */
  netResult: Money;
  /** Tasa nominal anual, decimal (0.26 = 26%). */
  tna?: number;
  fees: Money;
  riskLevel: RiskLevel;
  risks: string[];
  /** Explicación en castellano llano. */
  explanation: string;
  /** Dólar MEP a partir del cual pasarse a dólares hubiera convenido más. */
  breakevenMep?: number;
  order: OrderIntent;
  /** Id de la traza de decisión que originó esta opción. */
  traceId: string;
}
