/**
 * Respuestas con la forma de las tools del MCP de IOL, para armar MCPs falsos en los tests.
 * Los valores son inventados (parecidos a los del simulador del 12/12/2026): no son datos reales.
 */

/** `get_asset_quote`: `lotPrice` es el precio del lote; `unitsPerLot` 100 para bonos. */
export function quote(lotPrice: number, { unitsPerLot = 1, variation = 0.59, timestamp = "2026-12-12T14:49:27.945000-03:00" } = {}) {
  return {
    trade: {
      lot_price: { currency: "ARS", value: lotPrice },
      variation,
      timestamp,
      units_per_lot: unitsPerLot,
    },
    bids: [],
    asks: [],
    units_per_lot: unitsPerLot,
  };
}

/** `get_caucion_rate` colocadora en pesos. `rate` es TNA en porcentaje. */
export function caucionRate(days: number, rate = 20.1) {
  return { days, due_date: "2027-01-11T00:00:00", rate, min_amount: 100_000 };
}

/** `get_portfolio` con una acción, una letra y un bono. */
export const PORTFOLIO = {
  positions: [
    {
      quantity: 100,
      unit_price: 4959.09,
      average_entry_lot_price: 4800,
      asset: { symbol: "GGAL", description: "Grupo Financiero Galicia", type: "ACCIONES", units_per_lot: 1 },
    },
    {
      quantity: 1_000_000,
      unit_price: 1.09,
      average_entry_lot_price: 108.17,
      asset: { symbol: "S29E7", description: "Letra del Tesoro capitalizable", type: "LETRAS", units_per_lot: 100 },
    },
  ],
};

/** `get_stop_loss_and_take_profit`: un SL, un TP por porcentaje y una alarma apagada. */
export const STOP_LOSS_AND_TAKE_PROFIT = {
  result: [
    { id: "91234", asset: "GGAL", market: "BCBA", type: "stop_loss", condition: "price", trigger_price: 4460, reference_price: 4958.02, quantity: 100, order_type: "market", enabled: true },
    { id: "91233", asset: "YPFD", market: "BCBA", type: "take_profit", condition: "percent", trigger_price: 15, reference_price: 5832.45, quantity: 85, order_type: "market", enabled: true },
    { id: "91230", asset: "PAMP", market: "BCBA", type: "alarm", condition: "price", trigger_price: 5000, quantity: null, enabled: false },
  ],
};

/** `get_options_chain` de GGAL con una call y dos puts. */
export const GGAL_OPTIONS_CHAIN = {
  underlying: "GGAL",
  spot_price: 4983.07,
  options: [
    { symbol: "GFGC5000FE", option_type: "C", strike_price: 5000, expiration: "2027-02-19T17:00:00", implied_volatility: 0.4555, ask_price: 420, delta: 0.52 },
    { symbol: "GFGV5000FE", option_type: "V", strike_price: 5000, expiration: "2027-02-19T17:00:00", implied_volatility: 0.4262, ask_price: 380, delta: -0.47 },
    { symbol: "GFGV4600FE", option_type: "V", strike_price: 4600, expiration: "2027-02-19T17:00:00", implied_volatility: 0.44, ask_price: 190, delta: -0.28 },
  ],
};

/**
 * Lo mínimo para que `/recommend` arme opciones: caución (tasa + validación) y dólar MEP
 * (AL30 / AL30D). Lo demás que pida el Recomendador falla y esa opción queda descartada.
 */
export const RECOMMEND_HANDLERS = {
  get_caucion_rate: (args: Record<string, unknown>) => caucionRate(Number(args.days)),
  validate_caucion: () => ({ valid: true, fees: 1200 }),
  get_asset_quote: (args: Record<string, unknown>) => {
    if (args.symbol === "AL30") return quote(85_013.55, { unitsPerLot: 100 });
    if (args.symbol === "AL30D") return quote(58.2, { unitsPerLot: 100 });
    throw new Error(`sin cotización para ${String(args.symbol)} en el test`);
  },
};
