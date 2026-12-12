import type { Option } from "../src/contracts.js";
import type { McpClient } from "../src/mcp/types.js";
import { rememberOptions } from "../src/recommender/store.js";
import type { Crisis } from "../src/stress/crises.js";
import type { Discovery, discoverCrisis } from "../src/stress/discover.js";
import { PORTFOLIO, PRICE_HISTORY } from "./stress-iol-data.js";

/**
 * MCP de IOL falso, en memoria: `get_portfolio` y `get_price_history` salen de `stress-iol-data.ts`.
 * Un `get_price_history` sin datos tira, como IOL cuando no tiene la historia. Otra tool también tira.
 */
export function fakeIolMcp(): McpClient {
  return {
    async callTool<T>(name: string, args: Record<string, unknown> = {}) {
      if (name === "get_portfolio") return structuredClone(PORTFOLIO) as T;
      if (name === "get_price_history") {
        const bars = PRICE_HISTORY[`${String(args.symbol)}|${String(args.from_date)}|${String(args.to_date)}`];
        if (!bars) throw new Error(`sin get_price_history para ${String(args.symbol)} ${String(args.from_date)}→${String(args.to_date)}`);
        return { bars: bars.map(([date, close]) => ({ date, close })) } as T;
      }
      throw new Error(`MCP falso: sin respuesta para ${name}`);
    },
  };
}

/**
 * Crisis de prueba con las ventanas que tienen `get_price_history` en `stress-iol-data.ts`.
 * En la app estas crisis las encuentra la IA buscando en internet; acá las inyectamos como si
 * la búsqueda las hubiera devuelto, sin red.
 */
const crisis = (id: string, name: string, date: string, from: string, to: string): Crisis => ({
  id,
  name,
  date,
  window: { from, to },
  summary: `Crisis de prueba ${name}`,
  tags: [],
});

export const FIXTURE_CRISES: Crisis[] = [
  crisis("web-cepo-2015", "Salida del cepo 2015", "2015-12-17", "2015-12-14", "2016-01-15"),
  crisis("web-corrida-2018", "Corrida cambiaria 2018", "2018-04-27", "2018-04-26", "2018-09-28"),
  crisis("web-paso-2019", "PASO 2019", "2019-08-11", "2019-08-09", "2019-08-30"),
  crisis("web-elecciones-2021", "Elecciones legislativas 2021", "2021-09-12", "2021-09-10", "2021-11-19"),
  crisis("web-paso-2023", "PASO 2023", "2023-08-13", "2023-08-11", "2023-08-31"),
  crisis("web-devaluacion-2023", "Devaluación de diciembre 2023", "2023-12-12", "2023-12-08", "2023-12-29"),
];

export const PASO_2019 = FIXTURE_CRISES[2];

/** `deps.discover` falso: siempre "encuentra" `c` en internet. */
export function discoverAs(c: Crisis): typeof discoverCrisis {
  return async (): Promise<Discovery> => ({ crisis: c, reason: `Se parece a ${c.name}`, sources: [{ url: "https://example.com/" + c.id }] });
}

/**
 * `get_asset_info` falso para la cartera de fixtures (lo demás va a `fakeIolMcp`): lo que IOL
 * informa de cada especie (tipo, moneda, sector, especies relacionadas). Sin entrada: tira, como
 * IOL sin datos.
 */
export const ASSET_INFO: Record<string, unknown> = {
  GGAL: { symbol: "GGAL", type: "ACCIONES", currency: "peso_Argentino", sector: "Bancos" },
  BMA: { symbol: "BMA", type: "ACCIONES", currency: "peso_Argentino", sector: "Bancos" },
  YPFD: { symbol: "YPFD", type: "ACCIONES", currency: "peso_Argentino", sector: "Energía" },
  PAMP: { symbol: "PAMP", type: "ACCIONES", currency: "peso_Argentino", sector: "Energía" },
  AL30: { symbol: "AL30", type: "TitulosPublicos", currency: "peso_Argentino", related_symbols: ["AL30", "AL30D", "AL30C"] },
  S29E7: { symbol: "S29E7", type: "Letras", currency: "peso_Argentino" },
};

export function withAssetInfo(infos: Record<string, unknown> = ASSET_INFO, base: McpClient = fakeIolMcp()): McpClient {
  return {
    async callTool<T>(name: string, args: Record<string, unknown> = {}) {
      if (name === "get_asset_info") {
        const info = infos[String(args.symbol)];
        if (info) return info as T;
        throw new Error(`sin get_asset_info para ${String(args.symbol)}`);
      }
      return base.callTool<T>(name, args);
    },
  };
}

/** `fetch` falso de la Messages API: devuelve `text` con una cita. */
export function fakeAnthropic(text: string): typeof fetch {
  return (async () =>
    new Response(
      JSON.stringify({ content: [{ type: "text", text, citations: [{ url: "https://www.byma.com.ar/emisor", title: "BYMA" }] }] }),
      { status: 200 },
    )) as typeof fetch;
}

/**
 * Opciones del Recomendador ya recordadas (como si `/recommend` las hubiera devuelto), sin correr el
 * Recomendador: dólar MEP, caución y una acción. Devuelve las opciones y el id de su traza.
 */
export function seedOptions(traceId = "trace-recomendador-falso"): { options: Option[]; traceId: string } {
  const ars = (amount: number) => ({ currency: "ARS" as const, amount });
  const base = { termDays: 30, fees: ars(0), riskLevel: "medio" as const, risks: [], explanation: "", traceId };
  const options: Option[] = [
    {
      ...base,
      id: `${traceId}-mep`,
      kind: "mep",
      instrument: "AL30 → AL30D",
      title: "Dólar MEP",
      amount: ars(400_000),
      finalAmount: ars(400_000),
      netResult: ars(0),
      order: { type: "order", symbol: "AL30", market: "BCBA", side: "buy", amount: 400_000, settlementTerm: "t1" },
    },
    {
      ...base,
      id: `${traceId}-caucion`,
      kind: "caucion",
      instrument: "Caución 30 días",
      title: "Caución a 30 días",
      amount: ars(400_000),
      finalAmount: ars(410_000),
      netResult: ars(10_000),
      tna: 0.3,
      order: { type: "order", symbol: "CAUCION", market: "BCBA", side: "buy", amount: 400_000, settlementTerm: "t0" },
    },
    {
      ...base,
      id: `${traceId}-ggal`,
      kind: "accion",
      instrument: "GGAL",
      title: "Acciones de Galicia",
      amount: ars(200_000),
      finalAmount: ars(200_000),
      netResult: ars(0),
      order: { type: "order", symbol: "GGAL", market: "BCBA", side: "buy", amount: 200_000, settlementTerm: "t1" },
    },
  ];
  rememberOptions(options);
  return { options, traceId };
}
