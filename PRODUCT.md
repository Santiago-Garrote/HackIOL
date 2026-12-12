# Product

**Working name:** Tesorería IOL (to be decided as a team)

**One line:** tell it how much you have, when you need it and what worries you. It shows you what happened in similar situations, proposes where to put your money according to your profile, and executes it with your confirmation.

The product has three modules that form one pipeline. The Recomendador also works on its own, so a recommendation still comes out if the Stress test fails.

```
Stress test ──context──▶ Recomendador ──plan──▶ Auto inversor
"what if it happens?"    "where do I put it?"    "do it, with my OK"
```

## Architecture

- **Web app:** a frontend plus a backend, each shipped as a Podman image. Everything runs on Azure Container Apps (the team's Azure for Students subscription), and all infrastructure is managed through Terraform (`azurerm` provider). Containers can restart at any time, so the IOL token and the traces live in Azure storage, not on the container's disk or in memory.
- **The backend talks to the IOL MCP, not the REST API.** The REST API has no caución, no `validate_*` and no stop-loss/take-profit. The backend logs in to the MCP with OAuth once and stores the token.
- **Test this first.** If the backend can't reach the MCP, the fallback is to demo the flows inside Claude with the IOL connector.

## 1. Stress test

**Value:** any headline, real or hypothetical, becomes "this is what would happen to your money if it repeats", in seconds.

- **Input:** a headline or a scenario in plain language ("el BCRA levanta el cepo", "the dollar jumps 30%"). It has its own input, separate from the Recomendador's.
- **How:**
  - A **fixed catalog of about 6 dated crises**: the 2015 exit from the currency controls, the 2018 run, PASO 2019, the 2021 midterms, the 2023 elections, and others.
  - The AI **only classifies** the headline against the catalog. The numbers come from `get_price_history` over each crisis window.
  - Assets that didn't exist at the time (AL30 was issued in 2020, many CEDEARs too) use an **asset-class proxy**: USD bond, bank, energy, CEDEAR, peso.
  - The shocks are applied to the user's portfolio, or to the options the Recomendador is comparing.
- **Output:** "impact if PASO 2019 repeats", per position and in total. It's a scenario, not an expectation. Later, a market-implied view (options IV, yield curve).
- **Rule:** if no crisis in the catalog matches, it says so and labels the numbers as generic.
- **Demo data:** the simulator account is funded (ARS 10M, USD 10k) but has no positions. We buy a realistic seed portfolio early (GGAL, BMA, YPF, PAMP, AL30 and a LECAP), validating each order first. It also tests the order flow.
- **IOL tools:** `get_price_history`, `get_asset_info`, `get_portfolio`. Later: `get_options_chain`, `get_yield_curve*`, `simulate_yield_curve`.

## 2. Recomendador

**Value:** for a given amount, term and goal, it tells you which option leaves you the most money, net of everything, and why.

- **Input:** an intent in plain language ("tengo $1.000.000 para 30 días", "quiero pasar pesos a dólares"), plus the Stress test's risk context when there is one.
- **How:** it compares the options in order of priority:
  1. caución, a LECAP or bond, and MEP
  2. money-market FCIs. `get_fci_funds` returns no yields, so the yield is derived from the fund's unit-price history. If there is none, FCIs stay out of the ranking
  3. other FCIs, bills, bonds and CCL

  It computes the **real net**, easy parts first: fees from `validate_*` (shown as "antes de impuestos"), then settlement term, liquidity and risk, then taxes.
- **Output:** options **grouped by profile** (conservador / moderado / agresivo), each with its net result, its risks, what happened to it in the historical analog, and a plain-language explanation, ready to execute.
- **Check early:** there may be no historical caución rates or FCI unit prices for past crises. If not, the app shows an explicit assumption on screen. Also check each instrument's minimum at small amounts with `validate_*`. Caución has a $100k minimum.
- **IOL tools:** `get_caucion_rates`/`get_caucion_rate`, `get_fci_funds`, `get_fixed_income_analytics`, `simulate_fixed_income_by_amount`, `get_asset_quote`, `get_asset_info` (MEP/CCL pairs), `get_balance`, `validate_*` (real costs).

## 3. Auto inversor

**Value:** it executes the plan for you, and nothing runs without being validated, explained and recorded.

- **Input:** first, the chosen recommendation with one button. Later, standing rules the user defines ("keep idle cash in caución", "if the Stress test flags a devaluation risk, move 30% to MEP").
- **Profile:** the profile the user picked is first given to the AI as an instruction, so it doesn't even propose anything against it. Later it is also enforced in code: an allow-list of instrument types per profile, checked before any `validate_*` call (conservador: caución, LECAP, USD bonds and MEP · moderado: the same plus peso bonds · agresivo: everything, options only to buy protective puts). A blocked order is explained ("Bloqueado: tu perfil no permite acciones. Pediste conservador.") and logged in the trace.
- **How:** every action goes **validate → show cost and risk → confirm → execute → log**. It respects the IOL access mode, and in Confirm mode it hands the user the one-time link.
- **Output:** executed operations, each with its full decision trace (see [Decision traceability](#decision-traceability)).
- **IOL tools:** `validate_order`/`place_order`, `validate_caucion`/`place_caucion`, `validate_fci_subscription`/`subscribe_fci`, `create_stop_loss_or_take_profit`, `get_order_status`, `get_activities`.

## Decision traceability

Every prediction, recommendation and execution leaves a **decision trace** that the user can open and follow step by step, shown as a timeline. Nothing is a black box.

Each trace records:

1. **Trigger:** what started it (the user's request, a headline, a rule) and when.
2. **Data:** every IOL tool call it made, with its inputs, the values it used and a timestamp.
3. **Reasoning:** the steps taken, in plain language. For example: "classified as devaluation → closest analog PASO 2019 → banks −47% in that window".
4. **Alternatives:** every option it considered, its numbers, and why each was ranked where it is or discarded.
5. **Decision:** what it chose and why.
6. **Validation:** the profile policy check (once it is in code), then the `validate_*` result, with costs, fees and taxes.
7. **Confirmation:** who confirmed, how (in the app or via a one-time link) and when.
8. **Outcome:** what was executed, the order ID, and its status from `get_order_status`.

A Stress test trace ends at step 5. A Recomendador trace ends at step 6. Only the Auto inversor reaches steps 7 and 8. When modules chain, their traces link to each other, so you can follow a decision from the headline to the executed order.

Build order: Trigger, Data, Decision, Validation and Outcome first; then Reasoning, Alternatives and Confirmation.

## Principles

- **Real numbers only.** Prices, rates and costs come from IOL, never invented by the AI.
- **Show, don't predict.** It shows what happened in similar situations and proposes options. It never promises returns or sounds like financial advice.
- **Not financial advice.** The app shows "No es asesoramiento financiero" next to recommendations and the execute button.
- **Explain everything.** Every scenario and recommendation says why in plain Spanish, and its full decision trace is one click away.
- **Safety first.** Always validate before executing, never accept a DDJJ without the user's explicit yes, and everything is logged.
- **Shareable playbooks.** Flows can be exported as Claude playbooks (IOL wants to discover and share use cases).

## Build plan

Nothing is cut. We build in order of value, and we demo whatever we reach. First we build a shared base together (M0). Then each dev owns one track, ships a working MVP first, and adds milestones toward the end goal. A Delivery epic (README, code-freeze checklist, pitch) runs in parallel from M1. Every story is a GitHub issue, grouped by milestone and epic.

| | Track 1: Recomendador + backend (@EliseoAlanis) | Track 2: Stress test (@Santiago-Garrote) | Track 3: Auto inversor + app (@Santino2005) |
|---|---|---|---|
| **M0 (all three, together)** | Backend MCP client (OAuth once, stored token) | Empty app (frontend + backend Podman images) deployed to Azure Container Apps with one Terraform file and one command (`nix run .#deploy`) | Shared trace format |
| **M1 (MVP)** | Compares caución, a LECAP or bond, and MEP for an amount and term, net of fees ("antes de impuestos") | Crisis catalog plus price-history shocks applied to the compared options | Frontend with both inputs. Profile picker, given to the AI as an instruction. One-button execute: validate → confirm → execute |
| **M2** | Money-market FCIs (yield from unit-price history). Options grouped by profile | Shocks on the real portfolio (seed positions). Asset-class proxies | Profile policy in code (allow-list checked before `validate_*`). Trace timeline (Trigger, Data, Decision, Validation, Outcome) |
| **M3** | Taxes in the net. Bills, other bonds, CCL | Feeds risk context into the Recomendador | Full trace (Reasoning, Alternatives, Confirmation) |
| **M4** | Shareable playbooks | Market-implied view (options IV, yield curve) | Deploy button. Standing rules, then optional modules |

## First-hour checks

- **Today is Saturday.** Checked at 13:09: the simulator is quoting and has full order books. Confirm with a mentor that it stays open for the 17:30 demo.
- **Backend → MCP.** Test the OAuth login and stored token.
- **Seed positions.** Buy the seed portfolio (the account is already funded).
- **Options chain.** `get_options_chain` for GGAL may come back empty or without greeks.

## Optional modules

These get added if the core is solid:

- stop-loss/take-profit guardian
- collections calendar (coupons, dividends, maturities)
- options insurance. It depends on GGAL's options chain having data. If it's empty, the hedge uses a USD bond plus a stop-loss.
