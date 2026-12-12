import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { McpClient } from "../src/mcp/types.js";
import { fakeMcp } from "./helpers/fake-mcp.js";
import { STOP_LOSS_AND_TAKE_PROFIT, quote } from "./helpers/iol-samples.js";

const config = loadConfig({});
const QUOTES: Record<string, ReturnType<typeof quote>> = {
  GGAL: quote(4959.09),
  YPFD: quote(5832.45, { variation: -1.2 }),
  AL30: quote(85_013.55, { unitsPerLot: 100 }),
};
const sampleApp = createApp({
  config,
  mcp: fakeMcp({
    get_asset_quote: ({ symbol }) => {
      const q = QUOTES[String(symbol)];
      if (!q) throw new Error(`sin cotización para ${String(symbol)}`);
      return q;
    },
    get_stop_loss_and_take_profit: () => STOP_LOSS_AND_TAKE_PROFIT,
  }),
});

/** Cliente falso: responde con lo que diga `handler` y anota cada llamada. */
function fakeClient(handler: (tool: string, args: Record<string, unknown>) => unknown): McpClient & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async callTool<T>(tool: string, args: Record<string, unknown> = {}) {
      calls.push(tool);
      const out = handler(tool, args);
      if (out instanceof Error) throw out;
      return out as T;
    },
  };
}

describe("GET /quotes (Guardián, precios reales)", () => {
  it("devuelve el último precio por unidad de cada símbolo", async () => {
    const res = await sampleApp.request("/quotes?symbols=GGAL,ypfd");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.missing).toEqual([]);
    const ggal = body.quotes.find((q: { symbol: string }) => q.symbol === "GGAL");
    expect(ggal.price).toBeCloseTo(4959.09, 2);
    expect(typeof ggal.variationPct).toBe("number");
    expect(ggal.time).toMatch(/^2026-12-12T/);
    expect(body.quotes.find((q: { symbol: string }) => q.symbol === "YPFD")).toBeTruthy();
  });

  it("divide el precio del lote por las unidades por lote (bonos)", async () => {
    const res = await sampleApp.request("/quotes?symbols=AL30");
    const body = await res.json();
    // AL30 cotiza ~85.000 por lote de 100: por unidad, ~850.
    expect(body.quotes[0].price).toBeGreaterThan(500);
    expect(body.quotes[0].price).toBeLessThan(2000);
  });

  it("pide BCBA t1 y lista como faltantes los que IOL no cotiza", async () => {
    const mcp = fakeClient((_tool, args) =>
      args.symbol === "GGAL" ? { result: { trade: { lot_price: { value: 5100 }, variation: 2.1, timestamp: "t", units_per_lot: 1 } } } : new Error("no"),
    );
    const seen: Record<string, unknown>[] = [];
    const spy: McpClient = { callTool: (tool, args = {}) => (seen.push(args), mcp.callTool(tool, args)) };
    const app = createApp({ config, mcp: spy });
    const body = await (await app.request("/quotes?symbols=GGAL,NOEXISTE")).json();
    expect(body.quotes).toEqual([{ symbol: "GGAL", price: 5100, variationPct: 2.1, time: "t" }]);
    expect(body.missing).toEqual(["NOEXISTE"]);
    expect(seen[0]).toEqual({ symbol: "GGAL", market: "BCBA", term: "t1" });
  });

  it("502 si IOL no devuelve ninguna cotización; 400 sin símbolos", async () => {
    const app = createApp({ config, mcp: fakeClient(() => new Error("IOL caído")) });
    expect((await app.request("/quotes?symbols=GGAL")).status).toBe(502);
    expect((await app.request("/quotes")).status).toBe(400);
  });
});

describe("GET /modules/guards (SL/TP de la cuenta)", () => {
  it("lee los SL/TP y alarmas de IOL", async () => {
    const res = await sampleApp.request("/modules/guards");
    expect(res.status).toBe(200);
    const { guards } = await res.json();
    expect(guards.map((g: { symbol: string; type: string }) => [g.symbol, g.type])).toEqual([
      ["GGAL", "stop_loss"],
      ["YPFD", "take_profit"],
      ["PAMP", "alarm"],
    ]);
    expect(guards[0]).toMatchObject({ id: "91234", condition: "price", triggerPrice: 4460, quantity: 100, enabled: true });
    expect(guards[1]).toMatchObject({ condition: "percent", triggerPrice: 15, referencePrice: 5832.45 });
    expect(guards[2].enabled).toBe(false);
  });

  it("solo lee: llama únicamente a get_stop_loss_and_take_profit; acepta lista sin envoltorio", async () => {
    const mcp = fakeClient(() => [{ alert_id: 7, symbol: "BMA", type: "STOP_LOSS", trigger_price: "9000", quantity: 5 }]);
    const app = createApp({ config, mcp });
    const { guards } = await (await app.request("/modules/guards")).json();
    expect(guards).toEqual([
      { id: "7", symbol: "BMA", type: "stop_loss", condition: "price", triggerPrice: 9000, referencePrice: null, quantity: 5, enabled: true },
    ]);
    expect(mcp.calls).toEqual(["get_stop_loss_and_take_profit"]);
  });

  it("502 si IOL falla", async () => {
    const app = createApp({ config, mcp: fakeClient(() => new Error("caído")) });
    expect((await app.request("/modules/guards")).status).toBe(502);
  });
});
