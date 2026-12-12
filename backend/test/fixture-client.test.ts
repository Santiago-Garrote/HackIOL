import { describe, expect, it } from "vitest";
import { FixtureMcpClient, argsKey } from "../src/mcp/fixture-client.js";

describe("FixtureMcpClient", () => {
  it("lee fixtures/mcp/<tool>.json", async () => {
    const res = await new FixtureMcpClient().callTool<{ result: unknown[] }>("get_caucion_rates", { currency: "ARS" });
    expect(res.result.length).toBeGreaterThan(0);
  });

  it("falla con un mensaje claro si el fixture no está", async () => {
    await expect(new FixtureMcpClient().callTool("no_existe")).rejects.toThrow(/No hay fixture para la tool "no_existe"/);
  });

  it("argsKey ordena las claves", () => {
    expect(argsKey({ symbol: "AL30", market: "BCBA" })).toBe("market=BCBA__symbol=AL30");
  });
});
