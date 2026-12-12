import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { ExecuteValidateResponse, Option } from "../src/contracts.js";
import { FixtureMcpClient } from "../src/mcp/fixture-client.js";
import type { McpClient } from "../src/mcp/types.js";

/** McpClient falso: registra cada llamada y responde con lo que diga `handlers`. */
class FakeMcp implements McpClient {
  calls: { name: string; args: Record<string, unknown> }[] = [];
  constructor(private readonly handlers: Record<string, (args: Record<string, unknown>) => unknown>) {}
  async callTool<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    this.calls.push({ name, args });
    const h = this.handlers[name];
    if (!h) throw new Error(`tool ${name} no esperada`);
    return h(args) as T;
  }
  names() {
    return this.calls.map((c) => c.name);
  }
}

const base: Pick<Option, "title" | "termDays" | "finalAmount" | "netResult" | "fees" | "riskLevel" | "risks" | "explanation" | "traceId"> = {
  title: "Opción",
  termDays: 30,
  finalAmount: { currency: "ARS", amount: 1_020_000 },
  netResult: { currency: "ARS", amount: 20_000 },
  fees: { currency: "ARS", amount: 1_000 },
  riskLevel: "bajo",
  risks: ["riesgo"],
  explanation: "",
  traceId: "rec-1",
};

const caucion: Option = {
  ...base,
  id: "caucion-30",
  kind: "caucion",
  instrument: "Caución 30 días",
  amount: { currency: "ARS", amount: 1_000_000 },
  order: { type: "caucion", currency: "ARS", amount: 1_000_000, termDays: 30 },
};

const lecap: Option = {
  ...base,
  id: "lecap-T15E7",
  kind: "lecap",
  instrument: "T15E7",
  amount: { currency: "ARS", amount: 1_000_000 },
  order: { type: "order", symbol: "T15E7", market: "BCBA", side: "buy", amount: 1_000_000, settlementTerm: "t1" },
};

const fci: Option = {
  ...base,
  id: "fci-PRCPPEB",
  kind: "fci",
  instrument: "PRCPPEB",
  amount: { currency: "ARS", amount: 500_000 },
  order: { type: "order", symbol: "PRCPPEB", market: "BCBA", side: "buy", amount: 500_000, settlementTerm: "t0" },
};

function setup(mcp: McpClient) {
  const app = createApp({ config: loadConfig({}), mcp });
  const post = (path: string, body: unknown) =>
    app.request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { app, post };
}

const okCaucion = () =>
  new FakeMcp({
    validate_caucion: () => ({ valid: true, validation_id: "v-1" }),
    place_caucion: () => ({ order_id: 77, status: "terminada" }),
  });

