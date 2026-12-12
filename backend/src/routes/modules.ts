import { Hono } from "hono";
import type { Option, Profile } from "../contracts.js";
import { HttpError } from "../http-error.js";
import { McpClientError } from "../mcp/live-client.js";
import { addStep, startTrace } from "../traces/store.js";
import { readJson, requireProfile, type RouteDeps } from "./deps.js";

/**
 * Rutas de Reglas (#93) y de los módulos opcionales del Auto inversor (#94):
 * cartera, próximos cobros, puts para el seguro, y las trazas que registran cada decisión.
 * Las formas de respuesta son las de `frontend/src/lib/modules/types.ts`.
 */

interface IolPosition {
  quantity: number;
  unit_price: number;
  average_entry_lot_price: number;
  asset: { symbol: string; description: string; type: string; units_per_lot: number };
}

type AssetType = "accion" | "bono" | "letra";

function assetType(iolType: string): AssetType {
  const t = iolType.toUpperCase();
  if (t.includes("ACCION") || t.includes("CEDEAR")) return "accion";
  if (t.includes("LETRA")) return "letra";
  return "bono";
}

const ars = (n: number) => `AR$ ${Math.round(n).toLocaleString("es-AR")}`;
const usd = (n: number) => `US$ ${n.toLocaleString("es-AR", { maximumFractionDigits: 2 })}`;

async function mcp<T>(deps: RouteDeps, tool: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await deps.mcp.callTool<T>(tool, args);
  } catch (err) {
    if (err instanceof McpClientError) throw new HttpError(502, err.message);
    throw new HttpError(502, err instanceof Error ? err.message : String(err));
  }
}

function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.map(String) : [];
}

export function modulesRoutes(deps: RouteDeps) {
  return new Hono()
    .get("/portfolio", async (c) => {
      const raw = await mcp<{ positions: IolPosition[] }>(deps, "get_portfolio");
      const positions = (raw.positions ?? []).map((p) => ({
        symbol: p.asset.symbol,
        description: p.asset.description,
        assetType: assetType(p.asset.type),
        quantity: p.quantity,
        price: p.unit_price,
        averageEntryPrice: p.average_entry_lot_price / (p.asset.units_per_lot || 1),
      }));
      return c.json({ positions, asOf: new Date().toISOString() });
    })

    .get("/modules/collections", async (c) => {
      const symbols = (c.req.query("symbols") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      const events = [];
      for (const symbol of symbols) {
        const ev = await deps.mcp
          .callTool<{ next_payment_date: string | null }>("get_next_corporate_events", { ticker: symbol })
          .catch(() => undefined);
        if (!ev?.next_payment_date) continue;
        events.push({
          symbol,
          type: /\d/.test(symbol) ? "cupon" : "dividendo",
          paymentDate: ev.next_payment_date.slice(0, 10),
          source: "IOL",
        });
      }
      return c.json(events);
    })

    .get("/options/:underlying/puts", async (c) => {
      const underlying = c.req.param("underlying");
      const chain = await mcp<{
        options: { symbol: string; option_type: string; strike_price: number; expiration: string; ask_price: number | null; delta: number | null }[];
      }>(deps, "get_options_chain", { symbol: underlying });
      const puts = (chain.options ?? [])
        .filter((o) => o.option_type === "V")
        .map((o) => ({
          symbol: o.symbol,
          underlying,
          strike: o.strike_price,
          expiration: o.expiration.slice(0, 10),
          ask: o.ask_price,
          delta: o.delta,
        }));
      return c.json(puts);
    })

    .post("/modules/decision", async (c) => {
      const body = await readJson(c);
      const profile = requireProfile(body);
      const data = (body.data ?? {}) as { summary?: string; tools?: unknown };
      const decision = (body.decision ?? {}) as { summary?: string; why?: string };
      const reasoning = strings(body.reasoning);
      const alternatives = Array.isArray(body.alternatives) ? body.alternatives : [];
      const trace = startTrace("module");
      addStep(trace.id, "trigger", String(body.trigger ?? "Módulo del Auto inversor"), { module: body.module, profile });
      addStep(trace.id, "data", String(data.summary ?? ""), { tools: strings(data.tools) });
      addStep(trace.id, "reasoning", reasoning[0] ?? "", { steps: reasoning });
      if (alternatives.length) addStep(trace.id, "alternatives", `${alternatives.length} opciones miradas`, { options: alternatives });
      addStep(trace.id, "decision", String(decision.summary ?? ""), { why: decision.why ?? "" });
      return c.json({ traceId: trace.id });
    })

    .post("/rules/fire", async (c) => {
      const body = await readJson(c);
      const profile: Profile = requireProfile(body);
      const rule = body.rule as { id?: string; name?: string; description?: string } | undefined;
      const proposal = body.proposal as Omit<Option, "traceId"> | undefined;
      if (!rule?.name || !proposal?.title) throw new HttpError(400, 'Faltan "rule" o "proposal"');
      const balance = (body.balance ?? {}) as { ars?: number; usd?: number };
      const trace = startTrace("rule");
      addStep(trace.id, "trigger", `Regla: ${rule.name}`, { description: rule.description, ruleId: rule.id });
      addStep(trace.id, "data", `Saldo disponible: ${ars(balance.ars ?? 0)} y ${usd(balance.usd ?? 0)}`, {
        tools: ["get_balance"],
        balance,
      });
      addStep(trace.id, "reasoning", "Revisamos tu regla contra el saldo de la cuenta", { steps: strings(body.steps) });
      addStep(trace.id, "decision", `Proponer: ${proposal.title}`, {
        why: "Es lo que pide tu regla con el saldo de hoy. La propuesta espera tu confirmación.",
      });
      addStep(trace.id, "validation", `Perfil ${profile}: IOL valida costos recién cuando elegís ejecutar.`, { profile });
      return c.json({ traceId: trace.id });
    });
}
