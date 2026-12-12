import type { MarketView } from "@/lib/modules/market-view";
import { API_MODE } from "./client";
import { call } from "./modules";

/**
 * API de la visión implícita del mercado (#91). Va aparte de `Api` para no pisarse con otras
 * historias. En vivo llama a `GET /market-view` (tools `get_options_chain` y `get_yield_curve`).
 */
export interface MarketViewApi {
  getMarketView(): Promise<MarketView>;
}

/** Valores del simulador del 12/12/2026 (GGAL 4983,07; curva de LECAP y BONCAP). */
export const MOCK_MARKET_VIEW: MarketView = {
  asOf: "2026-12-12T18:15:54.000Z",
  options: {
    underlying: "GGAL",
    spot: 4983.07,
    atmStrike: 5000,
    expiration: "2027-02-19",
    daysToExpiry: 69,
    impliedVolPct: 44.1,
    impliedMove30dPct: 12.6,
    source: "get_options_chain",
  },
  curve: {
    curveId: "ars-fija-soberana",
    label: "Pesos · tasa fija · soberana",
    points: [
      { ticker: "T15E7", days: 32, tirPct: 24.39 },
      { ticker: "S29E7", days: 46, tirPct: 26.91 },
      { ticker: "S16F7", days: 64, tirPct: 27.94 },
      { ticker: "S26F7", days: 74, tirPct: 28.54 },
      { ticker: "T30A7", days: 137, tirPct: 32.6 },
      { ticker: "T31Y7", days: 168, tirPct: 33.02 },
      { ticker: "T30J7", days: 198, tirPct: 33.01 },
      { ticker: "S16L7", days: 214, tirPct: 33.33 },
      { ticker: "TY30P", days: 1263, tirPct: 31.97 },
    ],
    shortRatePct: 24.39,
    longRatePct: 31.97,
    slope: "positiva",
    source: "get_yield_curve",
  },
  readout: [
    "Las opciones de GGAL descuentan una volatilidad de 44,1% anual: el mercado espera que la acción se mueva ±12,6% en los próximos 30 días (un desvío, unas 2 de cada 3 veces).",
    "La curva de tasa fija en pesos tiene pendiente positiva: 24,4% de TIR a 32 días y 32% a 1263 días; el mercado pide más tasa para prestar a plazo largo: descuenta tasas o inflación más altas más adelante, o cobra una prima por el riesgo de esperar.",
    "Comparalo con el escenario histórico: si la caída de esa crisis es mucho mayor que ±12,6%, es un evento de cola que hoy el mercado no está descontando.",
  ],
};

const mockMarketViewApi: MarketViewApi = {
  async getMarketView() {
    await new Promise((r) => setTimeout(r, 300));
    return structuredClone(MOCK_MARKET_VIEW);
  },
};

const httpMarketViewApi: MarketViewApi = {
  getMarketView: () => call("/market-view"),
};

export const marketViewApi: MarketViewApi = API_MODE === "live" ? httpMarketViewApi : mockMarketViewApi;
