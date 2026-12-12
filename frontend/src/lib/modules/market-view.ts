/**
 * Visión implícita del mercado (#91): lo que el mercado descuenta hoy, para mostrar al lado del
 * escenario histórico del Stress test. Es la respuesta de `GET /market-view` del backend
 * (`backend/src/routes/market-view.ts`), que sale de `get_options_chain` y `get_yield_curve`.
 */
export type CurveSlope = "positiva" | "plana" | "invertida";

export interface MarketView {
  asOf: string;
  options: {
    underlying: string;
    spot: number;
    /** Strike más cercano al spot en el vencimiento elegido. */
    atmStrike: number;
    /** YYYY-MM-DD. */
    expiration: string;
    daysToExpiry: number;
    /** Volatilidad implícita anual, en % (44.1 = 44,1 %). */
    impliedVolPct: number;
    /** ±1 desvío a 30 días: IV · √(30/365), en %. */
    impliedMove30dPct: number;
    source: "get_options_chain";
  };
  curve: {
    curveId: string;
    label: string;
    points: { ticker: string; days: number; tirPct: number }[];
    shortRatePct: number;
    longRatePct: number;
    slope: CurveSlope;
    source: "get_yield_curve";
  };
  /** 2-3 frases en castellano: qué está esperando el mercado. */
  readout: string[];
}
