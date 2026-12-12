import { Hono } from "hono";
import { HttpError } from "../http-error.js";
import { getTrace, listTraces } from "../traces/store.js";
import type { RouteDeps } from "./deps.js";

/**
 * `GET /traces/:id` → `Trace`. Primero las de este proceso (`traces/store.ts`); si no está,
 * la busca en `deps.traces` (Azure Storage, así sobrevive a un reinicio).
 */
export function tracesRoutes(deps: RouteDeps) {
  return new Hono()
    .get("/traces", (c) => c.json(listTraces()))
    .get("/traces/:id", async (c) => {
    const id = c.req.param("id");
    const trace = getTrace(id) ?? (await deps.traces.get(id));
    if (!trace) throw new HttpError(404, `Traza ${id} no encontrada`);
    return c.json(trace);
  });
}
