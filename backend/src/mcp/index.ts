import { LiveMcpClient } from "./live-client.js";
import type { McpClient } from "./types.js";

export type { McpClient } from "./types.js";

let live: LiveMcpClient | undefined;

/**
 * El cliente del MCP real de IOL: usa el token de `npm run login` (o el del blob en Azure) y
 * comparte una sola conexión por proceso. No hay modo de datos de prueba ni fallback: si IOL
 * no responde, cada llamada falla con un `McpClientError` que dice por qué.
 */
export function getMcpClient(): McpClient {
  return (live ??= new LiveMcpClient());
}

/**
 * Abre la conexión al MCP al arrancar, para que un token faltante o vencido se vea en el log
 * apenas arranca el backend y no recién con el primer pedido. No corta el proceso: en Azure el
 * token se puede cargar después (`infra/seed-token.sh`), y mientras tanto las rutas que usan IOL
 * responden con el error.
 */
export async function checkMcpConnection(client: McpClient = getMcpClient()): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(client instanceof LiveMcpClient)) return { ok: true };
  try {
    await client.connectNow();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error)?.message ?? String(err) };
  }
}

/**
 * Cierra la conexión actual al MCP para que la próxima llamada se reconecte con el token que esté
 * guardado ahora (después de conectar o desconectar la cuenta desde la web, `routes/mcp-auth.ts`).
 */
export async function resetMcpConnection(client: McpClient | undefined = live): Promise<void> {
  if (client instanceof LiveMcpClient) await client.close();
}
