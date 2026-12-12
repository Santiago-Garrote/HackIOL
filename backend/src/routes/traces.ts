import { Hono } from "hono";
import { HttpError } from "../http-error.js";
import { findTrace, listAllTraces } from "../traces/store.js";
import type { RouteDeps } from "./deps.js";

/**
 * `GET /traces/:id` → `Trace`. Primero las de este proceso (`traces/store.ts`); si no está,
 * la busca en el KV de estado y en `deps.traces` (Azure Storage, así sobrevive a un reinicio).
 * `GET /traces?limit=N` → las de este proceso y las guardadas, la más nueva primero (default 100, máx 500).
 */
const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;

export function tracesRoutes(deps: RouteDeps) {
  return new Hono()
    .get("/traces", async (c) => {
      const asked = Number(c.req.query("limit") ?? DEFAULT_LIMIT);
      const limit = Number.isInteger(asked) && asked > 0 ? Math.min(asked, MAX_LIMIT) : DEFAULT_LIMIT;
      return c.json(await listAllTraces(limit));
    })
    .get("/traces/:id", async (c) => {
    const id = c.req.param("id");
    const trace = (await findTrace(id)) ?? (await deps.traces.get(id));
    if (!trace) throw new HttpError(404, `Traza ${id} no encontrada`);
    return c.json(trace);
  });
}
