/**
 * MCP falso con la forma de las respuestas de IOL, para los tests del Recomendador.
 * Los números son los que devolvió el simulador el 12/12/2026 (copiados a mano a este archivo):
 * fijan los cálculos de los tests, no se usan en producción.
 */
import { fakeMcp, type FakeMcpHandler } from "../helpers/fake-mcp.js";

export type Handlers = Record<string, FakeMcpHandler>;

/** `get_asset_quote` con precio por lote, mejores puntas, lote y volumen nominal del día. */
export function bondQuote(last: number, { bid = null as number | null, ask = null as number | null, units = 100, volume = 800_000 } = {}) {
  return {
    trade: {
      lot_price: { currency: "ARS", value: last },
      total_nominal_volume: volume,
      units_per_lot: units,
      timestamp: "2026-12-12T14:49:27-03:00",
    },
    bids: bid == null ? [] : [{ side: "BID", price: bid, size: 1000, position: 1 }],
    asks: ask == null ? [] : [{ side: "OFFER", price: ask, size: 1000, position: 1 }],
  };
}

/** Cotizaciones del 12/12/2026 14:49 (AL30/AL30D) y 15:47 (GD30/GD30C). */
export const QUOTES: Record<string, ReturnType<typeof bondQuote>> = {
  AL30: bondQuote(84_953.43, { bid: 84_873.95, ask: 85_043.87, volume: 869_132 }),
  AL30D: bondQuote(51.33, { bid: 51.33, ask: 51.43, volume: 771_248 }),
  AL30C: bondQuote(47.6, { bid: 47.5, ask: 47.7, volume: 50_000 }),
  GD30: bondQuote(85_995.85, { bid: 86_022.07, ask: 86_194.28, volume: 1_131_666 }),
  GD30D: bondQuote(51.4, { bid: 51.35, ask: 51.45, volume: 300_000 }),
  GD30C: bondQuote(47.68, { bid: 47.49, ask: 47.59, volume: 1_222_700 }),
};

const point = (ticker: string, days: number, maturity: string, tir: number, tna: number | null, finalAmount: number | null, coupon: number | null = null, state = "fitted") => ({
  ticker,
  state,
  days,
  maturity_date: maturity,
  tir,
  tna,
  final_amount: finalAmount,
  coupon_rate: coupon,
});

export const FIJA_CURVE = {
  curve_id: "ars-fija-soberana",
  label: "Pesos · tasa fija · soberana",
  as_of: "2026-12-12T14:49:10-03:00",
  settlement_date: "2026-12-14",
  points: [
    point("T15E7", 32, "2027-01-15", 0.2243602675270111, 0.20413533517731164, 161.103773424662),
    point("S29E7", 46, "2027-01-29", 0.30214208780730556, 0.2669363192048575, 111.684903382708),
    point("S16F7", 64, "2027-02-16", 0.2895241186501589, 0.256986332624872, 105.667703609618),
    point("S26F7", 74, "2027-02-26", 0.276788340018141, 0.24685253115473493, 108.367620173136),
    point("T30A7", 137, "2027-04-30", 0.32873066181484933, 0.28761680212815044, 157.341021239411),
    point("T31Y7", 168, "2027-05-31", 0.3334619455263865, 0.2912569640746199, 151.562783656542),
    point("TY30P", 1263, "2030-05-30", 0.320396759954314, 0.2981703678833858, null, 0.295),
  ],
};

export const CER_CURVE = {
  curve_id: "ars-cer-soberana",
  label: "Pesos · CER · soberana",
  as_of: "2026-12-12T15:47:23-03:00",
  points: [
    point("TZXD6", 1, "2026-12-15", 0.1398166054585679, 0, 323.80607686620357, null, "shown"),
    point("X29E7", 46, "2027-01-29", 0.008296580385130703, 0.008265198035024568, 107.63201704122159),
    point("TZXM7", 107, "2027-03-31", 0.059149159899826165, 0, 242.907790818936),
    point("TZXY7", 168, "2027-05-31", 0.05088348902996076, 0, 133.04481922947664),
    point("TZXD7", 366, "2027-12-15", 0.10187556926580243, 0, 323.80607686620357),
  ],
};

export const USD_CURVE = {
  curve_id: "usd-bonares-soberana",
  label: "Dólares · Bonares · soberana",
  points: [point("AL30D", 1300, "2030-07-09", 0.1566, 0.1509, null, 0.0075), point("GD30D", 1300, "2030-07-09", 0.15, 0.145, null, 0.0075)],
};

