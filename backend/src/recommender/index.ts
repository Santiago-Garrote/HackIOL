import type { RecommendRequest, RecommendResponse } from "../contracts.js";
import type { McpClient } from "../mcp/types.js";
import { mockRecommend } from "../mocks/mock-api.js";

/**
 * Punto de entrada del Recomendador: lo llama `POST /recommend`.
 * Hoy devuelve el mock; #42–#46 lo reemplazan por parse → options/* → ranker (ver README.md).
 */
export async function recommend(req: RecommendRequest, _mcp: McpClient): Promise<RecommendResponse> {
  return mockRecommend(req);
}
