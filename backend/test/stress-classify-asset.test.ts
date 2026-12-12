import { beforeEach, describe, expect, it, vi } from "vitest";
import { FixtureMcpClient } from "../src/mcp/fixture-client.js";
import type { McpClient } from "../src/mcp/types.js";
import { applyShocks, portfolioTargets } from "../src/stress/apply.js";
import { classFromIolInfo, clearAssetClassCache, resolveAssetClass } from "../src/stress/classify-asset.js";
import { getCrisis } from "../src/stress/crises.js";
import { computeShock } from "../src/stress/shocks.js";

/** MCP que responde `get_asset_info` con `infos[symbol]` y tira para lo demás. */
function infoMcp(infos: Record<string, unknown>): McpClient {
  return {
    async callTool<T>(name: string, args: Record<string, unknown> = {}) {
      if (name === "get_asset_info" && infos[String(args.symbol)]) return infos[String(args.symbol)] as T;
      throw new Error(`sin fixture: ${name}`);
    },
  };
}

/** `fetch` falso de la Messages API: devuelve `text` con una cita. */
function fakeFetch(text: string) {
  return vi.fn(async () =>
    new Response(
      JSON.stringify({
        content: [{ type: "text", text, citations: [{ url: "https://www.byma.com.ar/emisor", title: "BYMA" }] }],
      }),
      { status: 200 },
    ),
  ) as unknown as typeof fetch;
}

beforeEach(() => clearAssetClassCache());

describe("resolveAssetClass: IOL → internet → lista fija", () => {
  it("usa el sector de get_asset_info si IOL lo trae", async () => {
    const mcp = infoMcp({ XBNK: { symbol: "XBNK", type: "ACCIONES", sector: "Bancos", currency: "peso_Argentino" } });
    const r = await resolveAssetClass(mcp, "XBNK", "ACCIONES", { apiKey: "" });
    expect(r).toMatchObject({ assetClass: "banco", source: "iol" });
    expect(r.detail).toContain("Bancos");
  });

  it("decide CEDEAR, letra y bono en dólares solo con el tipo y los símbolos relacionados de IOL", () => {
    expect(classFromIolInfo("AAPL", { type: "CEDEARS" })?.assetClass).toBe("cedear");
    expect(classFromIolInfo("S29E7", { type: "Letras", currency: "peso_Argentino" })?.assetClass).toBe("pesos");
    expect(classFromIolInfo("FCI1", { type: "Fondo Común de Inversión" })?.assetClass).toBe("pesos");
    expect(
      classFromIolInfo("AL30", { type: "TitulosPublicos", currency: "peso_Argentino", related_symbols: ["AL30", "AL30D", "AL30C"] })?.assetClass,
    ).toBe("bono_usd");
    // Acción sin sector: IOL no alcanza.
    expect(classFromIolInfo("GGAL", { type: "ACCIONES" })).toBeNull();
  });

  it("si IOL no trae sector, pregunta a internet y guarda las URLs", async () => {
    const mcp = infoMcp({ NUEVA: { symbol: "NUEVA", type: "ACCIONES" } });
    const fetchImpl = fakeFetch('```json\n{"assetClass": "energia", "reason": "Distribuidora eléctrica"}\n```');
    const r = await resolveAssetClass(mcp, "NUEVA", "ACCIONES", { apiKey: "test", fetchImpl });
    expect(r).toMatchObject({ assetClass: "energia", source: "internet", detail: "Distribuidora eléctrica" });
    expect(r.citations?.[0].url).toBe("https://www.byma.com.ar/emisor");
    // Cacheado por símbolo: la segunda vez no vuelve a la API.
    await resolveAssetClass(mcp, "NUEVA", "ACCIONES", { apiKey: "test", fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("descarta una respuesta de internet con una clase inválida y cae a la lista fija", async () => {
    const fetchImpl = fakeFetch('{"assetClass": "cripto", "reason": "?"}');
    const r = await resolveAssetClass(infoMcp({}), "YPFD", "ACCIONES", { apiKey: "test", fetchImpl });
    expect(r).toMatchObject({ assetClass: "energia", source: "fija" });
  });

  it("sin get_asset_info y sin key usa la lista fija", async () => {
    const mcp = new FixtureMcpClient();
    expect(await resolveAssetClass(mcp, "GGAL", "ACCIONES", { apiKey: "" })).toMatchObject({ assetClass: "banco", source: "fija" });
    expect(await resolveAssetClass(mcp, "S29E7", "Letras", { apiKey: "" })).toMatchObject({ assetClass: "pesos", source: "fija" });
    expect(await resolveAssetClass(mcp, "AL30", "TIT. PUBLICOS", { apiKey: "" })).toMatchObject({ assetClass: "bono_usd", source: "fija" });
  });
});

describe("applyShocks deja en el resultado de dónde salió cada clase", () => {
  it("cartera de fixtures sin key: todas las clases salen de la lista fija", async () => {
    const mcp = new FixtureMcpClient();
    const targets = await portfolioTargets(mcp);
    const res = await applyShocks(mcp, getCrisis("paso-2019")!, targets, [], { web: { apiKey: "" } });
    expect(res.classes.length).toBe(targets.length);
    expect(res.classes.every((c) => c.source === "fija")).toBe(true);
  });
});

describe("proxy buscado en internet", () => {
  it("si la tabla semilla no tiene datos, prueba los tickers sugeridos con get_price_history", async () => {
    const paso = getCrisis("paso-2019")!;
    const fixtures = new FixtureMcpClient();
    // Sin historia para XYZ ni para los proxies semilla de "accion" (GGAL, YPFD); BMA sí la tiene.
    const mcp: McpClient = {
      async callTool<T>(name: string, args: Record<string, unknown> = {}) {
        if (name === "get_price_history" && ["XYZ", "GGAL", "YPFD"].includes(String(args.symbol))) return { bars: [] } as T;
        return fixtures.callTool<T>(name, args);
      },
    };
    const fetchImpl = fakeFetch('{"symbols": ["BMA"], "reason": "comparable"}');
    const s = await computeShock(mcp, "XYZ", paso, "accion", undefined, { web: { apiKey: "test", fetchImpl } });
    expect(s).toMatchObject({ symbolUsed: "BMA", proxy: "XYZ", proxySource: "internet" });
    expect(s?.citations?.[0].url).toContain("byma");
  });
});
