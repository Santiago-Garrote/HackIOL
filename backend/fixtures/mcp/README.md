# Fixtures del MCP

Respuestas guardadas de las tools del MCP de IOL. `FixtureMcpClient` (`MCP_MODE=fixture`) las lee en lugar de llamar al simulador.

- `<tool>.json`: respuesta para cualquier combinación de argumentos.
- `<tool>__<argsKey>.json`: respuesta para esos argumentos; tiene prioridad. `argsKey` son los argumentos `clave=valor` ordenados por clave y unidos con `__` (ver `argsKey()` en `src/mcp/fixture-client.ts`). Ejemplo: `get_asset_quote__market=BCBA__symbol=AL30.json`.

Guardá la respuesta tal cual la devuelve la tool, con su envoltorio (`{"result": ...}` si viene así). Para grabar una respuesta viva: `npm run record-fixture -- <tool> ['<args json>']` (necesita `npm run login`; solo acepta `get_*`/`simulate_*`). Solo tools de lectura: nunca grabes fixtures llamando a `place_*` ni a `accept_ddjj`.

| Archivo | Tool | Origen |
|---------|------|--------|
| `get_caucion_rates.json` | `get_caucion_rates` (ARS, colocadora) | Simulador, 12/12/2026 |
| `get_yield_curve__curve_id=ars-fija-soberana.json` | `get_yield_curve` (Pesos · tasa fija · soberana: LECAP y BONCAP) | Simulador, 12/12/2026 14:49 |
| `simulate_fixed_income_by_amount__amount=1000000__currency=ARS__ticker=T15E7.json` | `simulate_fixed_income_by_amount` (T15E7, $1.000.000) | Simulador, 12/12/2026 |
| `simulate_fixed_income_by_amount__amount=500000__currency=ARS__ticker=S16F7.json` | `simulate_fixed_income_by_amount` (S16F7, $500.000) | Simulador, 12/12/2026 |
| `validate_order__amount=1000000__asset=T15E7__market=BCBA__settlement_term=t1__side=buy__type=market.json` | `validate_order` (compra T15E7 a mercado): pide DDJJ, sin costo | Simulador, 12/12/2026 |
| `validate_order__amount=500000__asset=S16F7__market=BCBA__settlement_term=t1__side=buy__type=market.json` | `validate_order` (compra S16F7 a mercado): pide DDJJ, sin costo | Simulador, 12/12/2026 |
| `get_asset_quote__market=BCBA__symbol=AL30__term=t1.json` | `get_asset_quote` (AL30, BCBA, t1) | Simulador, 12/12/2026 14:49 |
| `get_asset_quote__market=BCBA__symbol=AL30D__term=t1.json` | `get_asset_quote` (AL30D, BCBA, t1) | Simulador, 12/12/2026 14:49 |
| `validate_order.json` | `validate_order` (compra AL30 a mercado por $1.000.000, t1): `requires_ddjj`. AL30D y S29E7 devolvieron lo mismo | Simulador, 12/12/2026 |
| `get_caucion_rate__caucion_type=colocadora__currency=ARS__days=<N>.json` (N = 1, 7, 14, 30, 60) | `get_caucion_rate` (ARS, colocadora, N días) | Simulador, 12/12/2026 |
| `get_caucion_rate__caucion_type=colocadora__currency=ARS__days=180.json` | `get_caucion_rate` a 180 días: `{"error": "No term available…"}` | Simulador, 12/12/2026 |
| `validate_caucion__amount=1000000__caucion_type=colocadora__currency=ARS__days=<N>.json` (N = 1, 30) | `validate_caucion` ($1.000.000, ARS, colocadora). Solo trae `valid` y `validation_id`: **no informa comisiones** | Simulador, 12/12/2026 |
| `validate_caucion.json` | `validate_caucion` para cualquier monto y plazo (copia de la de 30 días) | Simulador, 12/12/2026 |
| `get_balance.json` | `get_balance` | Simulador, 12/12/2026 |
| `get_price_history__from_date=<desde>__market=BCBA__symbol=<S>__to_date=<hasta>.json` | `get_price_history` en la ventana de cada crisis de `src/stress/crises.ts`: cartera (GGAL, BMA, YPFD, PAMP, AL30), proxies (AY24) y pares del dólar implícito (AL30/AL30D o AY24/AY24D). Antes de 2020 AL30 devuelve `{"bars":[]}` y el motor usa AY24; en cepo-2015 YPFD trae cierres en 0 y se usa PAMP. `test/stress-crises-fixtures.test.ts` verifica todas las crisis | Simulador, 12/12/2026 |
| `get_asset_quote__market=BCBA__symbol=<S>__term=t1.json` (S = GGAL, BMA, YPFD, PAMP) | `get_asset_quote` de las acciones de la cartera, para `GET /quotes` (Guardián). **Construidas a mano** con la forma de la de AL30 (precio = `unit_price` de `get_portfolio.json`): el MCP no estaba autenticado al armarlas. Regrabar con `npm run record-fixture` | Construida, 12/12/2026 |
| `get_stop_loss_and_take_profit.json` | `get_stop_loss_and_take_profit`, para `GET /modules/guards`. **Construida a mano** con los campos de `create_stop_loss_or_take_profit` (docs/info/mcp.md) más `id` y `enabled`; el parser de la ruta tolera otros nombres. Regrabar con `npm run record-fixture -- get_stop_loss_and_take_profit` | Construida, 12/12/2026 |