export const CURVES = { "ars-fija-soberana": FIJA_CURVE, "ars-cer-soberana": CER_CURVE, "usd-bonares-soberana": USD_CURVE } as Record<string, unknown>;

/** `get_yield_curves`: el listado (sin puntos). */
export const CURVE_LISTING = Object.values(CURVES).map((c) => {
  const { curve_id, label } = c as { curve_id: string; label: string };
  return { curve_id, label };
});

export const SIMULATIONS: Record<string, unknown> = {
  "T15E7:1000000": {
    ticker: "T15E7", instrument_type: "BOND", payment_currency: "ARS", maturity_date: "2027-01-15T00:00:00",
    amount_invested_ars: 999999.8883, dirty_price_per100: 158.13, nominals: 632391, tir: 0.23678157843780534,
    annual_nominal_rate: 0.21440539350846688, total_to_collect: 1018805.7637979542, gain: 18805.8754979542,
  },
  "S16F7:500000": {
    ticker: "S16F7", instrument_type: "BILL", payment_currency: "ARS", maturity_date: "2027-02-16T00:00:00",
    amount_invested_ars: 499999.7496, dirty_price_per100: 101.14, nominals: 494364, tir: 0.2837177898199421,
    annual_nominal_rate: 0, total_to_collect: 522383.08627265197, gain: 22383.33667265193,
  },
  "X29E7:1000000": {
    ticker: "X29E7", instrument_type: "BILL", payment_currency: "ARS", maturity_date: "2027-01-29T00:00:00",
    tir: 0.01501863548205562, total_to_collect: 1001879.7147861661, gain: 1880.4513861661544,
  },
  "AL30D:1000000": {
    ticker: "AL30D", payment_currency: "USD", applied_exchange_rate: 1649.449569198007, amount_invested: 606.0892,
    maturity_date: "2030-07-09T00:00:00", tir: 0.15658993515196715,
  },
};

export const CAUCION_RATES: Record<number, unknown> = {
  1: { days: 1, due_date: "2026-12-13T00:00:00", rate: 20, min_amount: 100000 },
  7: { days: 7, due_date: "2026-12-19T00:00:00", rate: 20.1, min_amount: 100000 },
  14: { days: 14, due_date: "2026-12-26T00:00:00", rate: 19.9, min_amount: 100000 },
  30: { days: 30, due_date: "2027-01-11T00:00:00", rate: 20.1, min_amount: 100000 },
  60: { days: 60, due_date: "2027-02-10T00:00:00", rate: 20, min_amount: 100000 },
};

const REQUIRES_DDJJ = {
  result: {
    status: "requires_ddjj",
    message: "This operation requires a sworn declaration (DDJJ). Call get_ddjj to review it, then accept_ddjj to obtain a token.",
  },
};

/** Lo que responde IOL para un recomendador completo (sin FCI, que tiene sus propios tests). */
export function iolHandlers(): Handlers {
  return {
    get_yield_curves: () => ({ result: CURVE_LISTING }),
    get_yield_curve: (a) => {
      const c = CURVES[String(a.curve_id)];
      if (!c) throw new Error(`curva ${String(a.curve_id)} inexistente`);
      return c;
    },
    get_asset_quote: (a) => {
      const q = QUOTES[String(a.symbol)];
      if (!q) throw new Error(`sin cotización para ${String(a.symbol)}`);
      return q;
    },
    get_asset_info: (a) => ({ symbol: a.symbol, type: "TitulosPublicos", related_symbols: [a.symbol, `${String(a.symbol)}D`, `${String(a.symbol)}C`] }),
    simulate_fixed_income_by_amount: (a) => {
      const s = SIMULATIONS[`${String(a.ticker)}:${String(a.amount)}`];
      if (!s) throw new Error(`sin simulación para ${String(a.ticker)} por ${String(a.amount)}`);
      return s;
    },
    validate_order: () => REQUIRES_DDJJ,
    get_caucion_rate: (a) => CAUCION_RATES[Number(a.days)] ?? { error: `No term available for ${String(a.days)} days` },
    validate_caucion: () => ({ valid: true, validation_id: "v-caucion" }),
    get_fci_funds: () => ({ result: [] }),
    get_activities: () => ({ result: [] }),
  };
}

/** `fakeMcp` con las respuestas de `iolHandlers`, pisadas por `overrides`. */
export function iolMcp(overrides: Handlers = {}) {
  return fakeMcp({ ...iolHandlers(), ...overrides });
}
