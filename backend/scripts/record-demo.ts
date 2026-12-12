/**
 * Graba en vivo lo que necesita la demo en `MCP_MODE=fixture` (el simulador cierra a las 17:00).
 *   MCP_TOKEN_FILE=... npx tsx scripts/record-demo.ts
 *
 * Corre `recommend()` con el MCP real para cada pedido de `DEMO_REQUESTS` y:
 * - guarda cada respuesta de IOL en `fixtures/mcp/<tool>__<argsKey>.json`;
 * - guarda la respuesta del Recomendador en `fixtures/demo/<slug>.json`, que el test compara
 *   contra el modo fixture.
 * Cada llamada distinta va una sola vez a IOL y se reusa en toda la corrida: así los tres pedidos
 * ven la misma foto del mercado y el modo fixture devuelve exactamente lo mismo.
 * Solo `get_*`, `simulate_*` y `validate_*`.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { argsKey, DEFAULT_FIXTURES_DIR } from "../src/mcp/fixture-client.js";
import { LiveMcpClient } from "../src/mcp/live-client.js";
import type { McpClient } from "../src/mcp/types.js";
import { recommend } from "../src/recommender/index.js";
import { DEMO_REQUESTS } from "../src/recommender/demo-requests.js";

const ALLOWED = /^(get_|simulate_|validate_)/;
const DEMO_DIR = fileURLToPath(new URL("../fixtures/demo/", import.meta.url));

const live = new LiveMcpClient();
const cache = new Map<string, Promise<unknown>>();
const recorded: string[] = [];
const failed: string[] = [];

const recorder: McpClient = {
  callTool<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    if (!ALLOWED.test(name)) return Promise.reject(new Error(`record-demo no llama a ${name}`));
    const key = argsKey(args);
    const file = key ? `${name}__${key}.json` : `${name}.json`;
    let pending = cache.get(file);
    if (!pending) {
      pending = live.callTool(name, args).then(
        async (result) => {
          await writeFile(join(DEFAULT_FIXTURES_DIR, file), JSON.stringify(result, null, 2) + "\n");
          recorded.push(file);
          return result;
        },
        (err: unknown) => {
          failed.push(`${file}: ${err instanceof Error ? err.message : String(err)}`);
          throw err;
        },
      );
      cache.set(file, pending);
    }
    return pending as Promise<T>;
  },
};

try {
  await mkdir(DEMO_DIR, { recursive: true });
  for (const demo of DEMO_REQUESTS) {
    const response = await recommend(demo.request, recorder);
    await writeFile(join(DEMO_DIR, `${demo.slug}.json`), JSON.stringify({ request: demo.request, response }, null, 2) + "\n");
    console.log(`${demo.slug}: ${response.options.map((o) => `${o.kind} ${o.instrument}`).join(" > ") || "(sin opciones)"}`);
  }
  console.log(`Grabadas ${recorded.length} respuestas de IOL:\n  ${[...recorded].sort().join("\n  ")}`);
  if (failed.length) console.log(`Fallaron (no se grabaron):\n  ${failed.join("\n  ")}`);
} finally {
  await live.close();
}
