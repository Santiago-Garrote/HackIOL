import { Hono } from "hono";
import type { Balance } from "../contracts.js";
import { HttpError } from "../http-error.js";
import { McpClientError } from "../mcp/live-client.js";
import type { RouteDeps } from "./deps.js";

/** Shape of the IOL MCP `get_balance` result (cash only, by settlement term). */
interface TermAmounts { t0: number; t1: number; t2: number; t3: number }
interface CurrencyBalance {
  totals: TermAmounts;
  available: TermAmounts;
  committed: TermAmounts;
  available_for_withdrawal: number;
}
export interface IolBalance {
  arg_ars: CurrencyBalance;
  arg_usd: CurrencyBalance;
  eeuu_usd: CurrencyBalance;
}

/**
 * `get_balance` → `Balance`: cash available to operate now (T0) in the Argentine
 * account. `eeuu_usd` (US account) is left out: it can't fund local operations.
 */
export function toBalance(raw: IolBalance, asOf: Date = new Date()): Balance {
  return {
    ars: raw.arg_ars?.available?.t0 ?? 0,
    usd: raw.arg_usd?.available?.t0 ?? 0,
    asOf: asOf.toISOString(),
  };
}

/** `GET /balance` → `Balance`, from the MCP's `get_balance` (live or fixture per MCP_MODE). */
export function balanceRoutes(deps: RouteDeps) {
  return new Hono().get("/balance", async (c) => {
    try {
      return c.json(toBalance(await deps.mcp.callTool<IolBalance>("get_balance")));
    } catch (err) {
      if (err instanceof McpClientError) throw new HttpError(502, err.message);
      throw err;
    }
  });
}
