import { Hono } from "hono";
import type { StandingRule } from "../contracts.js";
import { HttpError } from "../http-error.js";
import { kv } from "../storage/kv.js";

const NS = "rules";
/** Una sola cuenta de IOL por despliegue: una sola lista de reglas. */
const KEY = "default";
const MAX_RULES = 50;
const TEMPLATES = ["caucion_ociosa", "excedente_mep"];

function toRule(value: unknown, i: number): StandingRule {
  const r = (value ?? {}) as Record<string, unknown>;
  const bad = (what: string) => new HttpError(400, `Regla ${i}: ${what}`);
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw bad("tiene que ser un objeto");
  if (typeof r.id !== "string" || !r.id.trim() || r.id.length > 100) throw bad('falta "id" (texto)');
  if (!TEMPLATES.includes(r.template as string)) throw bad(`"template" tiene que ser uno de: ${TEMPLATES.join(", ")}`);
  if (typeof r.keepArs !== "number" || !Number.isFinite(r.keepArs) || r.keepArs < 0) throw bad('"keepArs" tiene que ser un número >= 0');
  if (typeof r.enabled !== "boolean") throw bad('"enabled" tiene que ser true o false');
  if (typeof r.createdAt !== "string" || Number.isNaN(Date.parse(r.createdAt))) throw bad('"createdAt" tiene que ser una fecha ISO');
  return { id: r.id, template: r.template as StandingRule["template"], keepArs: r.keepArs, enabled: r.enabled, createdAt: r.createdAt };
}

/**
 * Reglas permanentes del usuario (#93), guardadas en el KV de estado (Azure Blob en
 * producción) para que sobrevivan a un reinicio y no dependan del navegador.
 * `GET /rules` → `StandingRule[]`. `PUT /rules` con la lista completa → la lista guardada.
 */
export function rulesRoutes() {
  return new Hono()
    .get("/rules", async (c) => c.json((await kv().get<StandingRule[]>(NS, KEY)) ?? []))
    .put("/rules", async (c) => {
      const body: unknown = await c.req.json().catch(() => undefined);
      if (!Array.isArray(body)) throw new HttpError(400, "El body tiene que ser la lista completa de reglas (array JSON)");
      if (body.length > MAX_RULES) throw new HttpError(400, `Como máximo ${MAX_RULES} reglas`);
      const rules = body.map(toRule);
      if (new Set(rules.map((r) => r.id)).size !== rules.length) throw new HttpError(400, "Hay reglas con el mismo id");
      await kv().put(NS, KEY, rules);
      return c.json(rules);
    });
}
