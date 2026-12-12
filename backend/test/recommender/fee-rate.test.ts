import { beforeEach, describe, expect, it } from "vitest";
import type { McpClient } from "../../src/mcp/types.js";
import { recommend } from "../../src/recommender/index.js";
import { resetDiscoveryCache } from "../../src/recommender/market-discovery.js";
import { UNKNOWN_FEE_RATE, loadFeeRate, orderFeeRate, resetFeeRateCache } from "../../src/recommender/options/fee-rate.js";
import { getTrace } from "../../src/traces/store.js";
import { iolMcp } from "./iol.js";

interface FakeOrder {
  status?: string;
  operation_amount?: number;
  fees_ars?: number;
  fees_usd?: number;
}

/** McpClient falso: solo responde `get_activities` y `get_order_status`, y anota las llamadas. */
function fakeMcp(activities: unknown, orders: Record<number, FakeOrder | Error>) {
  const calls: string[] = [];
  const mcp: McpClient = {
    async callTool<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
      calls.push(name);
      if (name === "get_activities") {
        if (activities instanceof Error) throw activities;
        return activities as T;
      }
      if (name === "get_order_status") {
        const o = orders[Number(args.order_id)];
        if (!o || o instanceof Error) throw o ?? new Error("no es una orden");
        return { result: o } as T;
      }
      throw new Error(`tool inesperada ${name}`);
    },
  };
  return { mcp, calls };
}

const trade = (id: number, type = "Compra") => ({ transaction_id: id, type, status: "Terminada" });

beforeEach(() => {
  resetFeeRateCache();
  resetDiscoveryCache();
});

describe("loadFeeRate", () => {
  it("calcula la comisión efectiva con las órdenes ejecutadas de la cuenta", async () => {
    const { mcp } = fakeMcp(
      [trade(1), trade(2, "Venta"), { transaction_id: 3, type: "Depósito" }, trade(4)],
      {
        1: { status: "Terminada", operation_amount: 100_000, fees_ars: 600 },
        2: { status: "terminada", operation_amount: 1000, fees_usd: 6 },
        4: { status: "Terminada", operation_amount: 200_000, fees_ars: 1200 },
      },
    );
    await expect(loadFeeRate(mcp)).resolves.toEqual({ rate: 0.006, source: "iol", sample: 3 });
  });

  it("acepta la lista envuelta en un objeto", async () => {
    const { mcp } = fakeMcp({ result: { activities: [trade(7)] } }, { 7: { operation_amount: 50_000, fees_ars: 200 } });
    await expect(loadFeeRate(mcp)).resolves.toEqual({ rate: 0.004, source: "iol", sample: 1 });
  });

  it("sin órdenes en la cuenta la comisión queda sin informar (no hay tasa fija)", async () => {
    const { mcp } = fakeMcp([{ transaction_id: 3, type: "Depósito" }], {});
    await expect(loadFeeRate(mcp)).resolves.toEqual(UNKNOWN_FEE_RATE);
    expect(UNKNOWN_FEE_RATE).toEqual({ rate: null, source: "desconocida", sample: 0 });
  });

  it("si IOL falla la comisión queda sin informar", async () => {
    const { mcp } = fakeMcp(new Error("sin red"), {});
    await expect(loadFeeRate(mcp)).resolves.toEqual(UNKNOWN_FEE_RATE);
  });

  it("descarta comisiones absurdas, órdenes sin ejecutar y get_order_status que fallan", async () => {
    const { mcp } = fakeMcp([trade(1), trade(2), trade(3), trade(4), trade(5)], {
      1: { status: "Terminada", operation_amount: 1000, fees_ars: 500 }, // 50%
      2: { status: "Terminada", operation_amount: 1000, fees_ars: 0 },
      3: { status: "Pendiente", operation_amount: 1000, fees_ars: 5 },
      4: new Error("boom"),
      5: { status: "Terminada", operation_amount: 0, fees_ars: 5 },
    });
    await expect(loadFeeRate(mcp)).resolves.toEqual(UNKNOWN_FEE_RATE);
    expect(orderFeeRate({ status: "Terminada", operation_amount: 1000, fees_ars: 40 })).toBeNull();
    expect(orderFeeRate({ status: "Terminada", operation_amount: 1000, fees_ars: 5 })).toBe(0.005);
  });

  it("mira como máximo 10 órdenes, guarda la tasa en cache y comparte la consulta en vuelo", async () => {
    const ids = Array.from({ length: 15 }, (_, i) => i + 1);
    const orders = Object.fromEntries(ids.map((id) => [id, { status: "Terminada", operation_amount: 1000, fees_ars: 7 }]));
    const { mcp, calls } = fakeMcp(ids.map((id) => trade(id)), orders);
    const [a, b] = await Promise.all([loadFeeRate(mcp), loadFeeRate(mcp)]);
    expect(a).toEqual({ rate: 0.007, source: "iol", sample: 10 });
    expect(b).toBe(a);
    await loadFeeRate(mcp);
    expect(calls.filter((c) => c === "get_activities")).toHaveLength(1);
    expect(calls.filter((c) => c === "get_order_status")).toHaveLength(10);
  });
});

describe("recommend con la comisión de la cuenta", () => {
  const request = { text: "Tengo 1 millón por 30 días", profile: "moderado" } as const;

  it("usa la tasa real y lo dice en las opciones y en la traza", async () => {
    const fixtures = iolMcp();
    const { mcp: orders } = fakeMcp([trade(1), trade(2)], {
      1: { status: "Terminada", operation_amount: 100_000, fees_ars: 600 },
      2: { status: "Terminada", operation_amount: 100_000, fees_ars: 600 },
    });
    const mcp: McpClient = {
      callTool: (name, args) => (name === "get_activities" || name === "get_order_status" ? orders : fixtures).callTool(name, args),
    };
    const res = await recommend(request, mcp);
    const lecap = res.options.find((o) => o.kind === "lecap")!;
    expect(lecap.fees.amount).toBeCloseTo(1_000_000 - 1_000_000 / 1.006, 1);
    expect(lecap.risks.join(" ")).toContain("la tasa que IOL te cobró en tus últimas 2 órdenes ejecutadas");
    const steps = getTrace(res.traceId)!.steps;
    expect(steps.some((s) => s.summary.includes("calculada con 2 órdenes reales de la cuenta"))).toBe(true);
  });

  it("sin muestra no inventa una tasa: la comisión queda \"IOL la informa al validar\" y la traza lo dice", async () => {
    const res = await recommend(request, iolMcp());
    const lecap = res.options.find((o) => o.kind === "lecap")!;
    expect(lecap.fees.amount).toBe(0);
    expect(lecap.risks.some((r) => r.startsWith("Comisión sin informar") && r.includes("IOL la informa al validar"))).toBe(true);
    const steps = getTrace(res.traceId)!.steps;
    expect(steps.some((s) => s.summary.startsWith("Comisión por punta sin medir"))).toBe(true);
    const decision = steps.find((s) => s.step === "decision")!;
    expect(JSON.stringify(decision.detail)).toContain("comisión sin informar");
    expect(JSON.stringify(steps)).not.toMatch(/0[.,]5 ?%/);
  });
});
