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

  it("get_price_history con otra ventana: recorta lo grabado del mismo activo a las fechas pedidas", async () => {
    type Bars = { bars: { date: string; close: number }[] };
    const mcp = new FixtureMcpClient();
    // Grabado: GGAL del 2019-08-09 al 2019-08-30. Pedido: una ventana más ancha.
    const res = await mcp.callTool<Bars>("get_price_history", { symbol: "GGAL", market: "BCBA", from_date: "2019-08-01", to_date: "2019-09-13" });
    expect(res.bars.length).toBeGreaterThan(1);
    expect(res.bars.every((b) => b.date >= "2019-08-01" && b.date <= "2019-09-13")).toBe(true);
    const exact = await mcp.callTool<Bars>("get_price_history", { symbol: "GGAL", market: "BCBA", from_date: "2019-08-09", to_date: "2019-08-30" });
    expect(res.bars.map((b) => b.close)).toEqual(exact.bars.map((b) => b.close));
    // Cada activo recibe su propia serie, nunca la genérica de otro activo.
    const bma = await mcp.callTool<Bars>("get_price_history", { symbol: "BMA", market: "BCBA", from_date: "2019-08-01", to_date: "2019-09-13" });
    expect(bma.bars.map((b) => b.close)).not.toEqual(res.bars.map((b) => b.close));
  });

  it("get_price_history sin grabaciones en la ventana: falla en vez de devolver la serie genérica", async () => {
    await expect(
      new FixtureMcpClient().callTool("get_price_history", { symbol: "GGAL", market: "BCBA", from_date: "2001-12-01", to_date: "2001-12-31" }),
    ).rejects.toThrow(/No hay fixture/);
  });

  it("argsKey ordena las claves", () => {
    expect(argsKey({ symbol: "AL30", market: "BCBA" })).toBe("market=BCBA__symbol=AL30");
  });
});
