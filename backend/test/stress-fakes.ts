import { FixtureMcpClient } from "../src/mcp/fixture-client.js";
import type { McpClient } from "../src/mcp/types.js";
import type { Crisis } from "../src/stress/crises.js";
import type { Discovery, discoverCrisis } from "../src/stress/discover.js";

/**
 * Crisis de prueba con las ventanas que tienen `get_price_history` grabado en `fixtures/mcp/`.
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
 * `get_asset_info` falso para la cartera de fixtures (lo demás va a `fixtures/mcp/`): lo que IOL
 * informa de cada especie (tipo, moneda, sector, especies relacionadas). Sin entrada: tira, como
 * IOL sin fixture.
 */
export const ASSET_INFO: Record<string, unknown> = {
  GGAL: { symbol: "GGAL", type: "ACCIONES", currency: "peso_Argentino", sector: "Bancos" },
  BMA: { symbol: "BMA", type: "ACCIONES", currency: "peso_Argentino", sector: "Bancos" },
  YPFD: { symbol: "YPFD", type: "ACCIONES", currency: "peso_Argentino", sector: "Energía" },
  PAMP: { symbol: "PAMP", type: "ACCIONES", currency: "peso_Argentino", sector: "Energía" },
  AL30: { symbol: "AL30", type: "TitulosPublicos", currency: "peso_Argentino", related_symbols: ["AL30", "AL30D", "AL30C"] },
  S29E7: { symbol: "S29E7", type: "Letras", currency: "peso_Argentino" },
};

export function withAssetInfo(infos: Record<string, unknown> = ASSET_INFO, base: McpClient = new FixtureMcpClient()): McpClient {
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
