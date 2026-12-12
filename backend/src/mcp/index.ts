import { loadConfig, type McpMode } from "../config.js";
import { FixtureMcpClient } from "./fixture-client.js";
import { LiveMcpClient } from "./live-client.js";
import type { McpClient } from "./types.js";

export type { McpClient } from "./types.js";

let live: LiveMcpClient | undefined;

/**
 * Elige el cliente MCP según `MCP_MODE` (`fixture` por defecto, o `live`).
 * `live` usa el token de `npm run login` y comparte una sola conexión por proceso.
 */
export function getMcpClient(mode: McpMode = loadConfig().mcpMode): McpClient {
  if (mode === "live") return (live ??= new LiveMcpClient());
  return new FixtureMcpClient();
}
