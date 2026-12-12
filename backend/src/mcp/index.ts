import { loadConfig, type McpMode } from "../config.js";
import { FixtureMcpClient } from "./fixture-client.js";
import type { McpClient } from "./types.js";

export type { McpClient } from "./types.js";

/** Elige el cliente MCP según `MCP_MODE` (`fixture` por defecto, o `live`). */
export function getMcpClient(mode: McpMode = loadConfig().mcpMode): McpClient {
  if (mode === "live") {
    // TODO(#17): devolver el cliente de `live-client.ts` cuando la sesión de OAuth/MCP lo deje.
    throw new Error("MCP_MODE=live todavía no está implementado (#16/#17). Usá MCP_MODE=fixture.");
  }
  return new FixtureMcpClient();
}
