import { Hono } from "hono";
import { cors } from "hono/cors";
import { loadConfig, type Config } from "./config.js";
import { checkMcpConnection, getMcpClient, resetMcpConnection } from "./mcp/index.js";
import { McpClientError } from "./mcp/live-client.js";
import type { McpClient } from "./mcp/types.js";
import { HttpError } from "./http-error.js";
import type { RouteDeps } from "./routes/deps.js";
import { balanceRoutes } from "./routes/balance.js";
import { executeRoutes } from "./routes/execute.js";
import { marketViewRoutes } from "./routes/market-view.js";
import { modulesRoutes } from "./routes/modules.js";
import { recommendRoutes } from "./routes/recommend.js";
import { playbooksRoutes } from "./routes/playbooks.js";
import { stressRoutes } from "./routes/stress.js";
import { rulesRoutes } from "./routes/rules.js";
import { tracesRoutes } from "./routes/traces.js";
import { referenceRoutes } from "./routes/reference.js";
import { mcpAuthRoutes } from "./routes/mcp-auth.js";
import { createKvStore, useKv, type KvStore } from "./storage/kv.js";
import { BlobTraceLogger, createTraceLogger, type TraceLogger } from "./traces/index.js";
import { persistTraces } from "./traces/store.js";

export interface AppOptions {
  config?: Config;
  mcp?: McpClient;
  traces?: TraceLogger;
  discover?: RouteDeps["discover"];
  /** Estado que sobrevive a reinicios (opciones, crisis, reglas, listado de trazas). */
  kv?: KvStore;
}

/** Arma la app sin abrir un puerto: `index.ts` la sirve y los tests usan `app.request()`. */
export function createApp({
  config = loadConfig(),
  mcp = getMcpClient(),
  traces = createTraceLogger(config.traceStore),
  discover,
  kv = createKvStore(config.stateStore),
}: AppOptions = {}) {
  useKv(kv);
  const deps: RouteDeps = { mcp, traces, ...(discover ? { discover } : {}) };
  persistTraces(traces instanceof BlobTraceLogger ? (t) => traces.save(t) : undefined);
  const app = new Hono();

  app.use("*", cors({ origin: config.corsOrigin }));

  app.get("/health", (c) => c.json({ ok: true }));
  app.route("/", balanceRoutes(deps));
  app.route("/", recommendRoutes(deps));
  app.route("/", stressRoutes(deps));
  app.route("/", executeRoutes(deps));
  app.route("/", tracesRoutes(deps));
  app.route("/", rulesRoutes());
  app.route("/", playbooksRoutes(deps));
  app.route("/", modulesRoutes(deps));
  app.route("/", marketViewRoutes(deps));
  app.route("/", referenceRoutes(deps));
  app.route("/", mcpAuthRoutes({ check: () => checkMcpConnection(mcp), reset: () => resetMcpConnection(mcp) }));

  app.notFound((c) => c.json({ error: `No existe ${c.req.method} ${c.req.path}` }, 404));
  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.message }, err.status);
    // IOL no respondió (sin token, token vencido, red): 502 con el motivo, nunca datos de respaldo.
    if (err instanceof McpClientError) {
      console.error(err.message);
      return c.json({ error: `No se pudo consultar el MCP de IOL: ${err.message}` }, 502);
    }
    console.error(err);
    return c.json({ error: err.message || "Error interno" }, 500);
  });

  return app;
}
