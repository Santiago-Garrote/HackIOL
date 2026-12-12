# IOL MCP

- **URL:** `https://mcp.invertironline.com`
- **Transport:** Streamable HTTP
- **Auth:** OAuth 2.0 with user consent, scoped to the authenticated IOL account
- **Clients:** Claude (Connectors → *Add custom connector*), ChatGPT, Gemini Spark, Grok, OpenCode, Hermes. For any client that supports remote MCP, point it at the URL above.
- **Access modes** are chosen when you connect, and you can change them later by asking the AI:
  - **Automatic.** Runs operations on its own after validating them.
  - **Confirm operations.** Orders, cauciones and FCI subscriptions/redemptions run only from a one-time link. The direct-execution tools are hidden.
  - **Read-only.** Only the query tools are exposed.
- **Safety pattern:** buys, sells, cauciones and FCI subscriptions/redemptions go through a validation step before they run. Call the matching `validate_*` tool first.

## Tools (34)

**Read-only (22)**

| Tool | Returns |
|------|---------|
| `get_portfolio` | Current holdings |
| `get_balance` | Cash by settlement term (T0–T3) and currency (ARS/USD) |
| `get_activities` | Activity history: movements and executed operations |
| `get_asset_quote` | Current price and order book (caja de puntas) |
| `get_asset_info` | Asset type, currency, lot, related symbols |
| `get_price_history` | OHLCV bars |
| `get_options_chain` | Strikes, expiries, prices, greeks |
| `get_next_corporate_events` | Upcoming ex-dividend and payment dates |
| `get_caucion_rates` / `get_caucion_rate` | Caución (lending) rates: next 3 business days / a given term |
| `get_fixed_income_analytics` | IRR (TIR), duration, parity, accrued interest, cash flows |
| `simulate_fixed_income_by_amount` / `simulate_fixed_income_by_nominals` | Projected nominals, cost and payments (doesn't place an order) |
| `get_yield_curves` / `get_yield_curve` / `get_yield_curve_history` / `get_yield_curve_instruments` | Yield curves, their fits, history, and where each bond sits |
| `simulate_yield_curve` | Refits a curve with hypothetical prices |
| `get_fci_funds` | Available mutual funds (FCI) |
| `get_order_status` | Order state: pending, partial, filled, cancelled, rejected |
| `get_stop_loss_and_take_profit` | Configured SL/TP orders |
| `get_ddjj` | Text of the sworn statement (DDJJ) an operation requires |

**Validation / pre-trade (4).** These send nothing to the market.
`validate_order`, `validate_caucion`, `validate_fci_subscription`, `validate_fci_redemption`.
They return estimated cost, fees, taxes, settlement details and any required DDJJ.

**Operational (8)**

| Tool | Effect |
|------|--------|
| `place_order` | Buy/sell order. Can be cancelled with `cancel_order` while still pending |
| `cancel_order` | Cancels a pending order by ID |
| `create_stop_loss_or_take_profit` | Contingent sell that triggers at a price. Example: `("ASML", "+12%")` |
| `delete_stop_loss_or_take_profit` | Removes an SL/TP by ID |
| `place_caucion` | Lends funds at a given rate and term (caución colocadora). Locked until maturity |
| `subscribe_fci` / `redeem_fci` | Subscribes to or redeems a mutual fund (FCI) |
| `accept_ddjj` | Accepts a sworn statement (DDJJ). A precondition for some orders; it has legal effect |
