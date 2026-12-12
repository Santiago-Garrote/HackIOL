# HackaIOL — Competition info

One-day AI hackathon by **Computer Society ITBA** (IEEE CS student chapter) and **IOL Inversiones**.
Build something with AI on top of the **IOL MCP** (or the IOL API).

- **Date:** Saturday 2026-12-12, 11:00–19:00 (ART, UTC-3), CABA
- **Team:** 3 people — [@Santiago-Garrote](https://github.com/Santiago-Garrote), [@Santino2005](https://github.com/Santino2005), [@EliseoAlanis](https://github.com/EliseoAlanis)
- **Event site:** https://csitba-hackaiol.firebaseapp.com/
- **MCP docs:** https://mcp.invertironline.com/ · technical: https://mcp.invertironline.com/documentacion-tecnica
- **Source:** opening slides, "Apertura HackaIOL.pdf"

## Schedule

| Time  | What |
|-------|------|
| 11:00 | Opening |
| 11:30 | **Hacking starts** |
| 13:30 | Lunch (provided) |
| 17:00 | **Code freeze** |
| 17:30 | Demos |
| 18:30 | Awards |
| 19:00 | After |

That's **5h30 of code time**. Mentors are around all day.

## Rules

1. Don't try to break the trading engine.
2. All code is written today. *(This repo was created on the event day.)*
3. Use the **IOL MCP or the IOL API**.
4. No collusion between teams.

> **If they detect irregularities, they suspend your account.**

Before you start, the organizers ask:

| Do | Don't |
|----|-------|
| Understand what you build | Push code you don't understand |
| Validate your agents' outputs | Ship slop |
| Ask without fear | Stick to generic ideas |

## Judging

| Weight | Criterion |
|-------:|-----------|
| **40%** | Does it solve something real? Is it a new idea? |
| **20%** | Does it make good use of the IOL tools? |
| **20%** | Does it work well? Is it simple to use? |
| **20%** | Is it deployed? |

**Submission:**
- If it can be deployed, deploy it. That's better.
- If it can't, include detailed instructions for running it. Judges score how easy it is to run and try.

## The simulator

- Teams trade **against each other** in the simulator and move the bid/ask.
- The MCP and the API hit the **simulator, not IOL's real engine**.
- **Every MCP tool and API endpoint works in the simulator**, including the operational ones (`place_order`, etc.).

### Account setup (one IOL account per team)

1. Give the organizers the IOL **client ID** or **comitente account number**.
2. If no one has an account, open one with the QR on the slides.
3. The organizers enable that account for the simulator.

## Suggested starting points

From the slides:
1. **Trading bot.** Places buy/sell orders automatically, following a strategy.
2. **Scenario simulator.** Evaluates portfolios with Monte Carlo.
3. **Options analysis.** Builds and compares strategies (spreads, hedges) on the real options chain.

From the event site:
- **Portfolio summary.** Groups the month's movements and breaks the portfolio down by sector, currency and asset type.
- **Fixed income simulator.** Shows what an amount returns in bonds or bills (bonos/letras) and explains each payment.
- **Automatic exits.** Suggests stop loss and take profit levels from each position's price history.

## IOL MCP

- **URL:** `https://mcp.invertironline.com`
- **Transport:** Streamable HTTP
- **Auth:** OAuth 2.0 with user consent, scoped to the authenticated IOL account
- **Clients:** Claude (Connectors → *Add custom connector*), ChatGPT, Gemini Spark, Grok, OpenCode, Hermes. For any client that supports remote MCP, point it at the URL above.
- **Access modes** are chosen when you connect, and you can change them later by asking the AI:
  - **Automatic.** Runs operations on its own after validating them.
  - **Confirm operations.** Orders, cauciones and FCI subscriptions/redemptions run only from a one-time link. The direct-execution tools are hidden.
  - **Read-only.** Only the query tools are exposed.
- **Safety pattern:** buys, sells, cauciones and FCI subscriptions/redemptions go through a validation step before they run. Call the matching `validate_*` tool first.

### Tools (34)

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

## Our checklist

- [ ] Send the team's IOL client ID or comitente number to the organizers and get it enabled for the simulator
- [ ] Connect the MCP to our tooling and smoke-test `get_portfolio` / `get_asset_quote`
- [ ] Pick an idea: aim it at the **40%** criterion (real problem, new idea), not a generic bot
- [ ] Deploy early, before 17:00. Otherwise write clear run instructions in the README
- [ ] Prepare the demo for 17:30
