import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { McpClient } from "../src/mcp/types.js";
import { applyShocks, portfolioTargets } from "../src/stress/apply.js";
import { clearAssetClassCache } from "../src/stress/classify-asset.js";
import { computeDollarShock, computeShock } from "../src/stress/shocks.js";
import { ASSET_INFO, PASO_2019 as paso, fakeAnthropic, withAssetInfo, fakeIolMcp } from "./stress-fakes.js";

const mcp = fakeIolMcp();

beforeEach(() => {
  clearAssetClassCache();
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  vi.stubEnv("CLAUDE_CLI", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("shocks (#52)", () => {
  it("GGAL en PASO 2019: negativo y igual al fixture (174.55 → 69.15)", async () => {
    const s = await computeShock(mcp, "GGAL", paso, "accion");
    expect(s).not.toBeNull();
    expect(s!.symbolUsed).toBe("GGAL");
    expect(s!.proxy).toBeUndefined();
    expect(s!.first).toEqual({ date: "2019-08-09", close: 174.55 });
    expect(s!.last).toEqual({ date: "2019-08-30", close: 69.15 });
    expect(s!.pct).toBeCloseTo(69.15 / 174.55 - 1, 10);
  });

  it("dólar implícito AY24/AY24D sube en PASO 2019 (AL30 no existía)", async () => {
    const d = await computeDollarShock(mcp, paso);
    expect(d!.pair).toEqual(["AY24", "AY24D"]);
    expect(d!.pct).toBeCloseTo(1875 / 29.99 / (3370 / 73.6) - 1, 10);
  });
});

describe("proxies (#75) sin tabla fija", () => {
  it("AL30 no tiene historia en 2019: usa como proxy otro bono de la misma clase en la cartera", async () => {
    const s = await computeShock(mcp, "AL30", paso, "bono_usd", undefined, { peers: ["AY24"] });
    expect(s).toMatchObject({ symbolUsed: "AY24", proxy: "AL30", proxySource: "cartera" });
    expect(s!.pct).toBeCloseTo(1875 / 3370 - 1, 10);
  });

  it("sin historia, sin pares y sin internet → null", async () => {
    const empty: McpClient = { callTool: async <T>() => ({ bars: [] }) as T };
    expect(await computeShock(empty, "XYZ", paso, "accion", undefined, { web: { noWeb: true } })).toBeNull();
  });
});

describe("apply a la cartera real (#74)", () => {
  it("clases de IOL, proxy de internet validado con get_price_history, total y valor", async () => {
    const m = withAssetInfo();
    const targets = await portfolioTargets(m);
    const r = await applyShocks(m, paso, targets, [], {
      web: { apiKey: "test", fetchImpl: fakeAnthropic('{"symbols": ["AY24"], "reason": "bono soberano en dólares de esa época"}') },
    });
    const bySymbol = Object.fromEntries(r.impacts.map((i) => [i.symbol, i]));
    expect(Object.keys(bySymbol).sort()).toEqual(["AL30", "BMA", "GGAL", "PAMP", "S29E7", "YPFD"]);
    expect(r.classes.every((c) => c.source === "iol")).toBe(true);
    expect(bySymbol.GGAL.assetClass).toBe("Acciones (Bancos)");
    expect(bySymbol.GGAL.shockPct).toBeCloseTo(69.15 / 174.55 - 1, 4);
    expect(bySymbol.GGAL.impact.amount).toBeCloseTo(100 * 4959.09 * (69.15 / 174.55 - 1), 0);
    expect(bySymbol.AL30.proxy).toBe(true);
    expect(bySymbol.AL30.label).toBe("AL30 (proxy: AY24)");
    // LECAP sin historia en 2019: el peso medido con el dólar implícito AY24/AY24D de IOL.
    const dollarUp = 1875 / 29.99 / (3370 / 73.6) - 1;
    expect(bySymbol.S29E7.shockPct).toBeCloseTo(1 / (1 + dollarUp) - 1, 4);
    expect(bySymbol.S29E7.proxy).toBe(true);
    expect(r.proxies).toContainEqual(expect.objectContaining({ symbol: "S29E7", proxy: "dólar implícito AY24/AY24D" }));
    const sum = r.impacts.reduce((a, i) => a + i.impact.amount, 0);
    expect(r.total.amount.amount).toBeCloseTo(sum, 1);
    expect(r.total.pct).toBeCloseTo(sum / r.portfolioValue.amount, 3);
    expect(r.total.pct).toBeLessThan(0);
    expect(r.proxies).toContainEqual(expect.objectContaining({ symbol: "AL30", proxy: "AY24", source: "internet" }));
  });

  it("activo que ni IOL ni internet clasifican → impacto \"sin datos\", sin lista fija", async () => {
    // Sin get_asset_info para AL30: el `type` del portfolio ("TIT. PUBLICOS", en pesos) no dice si es en dólares.
    const { AL30: _omit, ...rest } = ASSET_INFO;
    const m = withAssetInfo(rest);
    const targets = await portfolioTargets(m);
    const r = await applyShocks(m, paso, targets, [], { web: { noWeb: true } });
    const al30 = r.impacts.find((i) => i.symbol === "AL30")!;
    expect(al30).toMatchObject({ noData: true, shockPct: 0, impact: { amount: 0 }, assetClass: "Sin datos" });
    expect(al30.label).toBe("AL30 (sin datos)");
    expect(r.unclassified).toEqual(["AL30"]);
    expect(r.notes.some((n) => n.startsWith("AL30:") && n.includes("sin datos"))).toBe(true);
    // El resto se mide igual.
    expect(r.impacts.find((i) => i.symbol === "GGAL")!.noData).toBeUndefined();
  });
});

