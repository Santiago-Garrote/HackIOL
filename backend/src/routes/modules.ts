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
  lot_price?: number;
  average_entry_lot_price: number;
  asset: { symbol: string; description: string; type: string; units_per_lot?: number };
}

/**
 * Unidades por lote de una posición: las que informa IOL o, si no, lote ÷ unidad (los dos de IOL).
 * `null` si IOL no da cómo pasar de lote a unidad: no se supone 1.
 */
export function positionUnitsPerLot(p: IolPosition): number | null {
  const u = p.asset.units_per_lot;
  if (typeof u === "number" && u > 0) return u;
  if (typeof p.lot_price === "number" && p.lot_price > 0 && p.unit_price > 0) return Math.round((p.lot_price / p.unit_price) * 1e6) / 1e6;
  return null;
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

/** Algunas tools vienen envueltas en `{ result: ... }` y otras no. */
function unwrap<T>(res: unknown): T {
  if (res && typeof res === "object" && !Array.isArray(res) && "result" in res) return (res as { result: T }).result;
  return res as T;
}

interface IolQuote {
  trade?: {
    lot_price?: { value?: number };
    variation?: number;
    timestamp?: string;
    units_per_lot?: number;
  };
  units_per_lot?: number;
  unit_price?: number;
}

/**
 * Último precio por unidad de una cotización de `get_asset_quote` (lote ÷ unidades por lote).
 * Si IOL no informa ni el precio unitario ni las unidades por lote, no hay precio (no se supone 1).
 */
export function quoteFromIol(symbol: string, raw: unknown) {
  const q = unwrap<IolQuote>(raw) ?? {};
  const lot = q.trade?.lot_price?.value;
  const units = q.trade?.units_per_lot ?? q.units_per_lot;
  const price = Number.isFinite(q.unit_price)
    ? (q.unit_price as number)
    : typeof lot === "number" && typeof units === "number" && units > 0
      ? lot / units
      : NaN;
  if (!Number.isFinite(price) || price <= 0) return undefined;
  return {
    symbol,
    price,
    /** Variación del día en %, como la informa IOL (0.83 = +0,83 %). */
    variationPct: typeof q.trade?.variation === "number" ? q.trade.variation : null,
    time: q.trade?.timestamp ?? null,
  };
}

type GuardType = "stop_loss" | "take_profit" | "alarm";

/** SL/TP/alarma de `get_stop_loss_and_take_profit`, tolerante a nombres de campo. */
export function guardFromIol(raw: Record<string, unknown>) {
  const pick = (...keys: string[]) => keys.map((k) => raw[k]).find((v) => v !== undefined && v !== null);
  const asset = pick("asset", "symbol", "ticker");
  const symbol = typeof asset === "object" && asset ? String((asset as { symbol?: unknown }).symbol ?? "") : String(asset ?? "");
  const t = String(pick("type", "alert_type", "kind") ?? "").toLowerCase();
  const type: GuardType = t.includes("stop") ? "stop_loss" : t.includes("take") || t.includes("profit") ? "take_profit" : "alarm";
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
  const condition = String(pick("condition") ?? "price").toLowerCase();
  return {
    id: String(pick("id", "alert_id") ?? ""),
    symbol,
    type,
    condition: condition === "percent" ? ("percent" as const) : ("price" as const),
    triggerPrice: num(pick("trigger_price", "triggerPrice", "price")),
    referencePrice: num(pick("reference_price", "referencePrice")),
    quantity: num(pick("quantity")),
    enabled: pick("enabled", "active") !== false,
  };
}

function guardList(raw: unknown): Record<string, unknown>[] {
  const v = unwrap<unknown>(raw);
  if (Array.isArray(v)) return v as Record<string, unknown>[];
  if (v && typeof v === "object") {
    for (const key of ["alerts", "items", "stop_loss_and_take_profit", "stop_losses", "data"]) {
      const list = (v as Record<string, unknown>)[key];
      if (Array.isArray(list)) return list as Record<string, unknown>[];
    }
  }
  return [];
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
        averageEntryPrice: ((u) => (u == null ? null : p.average_entry_lot_price / u))(positionUnitsPerLot(p)),
      }));
      return c.json({ positions, asOf: new Date().toISOString() });
    })

    .get("/quotes", async (c) => {
      const symbols = [...new Set((c.req.query("symbols") ?? "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean))];
      if (!symbols.length) throw new HttpError(400, 'Falta "symbols" (ej. ?symbols=GGAL,YPFD)');
      if (symbols.length > 30) throw new HttpError(400, "Pedí hasta 30 símbolos por vez");
      const results = await Promise.all(
        symbols.map(async (symbol) => {
          try {
            return quoteFromIol(symbol, await deps.mcp.callTool("get_asset_quote", { symbol, market: "BCBA", term: "t1" }));
          } catch {
            return undefined;
          }
        }),
      );
      const quotes = results.filter((q): q is NonNullable<typeof q> => !!q);
      if (!quotes.length) throw new HttpError(502, `IOL no devolvió cotización para ${symbols.join(", ")}`);
      const missing = symbols.filter((s) => !quotes.some((q) => q.symbol === s));
      return c.json({ quotes, missing, asOf: new Date().toISOString() });
    })

    .get("/modules/guards", async (c) => {
      const raw = await mcp<unknown>(deps, "get_stop_loss_and_take_profit");
      const guards = guardList(raw).map(guardFromIol).filter((g) => g.symbol);
      return c.json({ guards, asOf: new Date().toISOString() });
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
