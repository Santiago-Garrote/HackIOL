import { Hono } from "hono";
import type { RecommendRequest } from "../contracts.js";
import { recommend } from "../recommender/index.js";
import { parseRiskContext } from "../recommender/risk-context.js";
import { readJson, requireProfile, requireString, type RouteDeps } from "./deps.js";

/** `POST /recommend` (`RecommendRequest`) → `RecommendResponse`. La lógica vive en `src/recommender/`. */
export function recommendRoutes({ mcp }: RouteDeps) {
  return new Hono().post("/recommend", async (c) => {
    const body = await readJson(c);
    const req: RecommendRequest = { text: requireString(body, "text"), profile: requireProfile(body) };
    if (typeof body.fromTraceId === "string" && body.fromTraceId.trim()) req.fromTraceId = body.fromTraceId;
    const riskContext = parseRiskContext(body.riskContext);
    if (riskContext) req.riskContext = riskContext;
    return c.json(await recommend(req, mcp));
  });
}