## Demo (regrabado el 12/12/2026 ~15:25 ART)

La demo corre con `MCP_MODE=fixture` porque el simulador cierra a las 17:00. `scripts/record-demo.ts` corrió en vivo los pedidos de `src/recommender/demo-requests.ts` y regrabó acá todo lo que usan. Los pedidos son "Tengo $1.000.000 para 30 días", "Tengo 500 mil para 60 días" y "Tengo 2 millones para 30 días", todos con perfil moderado. Las respuestas del Recomendador quedaron en `fixtures/demo/<slug>.json`.

Esa corrida pisó las cotizaciones de AL30 y AL30D, la curva, las tasas de caución a 30 y 60 días y las simulaciones y validaciones de T15E7 y S16F7 de la tabla de arriba. También sumó las de $2.000.000 y las de `validate_order` de AL30 por monto.

`test/recommender/demo-fixtures.test.ts` verifica que el modo fixture devuelva las mismas opciones que en vivo. Los tests de cada opción usan la copia congelada de las 14:49 en `test/fixtures/mcp/`.

Para regrabar, con el simulador abierto:

```
MCP_TOKEN_FILE=<token> npx tsx scripts/record-demo.ts
```

### #81: bonos y CCL (grabado el 12/12/2026 ~15:48 ART)

`record-demo.ts` volvió a grabar todo lo de la demo y sumó lo que usan las opciones nuevas: la curva CER (`get_yield_curve__curve_id=ars-cer-soberana.json`), las simulaciones de X29E7 (bono en pesos) y AL30D (bono en dólares) para los tres montos, y las cotizaciones de GD30 y GD30C (dólar CCL).

## Ejecución (escritos a mano, no grabados)

Para que `/execute/*` funcione en `MCP_MODE=fixture` sin operar en IOL. Tienen la forma de `docs/info/mcp.md`; nunca se grabaron llamando a tools que operan.

| Archivo | Tool | Qué simula |
|---------|------|------------|
| `get_ddjj.json` | `get_ddjj` | DDJJ requerida, con `request_token` |
| `accept_ddjj.json` | `accept_ddjj` | Token `fixture-ddjj-accepted` |
| `validate_order__…__ddjj_accept_token=fixture-ddjj-accepted__….json` | `validate_order` | La misma orden ya con la DDJJ aceptada: `valid` + `validation_id` |
| `validate_fci_subscription.json` | `validate_fci_subscription` | Suscripción válida |
| `place_order.json`, `place_caucion.json`, `subscribe_fci.json` | `place_*` / `subscribe_fci` | Número de orden y estado |
| `get_order_status.json` | `get_order_status` | Orden terminada |
