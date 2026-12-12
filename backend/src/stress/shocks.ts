import type { McpClient } from "../mcp/types.js";
import type { Crisis } from "./crises.js";
import type { WebCitation, WebSearchOptions } from "../ai/web-search.js";
import { suggestProxiesOnline } from "./classify-asset.js";
import { DOLLAR_PAIRS, type AssetClass } from "./proxies.js";

/** Lo que devuelve `get_price_history` (ver docs/info/mcp.md). */
interface PriceHistory {
  bars?: Array<{ date: string; close: number }>;
}

export interface Shock {
  /** Retorno entre el primer y el último cierre de la ventana, decimal (-0.6 = -60%). */
  pct: number;
  /** Símbolo cuyos precios se usaron. */
  symbolUsed: string;
  /** Si `symbolUsed` es un proxy, el ticker que reemplaza. */
  proxy?: string;
  /** De dónde salió el proxy: otro activo de la misma clase en la cartera/opciones, o internet. */
  proxySource?: "cartera" | "internet";
  /** Fuentes de la búsqueda web, si el proxy salió de internet. */
  citations?: WebCitation[];
  first: { date: string; close: number };
  last: { date: string; close: number };
}

/** Una llamada a IOL hecha para el stress test; va a la traza. */
export interface ToolCall {
  tool: string;
  args: Record<string, unknown>;
  bars?: number;
  /** Error de IOL para este símbolo: el activo queda "sin datos" en vez de cortar todo el Stress test. */
  error?: string;
}

export function historyArgs(symbol: string, crisis: Crisis) {
  return { symbol, market: "BCBA", from_date: crisis.window.from, to_date: crisis.window.to };
}

/**
 * Primer y último cierre del símbolo en la ventana, o null si no cotizaba (menos de 2 barras) o si IOL
 * no tiene su historia (el error queda en el log de la traza).
 */
async function windowCloses(mcp: McpClient, symbol: string, crisis: Crisis, log?: ToolCall[]) {
  const args = historyArgs(symbol, crisis);
  let res: PriceHistory;
  try {
    res = await mcp.callTool<PriceHistory>("get_price_history", args);
  } catch (err) {
    log?.push({ tool: "get_price_history", args, bars: 0, error: err instanceof Error ? err.message : String(err) });
    return null;
  }
  const bars = (res?.bars ?? []).filter((b) => Number.isFinite(b.close) && b.close > 0);
  log?.push({ tool: "get_price_history", args, bars: bars.length });
  if (bars.length < 2) return null;
  const sorted = [...bars].sort((a, b) => a.date.localeCompare(b.date));
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  return { first: { date: first.date, close: first.close }, last: { date: last.date, close: last.close } };
}

/**
 * Shock de un símbolo en una crisis (#52): retorno entre el primer y el último cierre de la
 * ventana según `get_price_history`. Si el símbolo no tiene historia ahí, prueba como proxy (#75)
 * los activos de la misma clase que ya están en la cartera u opciones (`peers`) y después los
 * comparables que sugiera una búsqueda en internet, siempre validados con `get_price_history`.
 * null si nada tiene datos.
 */
export async function computeShock(
  mcp: McpClient,
  symbol: string,
  crisis: Crisis,
  assetClass?: AssetClass,
  log?: ToolCall[],
  opts: { web?: WebSearchOptions & { noWeb?: boolean }; peers?: string[] } = {},
): Promise<Shock | null> {
  const own = await windowCloses(mcp, symbol, crisis, log);
  if (own) return { pct: own.last.close / own.first.close - 1, symbolUsed: symbol, ...own };
  const tried = new Set([symbol]);
  for (const candidate of opts.peers ?? []) {
    if (tried.has(candidate)) continue;
    tried.add(candidate);
    const w = await windowCloses(mcp, candidate, crisis, log).catch(() => null);
    if (w) return { pct: w.last.close / w.first.close - 1, symbolUsed: candidate, proxy: symbol, proxySource: "cartera", ...w };
  }
  // Nada de la cartera sirve: pedimos comparables a internet y los probamos en IOL.
  if (!assetClass || assetClass === "pesos" || opts.web?.noWeb) return null;
  const online = await suggestProxiesOnline(symbol, assetClass, crisis.window, opts.web);
  for (const candidate of online?.symbols ?? []) {
    if (tried.has(candidate)) continue;
    tried.add(candidate);
    const w = await windowCloses(mcp, candidate, crisis, log).catch(() => null);
    if (w)
      return {
        pct: w.last.close / w.first.close - 1,
        symbolUsed: candidate,
        proxy: symbol,
        proxySource: "internet",
        citations: online?.citations ?? [],
        ...w,
      };
  }
  return null;
}

export interface DollarShock {
  /** Suba del dólar implícito (pesos / dólares del mismo bono), decimal. */
  pct: number;
  pair: [string, string];
  from: number;
  to: number;
}

/** Shock del dólar MEP: cociente entre la especie en pesos y en dólares del mismo bono. */
export async function computeDollarShock(mcp: McpClient, crisis: Crisis, log?: ToolCall[]): Promise<DollarShock | null> {
  for (const [ars, usd] of DOLLAR_PAIRS) {
    const a = await windowCloses(mcp, ars, crisis, log);
    if (!a) continue;
    const d = await windowCloses(mcp, usd, crisis, log);
    if (!d) continue;
    const from = a.first.close / d.first.close;
    const to = a.last.close / d.last.close;
    return { pct: to / from - 1, pair: [ars, usd], from, to };
  }
  return null;
}
