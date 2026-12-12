import type { MarketView } from "@/lib/modules/market-view";
import { call } from "./http";

/**
 * API de la visión implícita del mercado (#91). Va aparte de `Api` para no pisarse con otras
 * historias. Llama a `GET /market-view` (tools `get_options_chain` y `get_yield_curve`).
 */
export interface MarketViewApi {
  getMarketView(): Promise<MarketView>;
}

export const marketViewApi: MarketViewApi = {
  getMarketView: () => call("/market-view"),
};

