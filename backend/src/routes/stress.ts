import { Hono } from "hono";
import type { StressRequest } from "../contracts.js";
import { mockStress } from "../mocks/mock-api.js";
import { readJson, requireProfile, requireString, type RouteDeps } from "./deps.js";

/** `POST /stress` (`StressRequest`) → `StressResponse`. Mock: lo reemplaza el Stress test. */
export function stressRoutes(_deps: RouteDeps) {
  return new Hono().post("/stress", async (c) => {
    const body = await readJson(c);
    const req: StressRequest = {
      headline: requireString(body, "headline"),
      profile: requireProfile(body),
      ...(Array.isArray(body.optionIds) ? { optionIds: body.optionIds.map(String) } : {}),
    };
    return c.json(mockStress(req));
  });
}
