import { describe, expect, it } from "vitest";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";
import { LiveMcpClient, McpClientError } from "../src/mcp/live-client.js";
import { McpLoginRequiredError } from "../src/mcp/oauth.js";
import { toBalance, type IolBalance } from "../src/routes/balance.js";

/** Shape of a real `get_balance` answer (values made up for the test). */
const slot = (t0: number) => ({ t0, t1: 0, t2: 0, t3: 0 });
const rawBalance = {
  arg_ars: { totals: slot(10_000_000), available: slot(2_982_848.8), committed: slot(7_017_151.2), available_for_withdrawal: 2_982_848.8 },
  arg_usd: { totals: slot(10_000), available: slot(5_061.18), committed: slot(4_938.82), available_for_withdrawal: 5_061.18 },
  eeuu_usd: { totals: slot(0), available: slot(0), committed: slot(0), available_for_withdrawal: 0 },
};

/** A fake SDK Client whose callTool runs the given steps in order. */
function fake(steps: Array<() => unknown>) {
  let calls = 0;
  let connects = 0;
  const client = {
    callTool: async () => steps[Math.min(calls++, steps.length - 1)](),
    close: async () => {},
  } as unknown as Client;
  const live = new LiveMcpClient(async () => {
    connects++;
    return client;
  });
  return { live, calls: () => calls, connects: () => connects };
}

const ok = (data: unknown) => () => ({ content: [{ type: "text", text: JSON.stringify(data) }] });
const netErr = () => () => {
  throw new TypeError("fetch failed");
};

describe("LiveMcpClient", () => {
  it("parses JSON text content", async () => {
    const { live } = fake([ok({ a: 1 })]);
    expect(await live.callTool("get_x")).toEqual({ a: 1 });
  });

  it("prefers structuredContent", async () => {
    const { live } = fake([() => ({ content: [], structuredContent: { result: [1] } })]);
    expect(await live.callTool("get_x")).toEqual({ result: [1] });
  });

  it("retries network errors twice and reconnects", async () => {
    const f = fake([netErr(), netErr(), ok({ ok: true })]);
    expect(await f.live.callTool("get_x")).toEqual({ ok: true });
    expect(f.calls()).toBe(3);
    expect(f.connects()).toBe(3);
  });

  it("gives up after 2 retries as a network error", async () => {
    const f = fake([netErr()]);
    await expect(f.live.callTool("get_x")).rejects.toMatchObject({ kind: "network" });
    expect(f.calls()).toBe(3);
  });

  it("never retries tools with side effects", async () => {
    const f = fake([netErr(), ok({})]);
    await expect(f.live.callTool("place_order", {})).rejects.toMatchObject({ kind: "network" });
    expect(f.calls()).toBe(1);
  });

  it("maps isError results to tool errors without retrying", async () => {
    const f = fake([() => ({ isError: true, content: [{ type: "text", text: "bad symbol" }] })]);
    const err = (await f.live.callTool("get_x").catch((e: unknown) => e)) as McpClientError;
    expect(err).toBeInstanceOf(McpClientError);
    expect(err.kind).toBe("tool");
    expect(f.calls()).toBe(1);
  });

  it("maps JSON-RPC errors to tool errors without retrying", async () => {
    const f = fake([() => { throw new McpError(ErrorCode.InvalidParams, "Unknown tool"); }]);
    await expect(f.live.callTool("get_x")).rejects.toMatchObject({ kind: "tool" });
    expect(f.calls()).toBe(1);
  });

  it("maps a missing login to an auth error", async () => {
    const live = new LiveMcpClient(async () => {
      throw new McpLoginRequiredError();
    });
    await expect(live.callTool("get_balance")).rejects.toMatchObject({ kind: "auth" });
  });
});

describe("toBalance", () => {
  it("takes T0 cash available in the Argentine account", () => {
    const raw: IolBalance = rawBalance;
    const b = toBalance(raw, new Date("2026-12-12T15:00:00Z"));
    expect(b).toEqual({
      ars: raw.arg_ars.available.t0,
      usd: raw.arg_usd.available.t0,
      asOf: "2026-12-12T15:00:00.000Z",
    });
  });
});
