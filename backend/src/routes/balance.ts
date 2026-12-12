import { Hono } from "hono";
import { mockBalance } from "../mocks/mock-api.js";
import type { RouteDeps } from "./deps.js";

/** `GET /balance` → `Balance`. Mock: hay que reemplazarlo por `get_balance` del MCP. */
export function balanceRoutes(_deps: RouteDeps) {
  return new Hono().get("/balance", (c) => c.json(mockBalance()));
}