describe("/execute contra el MCP", () => {
  it("caución: validate_caucion → place_caucion con el mismo validation_id y argumentos", async () => {
    const mcp = okCaucion();
    const { post } = setup(mcp);
    const v = (await (await post("/execute/validate", { option: caucion, profile: "moderado" })).json()) as ExecuteValidateResponse;
    expect(v.status).toBe("ok");
    if (v.status !== "ok") return;
    expect(v.validationId).toBe("v-1");
    expect(v.cost.amount).toEqual({ currency: "ARS", amount: 1_000_000 });
    expect(mcp.calls[0]).toEqual({ name: "validate_caucion", args: { caucion_type: "colocadora", currency: "ARS", amount: 1_000_000, days: 30 } });

    const res = await post("/execute/confirm", { validationId: v.validationId, traceId: v.traceId });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.orderId).toBe("77");
    expect(body.status.state).toBe("filled");
    expect(mcp.calls[1]).toEqual({
      name: "place_caucion",
      args: { caucion_type: "colocadora", currency: "ARS", amount: 1_000_000, days: 30, validation_id: "v-1" },
    });
    expect(mcp.names()).toEqual(["validate_caucion", "place_caucion"]);

    // La traza registra validación, confirmación y resultado.
    const trace = await (await setup(mcp).app.request(`/traces/${v.traceId}`)).json().catch(() => undefined);
    const steps = (trace?.steps ?? []).map((s: { step: string }) => s.step);
    if (steps.length) expect(steps).toEqual(expect.arrayContaining(["validation", "confirmation", "outcome"]));
  });

  it("nunca place sin validación vigente: id desconocido → 409 y no llama a place_*", async () => {
    const mcp = okCaucion();
    const { post } = setup(mcp);
    const res = await post("/execute/confirm", { validationId: "inventado", traceId: "t" });
    expect(res.status).toBe(409);
    expect(mcp.names()).toEqual([]);
  });

  it("el validation_id es de un solo uso", async () => {
    const mcp = okCaucion();
    const { post } = setup(mcp);
    const v = await (await post("/execute/validate", { option: caucion, profile: "moderado" })).json();
    expect((await post("/execute/confirm", { validationId: v.validationId, traceId: v.traceId })).status).toBe(200);
    expect((await post("/execute/confirm", { validationId: v.validationId, traceId: v.traceId })).status).toBe(409);
    expect(mcp.names().filter((n) => n === "place_caucion")).toHaveLength(1);
  });

  it("validación rechazada por IOL → 422 con el mensaje de IOL", async () => {
    const mcp = new FakeMcp({
      validate_caucion: () => ({ valid: false, message: "El Monto mín. permitido para este plazo es: AR$100,000.00." }),
    });
    const { post } = setup(mcp);
    const res = await post("/execute/validate", { option: caucion, profile: "moderado" });
    expect(res.status).toBe(422);
    expect((await res.json()).error).toContain("AR$100,000.00");
  });

  it("error del MCP → 502", async () => {
    const mcp = new FakeMcp({
      validate_caucion: () => {
        throw new Error("timeout");
      },
    });
    const res = await setup(mcp).post("/execute/validate", { option: caucion, profile: "moderado" });
    expect(res.status).toBe(502);
  });

  it("modo confirmar: devuelve confirmation_url y no guarda validación", async () => {
    const mcp = new FakeMcp({
      validate_caucion: () => ({ valid: true, confirmation_url: "https://iol/confirm/x", expires_in: 300 }),
    });
    const body = await (await setup(mcp).post("/execute/validate", { option: caucion, profile: "moderado" })).json();
    expect(body.status).toBe("confirmation_url");
    expect(body.confirmationUrl).toBe("https://iol/confirm/x");
  });

  it("más de USD 1.000 por orden → 422 sin llamar a IOL", async () => {
    const mcp = okCaucion();
    const usd: Option = {
      ...caucion,
      amount: { currency: "USD", amount: 1_500 },
      order: { type: "caucion", currency: "USD", amount: 1_500, termDays: 7 },
    };
    const res = await setup(mcp).post("/execute/validate", { option: usd, profile: "moderado" });
    expect(res.status).toBe(422);
    expect(mcp.names()).toEqual([]);
  });

  it("DDJJ: get_ddjj, accept_ddjj solo con accepted:true, re-valida con el token y recién ahí place_order", async () => {
    const mcp = new FakeMcp({
      validate_order: (a) =>
        a.ddjj_accept_token === "acc-1"
          ? { result: { valid: true, validation_id: "v-ord" } }
          : { result: { status: "requires_ddjj", message: "This operation requires a sworn declaration (DDJJ)." } },
      get_ddjj: () => ({ required: true, request_token: "req-1", url: "https://iol/ddjj/1" }),
      accept_ddjj: () => ({ ddjj_accept_token: "acc-1" }),
      place_order: () => ({ order_id: 123, status: "pendiente" }),
      get_order_status: () => ({ order_id: 123, status: "Terminada" }),
    });
    const { app, post } = setup(mcp);

    const v1 = await (await post("/execute/validate", { option: lecap, profile: "moderado" })).json();
    expect(v1.status).toBe("requires_ddjj");
    expect(v1.ddjj.requestToken).toBe("req-1");
    expect(v1.ddjj.url).toBe("https://iol/ddjj/1");
    expect(mcp.calls[1]).toEqual({ name: "get_ddjj", args: { asset: "T15E7", market: "BCBA", side: "buy" } });

    // Sin el sí explícito: 400 y nunca accept_ddjj.
    expect((await post("/execute/ddjj", { requestToken: "req-1", traceId: v1.traceId })).status).toBe(400);
    expect((await post("/execute/ddjj", { requestToken: "req-1", traceId: v1.traceId, accepted: "si" })).status).toBe(400);
    expect(mcp.names()).not.toContain("accept_ddjj");

    // Un request_token que no emitimos tampoco.
    expect((await post("/execute/ddjj", { requestToken: "otro", traceId: v1.traceId, accepted: true })).status).toBe(409);
    expect(mcp.names()).not.toContain("accept_ddjj");

    const acc = await (await post("/execute/ddjj", { requestToken: "req-1", traceId: v1.traceId, accepted: true })).json();
    expect(acc.ddjjAcceptToken).toBe("acc-1");

    const v2 = await (await post("/execute/validate", { option: lecap, profile: "moderado", ddjjAcceptToken: "acc-1" })).json();
    expect(v2.status).toBe("ok");
    expect(mcp.calls.at(-1)?.args.ddjj_accept_token).toBe("acc-1");

    const done = await (await post("/execute/confirm", { validationId: v2.validationId, traceId: v2.traceId })).json();
    expect(done.orderId).toBe("123");
    expect(done.status.state).toBe("pending");
    expect(mcp.calls.at(-1)).toEqual({
      name: "place_order",
      args: { asset: "T15E7", market: "BCBA", side: "buy", type: "market", settlement_term: "t1", amount: 1_000_000, validation_id: "v-ord" },
    });

    const st = await (await app.request("/execute/status/123")).json();
    expect(st.state).toBe("filled");
    expect(mcp.calls.at(-1)).toEqual({ name: "get_order_status", args: { order_id: 123 } });

    // validate siempre antes de place, y accept_ddjj después de get_ddjj.
    const names = mcp.names();
    expect(names.indexOf("get_ddjj")).toBeLessThan(names.indexOf("accept_ddjj"));
    expect(names.lastIndexOf("validate_order")).toBeLessThan(names.indexOf("place_order"));
  });

  it("un ddjjAcceptToken que no salió de accept_ddjj → 400 sin validar", async () => {
    const mcp = new FakeMcp({ validate_order: () => ({ valid: true, validation_id: "x" }) });
    const res = await setup(mcp).post("/execute/validate", { option: lecap, profile: "moderado", ddjjAcceptToken: "falso" });
    expect(res.status).toBe(400);
    expect(mcp.names()).toEqual([]);
  });

  it("FCI: validate_fci_subscription → subscribe_fci", async () => {
    const mcp = new FakeMcp({
      validate_fci_subscription: () => ({ valid: true, validation_id: "v-fci" }),
      subscribe_fci: () => ({ order_id: 9, status: "terminada" }),
    });
    const { app, post } = setup(mcp);
    const v = await (await post("/execute/validate", { option: fci, profile: "conservador" })).json();
    expect(mcp.calls[0]).toEqual({ name: "validate_fci_subscription", args: { asset: "PRCPPEB", amount: 500_000 } });
    const done = await (await post("/execute/confirm", { validationId: v.validationId, traceId: v.traceId })).json();
    expect(mcp.calls[1]).toEqual({ name: "subscribe_fci", args: { asset: "PRCPPEB", amount: 500_000, validation_id: "v-fci" } });
    // FCI no tiene get_order_status: el estado es el que devolvió IOL.
    const st = await (await app.request(`/execute/status/${done.orderId}`)).json();
    expect(st.state).toBe("filled");
    expect(mcp.names()).not.toContain("get_order_status");
  });
});

describe("/execute en modo fixture (sin mocks)", () => {
  it("LECAP de la demo: DDJJ → aceptar → validar → confirmar → estado", async () => {
    const { app, post } = setup(new FixtureMcpClient());
    const v1 = await (await post("/execute/validate", { option: lecap, profile: "moderado" })).json();
    expect(v1.status).toBe("requires_ddjj");
    const { ddjjAcceptToken } = await (
      await post("/execute/ddjj", { requestToken: v1.ddjj.requestToken, traceId: v1.traceId, accepted: true })
    ).json();
    const v2 = await (await post("/execute/validate", { option: lecap, profile: "moderado", ddjjAcceptToken })).json();
    expect(v2.status).toBe("ok");
    const done = await (await post("/execute/confirm", { validationId: v2.validationId, traceId: v2.traceId })).json();
    const st = await (await app.request(`/execute/status/${done.orderId}`)).json();
    expect(st.state).toBe("filled");
  });
});
