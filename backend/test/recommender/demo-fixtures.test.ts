import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RecommendRequest, RecommendResponse } from "../../src/contracts.js";
import { FixtureMcpClient } from "../../src/mcp/fixture-client.js";
import type { McpClient } from "../../src/mcp/types.js";
import { DEMO_REQUESTS } from "../../src/recommender/demo-requests.js";
import { recommend } from "../../src/recommender/index.js";

const DEMO_DIR = fileURLToPath(new URL("../../fixtures/demo/", import.meta.url));

/** Lo que cambia en cada corrida (hora y traza) no se compara. */
function stable(res: RecommendResponse) {
  return { ...res, asOf: undefined, traceId: undefined, groups: undefined, options: res.options.map((o) => ({ ...o, traceId: undefined })) };
}

/** Modo fixture tal como corre la demo, pero falla si algo intenta ejecutar. */
const fixtures: McpClient = {
  callTool(name, args) {
    if (!/^(get_|simulate_|validate_)/.test(name)) throw new Error(`El Recomendador llamó a ${name}`);
    return new FixtureMcpClient().callTool(name, args);
  },
};

const EXPECTED_KINDS = ["bono_ars", "bono_usd", "caucion", "fci", "lecap", "mep", "mep"];

describe("demo en MCP_MODE=fixture (grabada en vivo con scripts/record-demo.ts)", () => {
  // Sin IA: los impuestos quedan "sin estimar" (no hay tabla fija). Los fixtures guardan ese texto
  // en `risks` y `explanation`; los números de cada opción son los grabados en vivo.
  beforeEach(() => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    vi.stubEnv("CLAUDE_CLI", "");
    return () => vi.unstubAllEnvs();
  });

  for (const { slug, request } of DEMO_REQUESTS) {
    it(`"${request.text}": las mismas opciones que en vivo`, async () => {
      const recorded = JSON.parse(readFileSync(`${DEMO_DIR}${slug}.json`, "utf8")) as {
        request: RecommendRequest;
        response: RecommendResponse;
      };
      expect(recorded.request).toEqual(request);
      expect(recorded.response.options.map((o) => o.kind).sort()).toEqual(EXPECTED_KINDS);

      const replay = await recommend(request, fixtures);
      expect(stable(replay)).toEqual(stable(recorded.response));
    });
  }
});
