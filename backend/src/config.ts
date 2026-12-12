/**
 * Configuración desde el entorno. Los scripts `dev` y `start` cargan `backend/.env`
 * si existe (`--env-file-if-exists`); la lista de variables está en `env.example`.
 */
export type McpMode = "fixture" | "live";

export interface Config {
  port: number;
  corsOrigin: string[];
  mcpMode: McpMode;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const mcpMode = env.MCP_MODE ?? "fixture";
  if (mcpMode !== "fixture" && mcpMode !== "live") {
    throw new Error(`MCP_MODE inválido: "${mcpMode}". Usá "fixture" o "live".`);
  }
  return {
    port: Number(env.PORT ?? 8000),
    corsOrigin: (env.CORS_ORIGIN ?? "http://localhost:3000").split(",").map((s) => s.trim()).filter(Boolean),
    mcpMode,
  };
}
