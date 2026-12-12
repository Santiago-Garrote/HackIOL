import { Hono } from "hono";
import { HttpError } from "../http-error.js";
import { traceToPlaybook } from "../playbooks/export.js";
import { getTrace } from "../traces/store.js";
import type { RouteDeps } from "./deps.js";

/** `GET /traces/:id/playbook` → la traza como playbook de Claude, en `text/markdown` (#89). */
export function playbooksRoutes(deps: RouteDeps) {
  return new Hono().get("/traces/:id/playbook", async (c) => {
    const id = c.req.param("id");
    const trace = getTrace(id) ?? (await deps.traces.get(id));
    if (!trace) throw new HttpError(404, `Traza ${id} no encontrada`);
    return c.body(traceToPlaybook(trace), 200, { "Content-Type": "text/markdown; charset=utf-8" });
  });
}
