import { describe, expect, it } from "vitest";
import { FixtureMcpClient } from "../src/mcp/fixture-client.js";
import type { McpClient } from "../src/mcp/types.js";
import { applyShocks, portfolioTargets } from "../src/stress/apply.js";
import { getCrisis } from "../src/stress/crises.js";
import { assetClassOf } from "../src/stress/proxies.js";
import { computeDollarShock, computeShock } from "../src/stress/shocks.js";

const mcp = new FixtureMcpClient();
const paso = getCrisis("paso-2019")!;

describe("shocks (#52)", () => {
  it("GGAL en PASO 2019: negativo y igual al fixture (174.55 → 69.15)", async () => {
    const s = await computeShock(mcp, "GGAL", paso, "banco");
    expect(s).not.toBeNull();
    expect(s!.symbolUsed).toBe("GGAL");
    expect(s!.proxy).toBeUndefined();
    expect(s!.first).toEqual({ date: "2019-08-09", close: 174.55 });
    expect(s!.last).toEqual({ date: "2019-08-30", close: 69.15 });
    expect(s!.pct).toBeCloseTo(69.15 / 174.55 - 1, 10);
    expect(s!.pct).toBeLessThan(0);
  });

  it("dólar implícito AY24/AY24D sube en PASO 2019 (AL30 no existía)", async () => {
    const d = await computeDollarShock(mcp, paso);
    expect(d!.pair).toEqual(["AY24", "AY24D"]);
    expect(d!.pct).toBeCloseTo(1875 / 29.99 / (3370 / 73.6) - 1, 10);
    expect(d!.pct).toBeGreaterThan(0);
  });
});

describe("proxies (#75)", () => {
  it("AL30 no tiene historia en 2019: usa AY24 como proxy", async () => {
    const s = await computeShock(mcp, "AL30", paso, assetClassOf("AL30", "TIT. PUBLICOS"));
    expect(s!.symbolUsed).toBe("AY24");
    expect(s!.proxy).toBe("AL30");
    expect(s!.pct).toBeCloseTo(1875 / 3370 - 1, 10);
  });

  it("sin historia y sin proxy con datos → null", async () => {
    const empty: McpClient = { callTool: async <T>() => ({ bars: [] }) as T };
    expect(await computeShock(empty, "XYZ", paso, "banco")).toBeNull();
  });

  it("clasifica por tipo de IOL", () => {
    expect(assetClassOf("GGAL", "ACCIONES")).toBe("banco");
    expect(assetClassOf("YPFD", "ACCIONES")).toBe("energia");
    expect(assetClassOf("S29E7", "Letras")).toBe("pesos");
    expect(assetClassOf("AL30", "TIT. PUBLICOS")).toBe("bono_usd");
  });
});

describe("apply a la cartera real (#74)", () => {
  it("impactos por posición, total y valor de la cartera", async () => {
    const targets = await portfolioTargets(mcp);
    const r = await applyShocks(mcp, paso, targets);
    const bySymbol = Object.fromEntries(r.impacts.map((i) => [i.symbol, i]));
    expect(Object.keys(bySymbol).sort()).toEqual(["AL30", "BMA", "GGAL", "PAMP", "S29E7", "YPFD"]);
    expect(bySymbol.GGAL.shockPct).toBeCloseTo(69.15 / 174.55 - 1, 4);
    expect(bySymbol.GGAL.impact.amount).toBeCloseTo(100 * 4959.09 * (69.15 / 174.55 - 1), 0);
    expect(bySymbol.AL30.proxy).toBe(true);
    expect(bySymbol.AL30.label).toBe("AL30 (proxy: AY24)");
    expect(bySymbol.S29E7.shockPct).toBe(0);
    const sum = r.impacts.reduce((a, i) => a + i.impact.amount, 0);
    expect(r.total.amount.amount).toBeCloseTo(sum, 1);
    expect(r.total.pct).toBeCloseTo(sum / r.portfolioValue.amount, 3);
    expect(r.total.pct).toBeLessThan(0);
    expect(r.proxies).toContainEqual({ symbol: "AL30", proxy: "AY24" });
  });
});
