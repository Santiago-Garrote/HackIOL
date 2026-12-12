import type { Context } from "hono";
import { PROFILES, type Profile } from "../contracts.js";
import type { McpClient } from "../mcp/types.js";
import { HttpError } from "../http-error.js";
import type { TraceLogger } from "../traces/types.js";
import type { discoverCrisis, discoverSituations } from "../stress/discover.js";

/** Lo que recibe cada módulo de rutas. Los tests pasan un MCP falso (`test/helpers/fake-mcp.ts`). */
export interface RouteDeps {
  mcp: McpClient;
  traces: TraceLogger;
  /** Búsqueda en internet de antecedentes del Stress test; los tests pasan una falsa. */
  discover?: typeof discoverCrisis;
  /** Búsqueda de las 3 situaciones parecidas + alcance; los tests pasan una falsa. Gana sobre `discover`. */
  discoverSituations?: typeof discoverSituations;
}

/** Lee el body JSON; si no es un objeto, 400. */
export async function readJson(c: Context): Promise<Record<string, unknown>> {
  const body = await c.req.json().catch(() => undefined);
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "El body tiene que ser un objeto JSON");
  return body as Record<string, unknown>;
}

export function requireString(body: Record<string, unknown>, field: string): string {
  const v = body[field];
  if (typeof v !== "string" || !v.trim()) throw new HttpError(400, `Falta "${field}" (texto)`);
  return v;
}

export function requireProfile(body: Record<string, unknown>): Profile {
  const v = body.profile;
  if (!PROFILES.includes(v as Profile)) throw new HttpError(400, `"profile" tiene que ser uno de: ${PROFILES.join(", ")}`);
  return v as Profile;
}
