import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { checkMcpConnection, getMcpClient } from "./mcp/index.js";

const config = loadConfig();
const mcp = getMcpClient();
const app = createApp({ config, mcp });

serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`Backend en http://localhost:${info.port} (MCP de IOL en vivo, trazas en ${config.traceStore.kind}, CORS ${config.corsOrigin.join(", ")})`);
});

// Sin MCP no hay datos: se avisa fuerte al arrancar. No hay fallback a datos de prueba.
void checkMcpConnection(mcp).then((r) => {
  if (r.ok) {
    console.log("MCP de IOL conectado.");
    return;
  }
  console.error(
    `\n!!! NO HAY CONEXIÓN CON EL MCP DE IOL: ${r.error}\n` +
      `!!! Todas las rutas que usan datos de IOL van a responder 502 hasta que se arregle.\n` +
      `!!! Local: corré \`npm run login\` en backend/. Azure: \`nix develop -c infra/seed-token.sh\`.\n`,
  );
});
