import type { CorporateEvent, IolGuard, ModuleTraceRequest, Portfolio, PutQuote, QuotesResponse } from "@/lib/modules/types";
import { call } from "./http";

/**
 * API de los módulos del Auto inversor (#94). Va aparte de `Api` para no pisarse con
 * otras historias. Siempre contra el backend real.
 *
 * Camino en vivo (tools del MCP de IOL): cartera con `get_portfolio`, cobros con
 * `get_next_corporate_events`, puts con `get_options_chain`. El guardián SL/TP lee el
 * último precio con `get_asset_quote` (`/quotes`) y los SL/TP ya armados con
 * `get_stop_loss_and_take_profit` (`/modules/guards`); no crea órdenes.
 */
export interface ModulesApi {
  getPortfolio(): Promise<Portfolio>;
  getCorporateEvents(symbols: string[]): Promise<CorporateEvent[]>;
  getPuts(underlying: string): Promise<PutQuote[]>;
  /** Último precio de IOL (BCBA, t1) de cada símbolo. */
  getQuotes(symbols: string[]): Promise<QuotesResponse>;
  /** SL/TP y alarmas ya armados en la cuenta de IOL (solo lectura). */
  getGuards(): Promise<{ guards: IolGuard[]; asOf: string }>;
  /** Unidades del subyacente que cubre un contrato (o lote) del símbolo, según IOL. `null` si IOL no lo informó. */
  getContractSize(symbol: string): Promise<number | null>;
  /** Registra la decisión de un módulo como traza. La ejecución, si la hay, la enlaza. */
  recordDecision(req: ModuleTraceRequest): Promise<{ traceId: string }>;
}

/** Misma URL base y mismo `ApiError` que el resto del cliente, para que los errores se vean con `describeError`. */
export { call };

export const modulesApi: ModulesApi = {
  getPortfolio: () => call("/portfolio"),
  getCorporateEvents: (symbols) => call(`/modules/collections?symbols=${encodeURIComponent(symbols.join(","))}`),
  getPuts: (underlying) => call(`/options/${encodeURIComponent(underlying)}/puts`),
  getQuotes: (symbols) => call(`/quotes?symbols=${encodeURIComponent(symbols.join(","))}`),
  getGuards: () => call("/modules/guards"),
  getContractSize: (symbol) =>
    call<{ unitsPerLot: number | null }>(`/reference/contract/${encodeURIComponent(symbol)}`, undefined, "/reference/contract/:symbol").then(
      (r) => (typeof r.unitsPerLot === "number" && r.unitsPerLot > 0 ? r.unitsPerLot : null),
    ),
  recordDecision: (req) => call("/modules/decision", { method: "POST", body: JSON.stringify(req) }),
};

