import { fileURLToPath } from "node:url";
import { FixtureMcpClient } from "../src/mcp/fixture-client.js";

/**
 * Copia congelada de `fixtures/mcp` del 12/12/2026 14:49, con la que los tests de cada opción
 * fijan sus números. `fixtures/mcp` se regraba para la demo (`scripts/record-demo.ts`) sin romperlos.
 */
export const UNIT_FIXTURES_DIR = fileURLToPath(new URL("./fixtures/mcp/", import.meta.url));

export const unitFixtures = () => new FixtureMcpClient(UNIT_FIXTURES_DIR);
