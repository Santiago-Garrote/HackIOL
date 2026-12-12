import { Hono } from "hono";
import { HttpError } from "../http-error.js";
import { getTrace } from "../traces/store.js";
import type { RouteDeps } from "./deps.js";

/** `GET /traces/:id` → `Trace`, de las que guardan los demás módulos en `traces/store.ts`. */
export function tracesRoutes(_deps: RouteDeps) {
  return new Hono().get("/traces/:id", (c) => {
    const trace = getTrace(c.req.param("id"));
    if (!trace) throw new HttpError(404, `Traza ${c.req.param("id")} no encontrada`);
    return c.json(trace);
  });
}
