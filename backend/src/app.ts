import { Hono } from "hono";
import { cors } from "hono/cors";
import { loadConfig, type Config } from "./config.js";
import { getMcpClient } from "./mcp/index.js";
import type { McpClient } from "./mcp/types.js";
import { HttpError } from "./http-error.js";
import { balanceRoutes } from "./routes/balance.js";
import { executeRoutes } from "./routes/execute.js";
import { marketViewRoutes } from "./routes/market-view.js";
import { modulesRoutes } from "./routes/modules.js";
import { recommendRoutes } from "./routes/recommend.js";
import { playbooksRoutes } from "./routes/playbooks.js";
import { stressRoutes } from "./routes/stress.js";
import { tracesRoutes } from "./routes/traces.js";
import { BlobTraceLogger, createTraceLogger, type TraceLogger } from "./traces/index.js";
import { persistTraces } from "./traces/store.js";

export interface AppOptions {
  config?: Config;
  mcp?: McpClient;
  traces?: TraceLogger;
}

/** Arma la app sin abrir un puerto: `index.ts` la sirve y los tests usan `app.request()`. */
export function createApp({
  config = loadConfig(),
  mcp = getMcpClient(config.mcpMode),
  traces = createTraceLogger(config.traceStore),
}: AppOptions = {}) {
  const deps = { mcp, traces };
  persistTraces(traces instanceof BlobTraceLogger ? (t) => traces.save(t) : undefined);
  const app = new Hono();

  app.use("*", cors({ origin: config.corsOrigin }));

  app.get("/health", (c) => c.json({ ok: true }));
  app.route("/", balanceRoutes(deps));
  app.route("/", recommendRoutes(deps));
  app.route("/", stressRoutes(deps));
  app.route("/", executeRoutes(deps));
  app.route("/", tracesRoutes(deps));
  app.route("/", modulesRoutes(deps));
  app.route("/", marketViewRoutes(deps));
  app.route("/", playbooksRoutes(deps));

  app.notFound((c) => c.json({ error: `No existe ${c.req.method} ${c.req.path}` }, 404));
  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.message }, err.status);
    console.error(err);
    return c.json({ error: err.message || "Error interno" }, 500);
  });

  return app;
}
