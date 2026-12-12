import { beforeEach, describe, expect, it } from "vitest";
import { resetDiscoveryCache } from "../../src/recommender/market-discovery.js";
import type { FeeRate } from "../../src/recommender/options/fee-rate.js";
import { buildMepOption, getMepRate } from "../../src/recommender/options/mep.js";
import { getTrace, startTrace } from "../../src/traces/store.js";
import { bondQuote, iolMcp, QUOTES } from "./iol.js";

const intent = { amount: { currency: "ARS" as const, amount: 1_000_000 }, termDays: 30 };
/** 0,5% por punta, medido en 3 órdenes de la cuenta. */
const MEASURED: FeeRate = { rate: 0.005, source: "iol", sample: 3 };

beforeEach(() => resetDiscoveryCache());

const forbidden = (mcp: ReturnType<typeof iolMcp>) => mcp.calls.filter((c) => c.name === "accept_ddjj" || c.name.startsWith("place_"));

describe("getMepRate", () => {
  it("divide el bono en pesos por su especie D, del par más operado hoy", async () => {
    // 84.953,43 / 51,33 (AL30 gana a GD30 por volumen en la pata en dólares).
    expect(await getMepRate(iolMcp())).toBeCloseTo(1655.04, 2);
  });

  it("elige el par por volumen, no por nombre", async () => {
    const mcp = iolMcp({
      get_asset_quote: (a) => (a.symbol === "GD30D" ? bondQuote(51.4, { volume: 5_000_000 }) : QUOTES[String(a.symbol)]),
    });
    // GD30/GD30D: min(1.131.666, 5.000.000) > min(869.132, 771.248)
    expect(await getMepRate(mcp)).toBeCloseTo(85_995.85 / 51.4, 2);
  });

  it("falla si ningún par tiene volumen (no hay MEP de respaldo)", async () => {
    const mcp = iolMcp({ get_asset_quote: (a) => ({ ...QUOTES[String(a.symbol)], trade: { ...QUOTES[String(a.symbol)]!.trade, total_nominal_volume: 0 } }) });
    await expect(getMepRate(mcp)).rejects.toThrow(/volumen/);
  });

  it("sin curva en dólares en IOL usa la lista de soberanos, validada en vivo", async () => {
    const mcp = iolMcp({ get_yield_curves: () => ({ result: [] }) });
    expect(await getMepRate(mcp)).toBeCloseTo(1655.04, 2);
    const quoted = new Set(mcp.calls.filter((c) => c.name === "get_asset_quote").map((c) => c.args.symbol));
    expect(quoted.has("AL35")).toBe(true);
  });
});

describe("buildMepOption", () => {
  it("arma una Option de tipo mep en dólares, neta de la comisión medida en la cuenta", async () => {
    const mcp = iolMcp();
    const trace = startTrace("recommend");
    const o = (await buildMepOption(intent, mcp, trace.id, MEASURED))!;
    expect(o).not.toBeNull();

    expect(o.kind).toBe("mep");
    expect(o.instrument).toBe("AL30 → AL30D");
    expect(o.traceId).toBe(trace.id);
    expect(o.amount).toEqual({ currency: "ARS", amount: 1_000_000 });
    // 1170 nominales a 850,4387 (punta vendedora) + 0,5%; venta a 0,5133 (punta compradora) - 0,5%.
    expect(o.finalAmount.currency).toBe("USD");
    expect(o.finalAmount.amount).toBeCloseTo(597.56, 2);
    expect(o.netResult).toEqual(o.finalAmount);
    expect(o.fees.amount).toBeCloseTo(4975.07 + 3.0028 * 1655.04, 0);
    expect(o.breakevenMep).toBeCloseTo(1673.45, 1);
    expect(o.order).toEqual({ type: "order", symbol: "AL30", market: "BCBA", side: "buy", amount: 1_000_000, settlementTerm: "t1" });
    expect(o.risks.some((r) => r.includes("Parking de 1 día"))).toBe(true);
    expect(o.risks.some((r) => r.startsWith("Comisiones:") && r.includes("3 órdenes"))).toBe(true);

    expect(mcp.calls.some((c) => c.name === "validate_order")).toBe(true);
    const steps = getTrace(trace.id)!.steps;
    expect(steps.some((s) => s.summary.startsWith("Par MEP: AL30/AL30D"))).toBe(true);
  });

  it("sin comisión medida ni informada no inventa una tasa: la deja sin informar", async () => {
    const o = (await buildMepOption(intent, iolMcp(), "t"))!;
    // 1175 nominales a 850,4387 sin comisión; venta a 0,5133.
    expect(o.fees.amount).toBe(0);
    expect(o.finalAmount.amount).toBeCloseTo(603.13, 2);
    expect(o.risks.some((r) => r.startsWith("Comisión sin informar") && r.includes("IOL la informa al validar"))).toBe(true);
    expect(o.explanation).toContain("antes de la comisión");
  });

  it("usa la comisión que informa validate_order para la compra", async () => {
    const mcp = iolMcp({ validate_order: () => ({ status: "validated", validation_id: "x", fees: 3000 }) });
    const o = (await buildMepOption(intent, mcp, "t", MEASURED))!;
    expect(o.risks.some((r) => r.includes("informada por IOL al validar"))).toBe(true);
    expect(o.risks.some((r) => r.includes("declaración jurada"))).toBe(false);
  });

  it("con requires_ddjj no acepta la DDJJ y lo avisa", async () => {
    const mcp = iolMcp();
    const o = (await buildMepOption(intent, mcp, "t"))!;
    expect(forbidden(mcp)).toEqual([]);
    expect(mcp.calls.some((c) => c.name === "get_ddjj")).toBe(false);
    expect(o.risks.some((r) => r.includes("declaración jurada"))).toBe(true);
  });

  it("devuelve null si el monto no está en pesos o no alcanza para un nominal", async () => {
    const mcp = iolMcp();
    expect(await buildMepOption({ amount: { currency: "USD", amount: 1000 }, termDays: 30 }, mcp, "t")).toBeNull();
    expect(await buildMepOption({ amount: { currency: "ARS", amount: 100 }, termDays: 30 }, mcp, "t")).toBeNull();
  });

  it("devuelve null si IOL no informa el lote del bono", async () => {
    const noLot = (q: ReturnType<typeof bondQuote>) => ({ ...q, trade: { ...q.trade, units_per_lot: undefined } });
    const mcp = iolMcp({
      get_asset_quote: (a) => noLot(QUOTES[String(a.symbol)]!),
      get_asset_info: (a) => ({ symbol: a.symbol }),
    });
    expect(await buildMepOption(intent, mcp, "t")).toBeNull();
  });
});
