import type { CorporateEvent, IolGuard, ModuleTraceRequest, Portfolio, PutQuote, QuotesResponse } from "@/lib/modules/types";
import { API_MODE } from "./client";
import { recordModuleTrace } from "./mock";
import { MOCK_EVENTS, MOCK_GGAL_PUTS, MOCK_GUARDS, MOCK_POSITIONS } from "./moduleFixtures";

/**
 * API de los módulos del Auto inversor (#94). Va aparte de `Api` para no pisarse con
 * otras historias; mock y HTTP implementan lo mismo.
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
  /** Registra la decisión de un módulo como traza. La ejecución, si la hay, la enlaza. */
  recordDecision(req: ModuleTraceRequest): Promise<{ traceId: string }>;
}

const delay = (ms = 300) => new Promise((r) => setTimeout(r, ms));

const mockModulesApi: ModulesApi = {
  async getPortfolio() {
    await delay();
    return { positions: structuredClone(MOCK_POSITIONS), asOf: new Date().toISOString() };
  },
  async getCorporateEvents(symbols) {
    await delay();
    return MOCK_EVENTS.filter((e) => symbols.includes(e.symbol));
  },
  async getPuts(underlying) {
    await delay();
    return MOCK_GGAL_PUTS.filter((p) => p.underlying === underlying);
  },
  async getQuotes(symbols) {
    await delay(150);
    const quotes = MOCK_POSITIONS.filter((p) => symbols.includes(p.symbol)).map((p) => ({
      symbol: p.symbol,
      price: p.price,
      variationPct: null,
      time: null,
    }));
    return { quotes, missing: symbols.filter((s) => !quotes.some((q) => q.symbol === s)), asOf: new Date().toISOString() };
  },
  async getGuards() {
    await delay(150);
    return { guards: structuredClone(MOCK_GUARDS), asOf: new Date().toISOString() };
  },
  async recordDecision(req) {
    await delay(200);
    return { traceId: recordModuleTrace(req) };
  },
};

const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, { ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  if (!res.ok) throw new Error(`${init?.method ?? "GET"} ${path} → ${res.status}`);
  return (await res.json()) as T;
}

const httpModulesApi: ModulesApi = {
  getPortfolio: () => call("/portfolio"),
  getCorporateEvents: (symbols) => call(`/modules/collections?symbols=${encodeURIComponent(symbols.join(","))}`),
  getPuts: (underlying) => call(`/options/${encodeURIComponent(underlying)}/puts`),
  getQuotes: (symbols) => call(`/quotes?symbols=${encodeURIComponent(symbols.join(","))}`),
  getGuards: () => call("/modules/guards"),
  recordDecision: (req) => call("/modules/decision", { method: "POST", body: JSON.stringify(req) }),
};

export const modulesApi: ModulesApi = API_MODE === "live" ? httpModulesApi : mockModulesApi;
