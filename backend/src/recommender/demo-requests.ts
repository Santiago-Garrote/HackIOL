import type { RecommendRequest } from "../contracts.js";

/**
 * Pedidos de la demo. `scripts/record-demo.ts` graba sus respuestas en vivo y
 * `test/recommender/demo-fixtures.test.ts` verifica que el modo fixture devuelva lo mismo.
 */
export const DEMO_REQUESTS: Array<{ slug: string; request: RecommendRequest }> = [
  { slug: "1m-30d", request: { text: "Tengo $1.000.000 para 30 días", profile: "moderado" } },
  { slug: "500k-60d", request: { text: "Tengo 500 mil para 60 días", profile: "moderado" } },
  { slug: "2m-30d", request: { text: "Tengo 2 millones para 30 días", profile: "moderado" } },
];
