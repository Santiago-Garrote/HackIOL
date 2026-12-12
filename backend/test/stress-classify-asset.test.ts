import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FixtureMcpClient } from "../src/mcp/fixture-client.js";
import type { McpClient } from "../src/mcp/types.js";
import { applyShocks, portfolioTargets } from "../src/stress/apply.js";
import { classFromIolInfo, clearAssetClassCache, resolveAssetClass } from "../src/stress/classify-asset.js";
import { computeShock } from "../src/stress/shocks.js";
import { PASO_2019 as paso, withAssetInfo } from "./stress-fakes.js";

/** `fetch` falso de la Messages API: devuelve `text` con una cita, y cuenta las llamadas. */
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

beforeEach(() => {
  clearAssetClassCache();
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  vi.stubEnv("CLAUDE_CLI", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("resolveAssetClass: IOL → internet → sin datos", () => {
  it("usa tipo y sector de get_asset_info si IOL los trae", async () => {
    const mcp = withAssetInfo({ XBNK: { symbol: "XBNK", type: "ACCIONES", sector: "Bancos", currency: "peso_Argentino" } });
    const r = await resolveAssetClass(mcp, "XBNK", "ACCIONES", { apiKey: "" });
    expect(r).toMatchObject({ assetClass: "accion", source: "iol", sector: "Bancos" });
    expect(r!.detail).toContain("Bancos");
  });

  it("decide CEDEAR, letra, acción y bono en dólares solo con lo que dice IOL", () => {
    expect(classFromIolInfo("AAPL", { type: "CEDEARS" })?.assetClass).toBe("cedear");
    expect(classFromIolInfo("S29E7", { type: "Letras", currency: "peso_Argentino" })?.assetClass).toBe("pesos");
    expect(classFromIolInfo("FCI1", { type: "Fondo Común de Inversión" })?.assetClass).toBe("pesos");
    expect(
      classFromIolInfo("AL30", { type: "TitulosPublicos", currency: "peso_Argentino", related_symbols: ["AL30", "AL30D", "AL30C"] })?.assetClass,
    ).toBe("bono_usd");
    // El `type` del portfolio también es de IOL: una acción es una acción aunque no sepamos el sector.
    expect(classFromIolInfo("GGAL", null, "ACCIONES")).toMatchObject({ assetClass: "accion" });
    // Bono en pesos sin especie D: no alcanza para saber cómo se mueve.
    expect(classFromIolInfo("AL30", null, "TIT. PUBLICOS")).toBeNull();
  });

  it("si IOL no alcanza, pregunta a internet y guarda las URLs", async () => {
    const mcp = withAssetInfo({});
    const fetchImpl = fakeFetch('```json\n{"assetClass": "bono_usd", "sector": null, "reason": "Bono soberano en dólares"}\n```');
    const r = await resolveAssetClass(mcp, "NUEVO", "TIT. PUBLICOS", { apiKey: "test", fetchImpl });
    expect(r).toMatchObject({ assetClass: "bono_usd", source: "internet", detail: "Bono soberano en dólares" });
    expect(r!.citations?.[0].url).toBe("https://www.byma.com.ar/emisor");
    // Cacheado por símbolo: la segunda vez no vuelve a la API.
    await resolveAssetClass(mcp, "NUEVO", "TIT. PUBLICOS", { apiKey: "test", fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("clase inválida de internet → null (sin datos), sin caer a una lista fija", async () => {
    const fetchImpl = fakeFetch('{"assetClass": "cripto", "reason": "?"}');
    expect(await resolveAssetClass(withAssetInfo({}), "RARO", "", { apiKey: "test", fetchImpl })).toBeNull();
  });

  it("sin get_asset_info y sin IA: solo lo que dice el type del portfolio", async () => {
    const mcp = new FixtureMcpClient();
    expect(await resolveAssetClass(mcp, "GGAL", "ACCIONES", { apiKey: "" })).toMatchObject({ assetClass: "accion", source: "iol" });
    expect(await resolveAssetClass(mcp, "S29E7", "Letras", { apiKey: "" })).toMatchObject({ assetClass: "pesos", source: "iol" });
    expect(await resolveAssetClass(mcp, "AL30", "TIT. PUBLICOS", { apiKey: "" })).toBeNull();
  });
});

describe("applyShocks deja en el resultado de dónde salió cada clase", () => {
  it("cartera de fixtures con get_asset_info: todas las clases salen de IOL", async () => {
    const mcp = withAssetInfo();
    const targets = await portfolioTargets(mcp);
    const res = await applyShocks(mcp, paso, targets, [], { web: { apiKey: "" } });
    expect(res.classes.length).toBe(targets.length);
    expect(res.classes.every((c) => c.source === "iol")).toBe(true);
  });
});

describe("proxy buscado en internet", () => {
  it("si ningún activo de la cartera sirve, prueba los tickers sugeridos con get_price_history", async () => {
    const fixtures = new FixtureMcpClient();
    // Sin historia para XYZ ni para su par de la cartera (GGAL); BMA sí la tiene.
    const mcp: McpClient = {
      async callTool<T>(name: string, args: Record<string, unknown> = {}) {
        if (name === "get_price_history" && ["XYZ", "GGAL"].includes(String(args.symbol))) return { bars: [] } as T;
        return fixtures.callTool<T>(name, args);
      },
    };
    const fetchImpl = fakeFetch('{"symbols": ["BMA"], "reason": "comparable"}');
    const s = await computeShock(mcp, "XYZ", paso, "accion", undefined, { web: { apiKey: "test", fetchImpl }, peers: ["GGAL"] });
    expect(s).toMatchObject({ symbolUsed: "BMA", proxy: "XYZ", proxySource: "internet" });
    expect(s?.citations?.[0].url).toContain("byma");
  });
});
