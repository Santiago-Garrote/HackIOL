# Fixtures del MCP

Respuestas guardadas de las tools del MCP de IOL. `FixtureMcpClient` (`MCP_MODE=fixture`) las lee en lugar de llamar al simulador.

- `<tool>.json`: respuesta para cualquier combinación de argumentos.
- `<tool>__<argsKey>.json`: respuesta para esos argumentos; tiene prioridad. `argsKey` son los argumentos `clave=valor` ordenados por clave y unidos con `__` (ver `argsKey()` en `src/mcp/fixture-client.ts`). Ejemplo: `get_asset_quote__market=BCBA__symbol=AL30.json`.

Guardá la respuesta tal cual la devuelve la tool, con su envoltorio (`{"result": ...}` si viene así). Solo tools de lectura: nunca grabes fixtures llamando a `place_*` ni a `accept_ddjj`.

| Archivo | Tool | Origen |
|---------|------|--------|
| `get_caucion_rates.json` | `get_caucion_rates` (ARS, colocadora) | Simulador, 12/12/2026 |
| `get_yield_curve__curve_id=ars-fija-soberana.json` | `get_yield_curve` (Pesos · tasa fija · soberana: LECAP y BONCAP) | Simulador, 12/12/2026 14:49 |
| `simulate_fixed_income_by_amount__amount=1000000__currency=ARS__ticker=T15E7.json` | `simulate_fixed_income_by_amount` (T15E7, $1.000.000) | Simulador, 12/12/2026 |
| `simulate_fixed_income_by_amount__amount=500000__currency=ARS__ticker=S16F7.json` | `simulate_fixed_income_by_amount` (S16F7, $500.000) | Simulador, 12/12/2026 |
| `validate_order__amount=1000000__asset=T15E7__market=BCBA__settlement_term=t1__side=buy__type=market.json` | `validate_order` (compra T15E7 a mercado): pide DDJJ, sin costo | Simulador, 12/12/2026 |
| `validate_order__amount=500000__asset=S16F7__market=BCBA__settlement_term=t1__side=buy__type=market.json` | `validate_order` (compra S16F7 a mercado): pide DDJJ, sin costo | Simulador, 12/12/2026 |
