# Product

**Working name:** Tesorería IOL

**One line:** tell it what you have and what worries you. It predicts what could happen, recommends where to put your money, and invests it for you safely.

The product has three modules that form one pipeline:

```
Predictor ──context──▶ Recomendador ──plan──▶ Auto inversor
"what could happen?"   "where do I put it?"    "do it for me"
```

## 1. Predictor

**Value:** any headline, real or hypothetical, becomes its impact on your money in seconds.

- **Input:** a headline or a scenario in plain language ("el BCRA levanta el cepo", "the dollar jumps 30%").
- **How:** it classifies the event and finds the closest past Argentine crisis (PASO 2019, the 2018 and 2023 devaluations…). It measures what each asset type really did in that window, then applies those shocks to the user's portfolio or to the options being compared.
- **Output:** expected impact per position and in total, the historical analog it used, and a market-implied view where available (options IV, yield curve).
- **Rule:** shocks come from real price history. If there's no precedent, it says so and labels the numbers as generic.
- **IOL tools:** `get_price_history`, `get_asset_info`, `get_options_chain`, `get_yield_curve*`, `simulate_yield_curve`, `get_portfolio`.

## 2. Recomendador

**Value:** for a given amount, term and goal, it tells you which option leaves you the most money, net of everything, and why.

- **Input:** an intent in plain language ("tengo $1.000.000 para 30 días", "quiero pasar pesos a dólares"), plus the Predictor's risk context when there is one.
- **How:** it compares caución, money-market and other FCIs, bills and bonds, and the implied dollar rates (MEP/CCL). It computes the **real net**: fees, taxes, settlement term, liquidity and risk.
- **Output:** a ranked list of options, each with its net result, its risks and a plain-language explanation, ready to execute.
- **IOL tools:** `get_caucion_rates`/`get_caucion_rate`, `get_fci_funds`, `get_fixed_income_analytics`, `simulate_fixed_income_by_amount`, `get_asset_quote`, `get_asset_info` (MEP/CCL pairs), `get_balance`, `validate_*` (real costs).

## 3. Auto inversor

**Value:** it executes the plan for you, and nothing runs without being validated, explained and recorded.

- **Input:** the chosen recommendation, or standing rules the user defines ("keep idle cash in caución", "if the Predictor flags a devaluation risk, move 30% to MEP").
- **How:** every action goes **validate → show cost and risk → confirm → execute → log**. It respects the IOL access mode, and in Confirm mode it hands the user the one-time link.
- **Output:** executed operations, each with its full decision trace (see [Decision traceability](#decision-traceability)).
- **IOL tools:** `validate_order`/`place_order`, `validate_caucion`/`place_caucion`, `validate_fci_subscription`/`subscribe_fci`, `create_stop_loss_or_take_profit`, `get_order_status`, `get_activities`.

## Decision traceability

Every prediction, recommendation and execution leaves a **decision trace** that the user can open and follow step by step. Nothing is a black box.

Each trace records:

1. **Trigger:** what started it (the user's request, a headline, a rule) and when.
2. **Data:** every IOL tool call it made, with its inputs, the values it used and a timestamp.
3. **Reasoning:** the steps taken, in plain language. For example: "classified as devaluation → closest analog PASO 2019 → banks −47% in that window".
4. **Alternatives:** every option it considered, its numbers, and why each was ranked where it is or discarded.
5. **Decision:** what it chose and why.
6. **Validation:** the `validate_*` result, with costs, fees and taxes.
7. **Confirmation:** who confirmed, how (in the app or via a one-time link) and when.
8. **Outcome:** what was executed, the order ID, and its status from `get_order_status`.

A Predictor trace ends at step 5. A Recomendador trace ends at step 6. Only the Auto inversor reaches steps 7 and 8. When modules chain, their traces link to each other, so you can follow a decision from the headline to the executed order.

## Principles

- **Real numbers only.** Prices, rates and costs come from IOL, never invented by the AI.
- **Explain everything.** Every prediction and recommendation says why in plain Spanish, and its full decision trace is one click away.
- **Safety first.** Always validate before executing, never accept a DDJJ without the user's explicit yes, and everything is logged.
- **Shareable playbooks.** Flows can be exported as Claude playbooks (IOL wants to discover and share use cases).

## Optional modules

These get added if the core is solid:

- stop-loss/take-profit guardian
- collections calendar (coupons, dividends, maturities)
- options insurance
