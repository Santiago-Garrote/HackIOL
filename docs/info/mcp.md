# IOL MCP

- **URL:** `https://mcp.invertironline.com`
- **Transport:** Streamable HTTP
- **Auth:** OAuth 2.0 with user consent, scoped to the authenticated IOL account (2FA if enabled)
- **Clients:** Claude (Connectors → *Add custom connector*), ChatGPT (plugin "IOL Invertironline"), Gemini Spark, Grok, OpenCode, Hermes (`hermes mcp add --url https://mcp.invertironline.com/ iol-invertironline`, then `hermes mcp login iol-invertironline`). For any client that supports remote MCP, point it at the URL above.
- **Access modes** are chosen when you connect. To change one, ask the AI: `update_access_mode` returns a one-time link that expires. You don't need to reconnect.
  - **Automatic.** Runs operations on its own after validating them.
  - **Confirm operations.** Orders, cauciones and FCI subscriptions/redemptions run only from a one-time link. The direct-execution tools are hidden.
  - **Read-only.** Only the query tools are exposed. Operational and DDJJ-acceptance tools are disabled.
- **Safety pattern:** buys, sells, cauciones and FCI subscriptions/redemptions go through a validation step before they run. Call the matching `validate_*` tool first. It returns either a `validation_id` (pass it unchanged to the `place_*`/`subscribe_*`/`redeem_*` tool) or a `confirmation_url` (Confirm mode: share the link and don't call the execute tool).
- **Common params:** `market` ∈ `BCBA | NYSE | NASDAQ | AMEX`. `settlement_term` ∈ `t0 | t1`. Dates are `YYYY-MM-DD`. Operational tools take an optional `rationale` (the user's reason, ≤140 chars, `"unspecified"` if none).
- **Market hours** (quotes are stale and order books are empty outside these): BCBA Mon–Fri 10:30–17:00 ART, T+1 stocks/CEDEARs/ETFs until 18:00. NYSE/NASDAQ 9:30–16:00 NY time. US orders can also trade pre-market and after-hours, so call `validate_order` before saying the market is closed.

> Verified against the live server on 2026-12-12 (access mode: automatic). The official [technical docs](https://mcp.invertironline.com/documentacion-tecnica) still list 34 tools and describe cauciones as colocadora only. The live server has **44 tools** and supports tomadora too. The 10 tools marked † below aren't in the official docs.

## Tools (44)

**Read-only (27)**

| Tool | Returns |
|------|---------|
| `get_portfolio` | Holdings with valuation, avg entry price, gain and weight, plus cash and account total. `country` ∈ `argentina \| estados_Unidos`, `currency` ∈ `ARS \| USD_MEP \| USD_CCL` |
| `get_balance` | Cash only, by settlement term (T0–T3): `arg_ars`, `arg_usd` (AR account), `eeuu_usd` (US account) |
| `get_activities` | Movements (deposits, withdrawals, debits, credits) and trades. Defaults to the last 30 days. `transaction_id` is the order ID |
| `get_asset_quote` | Last price (variation, open, high, low, volume) and order book (caja de puntas). Requires `term` |
| `get_asset_info` | Asset type, currency, lot, related symbols (ARS / MEP `D` / cable `C` versions) |
| `get_price_history` | Daily OHLCV bars (Unix `time`) |
| `get_intraday_prices` † | Intraday ticks (timestamp, price, volume) for recent sessions only. Use `get_price_history` for older dates |
| `get_options_chain` | Strikes, expiries, bid/ask, greeks (delta, gamma, theta, vega, rho, IV). Greeks may be null off-hours |
| `get_next_corporate_events` | Next ex-dividend and payment dates (AR and CEDEAR equities, ARS/USD bonds) |
| `get_caucion_rates` / `get_caucion_rate` | Caución rates for the next 3 business days / a given term in `days`. `caucion_type` ∈ `colocadora \| tomadora`, `currency` ∈ `ARS \| USD (MEP) \| USD_CCL` (colocadora only) |
| `get_caucion_guarantee_assets` † | Holdings accepted as collateral for a tomadora. Pass them unchanged as `guarantees` |
| `get_fixed_income_analytics` | Prices, TIR/TEM (decimals), duration, cash flows, calc inputs |
| `simulate_fixed_income_by_amount` / `simulate_fixed_income_by_nominals` | Projected nominals, cost, yields and payments (doesn't place an order) |
| `get_yield_curves` / `get_yield_curve` / `get_yield_curve_history` / `get_yield_curve_instruments` | Yield curves, their fits (refit every ~1 min during the session), history, and each bond's `residual` (positive = cheap vs the curve) |
| `simulate_yield_curve` | Refits a curve with hypothetical prices |
| `get_fci_funds` | Available mutual funds (FCI). Filter: `plazo_fijo_pesos`, `renta_fija_pesos`, `renta_fija_dolares`, `renta_mixta_pesos`, `renta_variable_pesos` |
| `get_order_status` | Order state, execution history and fees |
| `get_stop_loss_and_take_profit` | Configured SL/TP and price alarms, newest first |
| `get_ddjj` | Sworn statement (DDJJ) required for an operation (`asset`, `market`, `side`). Returns `required` and a `request_token` |
| `get_aum_evolution` † | AUM snapshots between two dates (`country` ∈ `ARG \| USA`). A `Partial` status means it's still backfilling, so call again later |
| `get_return_evolution` † | Time-weighted return (TWR) between two dates, net of fees, T-1 data. `currency` ∈ `ARS \| MEP`. Check `effective_from` |
| `get_access_mode` † | Current access mode |

**UI / charts (4).** These render interactive MCP Apps on hosts that support them. Other hosts get a text summary.

| Tool | Shows |
|------|-------|
| `show_portfolio_treemap` † | Portfolio weights (AR + US) as a treemap |
| `show_aum_evolution` † | AUM over the last 12 months with trading activity |
| `show_return_evolution` † | TWR over the last 12 months against benchmarks (SPY, QQQ, price only) |
| `show_yield_curve` † | A yield curve with its bonds. `highlight` marks tickers |

**Validation / pre-trade (4).** These send nothing to the market.
`validate_order`, `validate_caucion`, `validate_fci_subscription`, `validate_fci_redemption`.
They return estimated cost, fees, taxes, settlement details or cut-off times, plus `validation_id` *or* `confirmation_url`. If a DDJJ is needed they return `requires_ddjj=true`.

- `validate_order`: `type` ∈ `limit | market | stop | stop_limit | trailing_stop`. Requires `quantity` or `amount`. `limit_price` is required for limit orders.
- `validate_caucion`: a tomadora needs `guarantees` as reported by `get_caucion_guarantee_assets`, e.g. `[{"asset":"GGAL","market":"BCBA","quantity":100,"valuation":65}]`.
- `validate_fci_*`: FCI operations require accepting the fund rules (Reglamento) via the DDJJ flow, except in Confirm mode.

**Operational (8 + 1)**

| Tool | Effect |
|------|--------|
| `place_order` | Buy/sell order with the same arguments as validation, plus `validation_id`. Can be cancelled with `cancel_order` while still pending |
| `cancel_order` | Cancels a pending order by `order_id` (= `transaction_id` from `get_activities`) |
| `create_stop_loss_or_take_profit` | `type` ∈ `stop_loss \| take_profit \| alarm`. SL/TP sells `quantity` (the asset must be in the portfolio, market order by default). An alarm only notifies. `condition: "price"` uses `trigger_price` as the price. `condition: "percent"` uses it as a % from `reference_price`. Some accounts also support `settlement_term`, `limit`, `quantity_policy` and percent; SL/TP is BCBA only there. Example: `{asset:"GGAL", market:"BCBA", type:"take_profit", condition:"percent", trigger_price:12, reference_price:8355, quantity:10}` |
| `delete_stop_loss_or_take_profit` | Removes an SL/TP/alarm by `alert_id` |
| `place_caucion` | `colocadora` lends cash, `tomadora` borrows against collateral, at market rate with a minimum per term. Funds are locked until maturity |
| `subscribe_fci` / `redeem_fci` | Subscribes (`amount` in the fund's currency) to or redeems (`quantity` or `is_total`) a mutual fund (FCI) |
| `accept_ddjj` | Accepts a DDJJ using the `request_token` from `get_ddjj`. Returns the `ddjj_accept_token` for `validate_*`. **Only after the user has explicitly agreed.** It has legal effect |
| `update_access_mode` † | Returns a link where the user changes the access mode |

**DDJJ flow:** `validate_*` returns `requires_ddjj` → `get_ddjj` → show the link and ask the user → `accept_ddjj` → `validate_*` again with `ddjj_accept_token` → execute.

Tool descriptions mention `validate_multiple_orders` and `get_trigger_availability`, but this connection doesn't expose either one.

## Check: GGAL options chain (M0-B12, 2026-12-12)

`get_options_chain(symbol="GGAL")` works in the simulator and returns full data with greeks (checked live, read-only).

- Response: `{underlying, underlying_id, spot_price (4965.59), risk_free_rate (0.271), options[]}`. The unfiltered response is ~51k characters (156 options), so pass `expiration` (YYYY-MM-DD) to keep it small.
- 156 options over 2 expiries (2026-12-18 and 2027-02-19), strikes 2400 to 11100: 78 calls and 78 puts.
- Option fields: `symbol` (e.g. `GFGC5000DI`), `option_id`, `option_type` (`C` = call, `V` = put, not `P`), `strike_price`, `expiration` (datetime), `bid_price`, `ask_price`, `implied_volatility`, `theoretical_price`, `delta`, `gamma`, `theta`, `vega`, `rho`, `volume`, `variation`, `is_stale`.
- All 156 options had non-null delta and IV (greeks present), none stale, 139 with bid > 0. `volume` was 0 everywhere.
- Example ATM: `GFGC5000DI` call delta 0.51, bid/ask 225.3/229.8; `GFGV5000DI` put delta -0.53, bid/ask 103.0/105.1.
- Deep ITM calls show very high IV (e.g. 2.5 at strike 2400), so filter to strikes near spot for sane IV.

Implication: options insurance (protective puts) and M4-S1 are viable on simulator data. Price puts off `bid_price`/`ask_price` and use `delta`/`vega` from the chain, no need to compute greeks ourselves.

## FCI unit-price history (checked live, M0-B10)

`get_fci_funds` returns no yields (only `description`, `fciType`, `asset`, `market`, `currency`, `operable`). Unit-price history is available through `get_price_history` with `symbol=<asset>`, `market=BCBA`:

- Works for PRCPPEB (Premier Renta Corto Plazo En Pesos) and ADRDOLA (Adcap Ahorro Pesos Fondo De Dinero): one daily bar per business day, 2 Nov to 11 Dec 2026 (24 bars each, with some business days missing).
- `close` is the unit price (cuotaparte value). `open`, `high`, `low` and `volume` are always 0. PRCPPEB went 170.90 to 174.35 (about 2.0% in 39 days, steady about 0.05% per day); ADRDOLA 19.51 to 19.93 (about 2.1%).
- Returns can be derived as `close_t / close_0 - 1`, annualized from the date span. Bars carry `date` (YYYY-MM-DD) and `time` (Unix).
- Not universal: BAVPESA (FCI MABRA BAVSA PESOS PLUS) returned `{"bars":[]}` for the same range. Handle empty history per fund.
- ADRDOLA's ticker looks dollar-like but `get_fci_funds` lists it as ARS. Trust `currency` from the listing.
- `get_asset_info` works for FCIs (type "Fondo Común de Inversión", term T0, no USD/cable pairs).

Decision for M2-R1: yield for money-market FCIs can be computed from `get_price_history`, with a per-fund fallback when bars are empty. Only the `plazo_fijo_pesos` funds were checked.

## Caución history and minimums (M0-B11, checked live 2026-12-12)

- **No caución history.** There is no historical caución rate tool. `get_caucion_rates` / `get_caucion_rate` only return current rates. `get_activities` (queried 2026-01-01 to 2026-12-12) shows only today's account setup (deposits of AR$ 10,000,000 and US$ 10,000) and today's trades, with no cauciones. Any rate history has to be recorded by us over time.
- **Caución minimums** (`min_amount`, in the caución's currency): colocadora ARS 100,000 (1, 2, 3 and 7 days); colocadora USD (MEP) 100; tomadora ARS 1,000. Current rates: ARS colocadora about 20% (19.9 to 20.1), USD colocadora about 1%, ARS tomadora about 20 to 20.1%.
- `validate_caucion` enforces it: 100,000 ARS at 1 day returns `valid: true` with a `validation_id`; 99,999 returns `valid: false`, "El Monto mín. permitido para este plazo es: AR$100,000.00." So AR$ 100k is exactly the colocadora minimum.
- **Instrument minimums at AR$ 100,000** (`validate_order`, market order, t1, by `amount`): GGAL validates (one unit costs about 4,977, so the amount only needs to cover one unit; GGAL at AR$ 1,000 is rejected with "El monto no alcanza para comprar una unidad a 4976.73"). Bonds/letras (S29E7, AL30) return `requires_ddjj`, so they need the DDJJ flow before they validate. No other per-instrument minimum showed up.
