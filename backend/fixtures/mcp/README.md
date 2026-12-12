# Fixtures del MCP

Respuestas guardadas de las tools del MCP de IOL. `FixtureMcpClient` (`MCP_MODE=fixture`) las lee en lugar de llamar al simulador.

- `<tool>.json`: respuesta para cualquier combinación de argumentos.
- `<tool>__<argsKey>.json`: respuesta para esos argumentos; tiene prioridad. `argsKey` son los argumentos `clave=valor` ordenados por clave y unidos con `__` (ver `argsKey()` en `src/mcp/fixture-client.ts`). Ejemplo: `get_asset_quote__market=BCBA__symbol=AL30.json`.

Guardá la respuesta tal cual la devuelve la tool, con su envoltorio (`{"result": ...}` si viene así). Solo tools de lectura: nunca grabes fixtures llamando a `place_*` ni a `accept_ddjj`.

| Archivo | Tool | Origen |
|---------|------|--------|
| `get_caucion_rates.json` | `get_caucion_rates` (ARS, colocadora) | Simulador, 12/12/2026 |
| `get_asset_quote__market=BCBA__symbol=AL30__term=t1.json` | `get_asset_quote` (AL30, BCBA, t1) | Simulador, 12/12/2026 14:49 |
| `get_asset_quote__market=BCBA__symbol=AL30D__term=t1.json` | `get_asset_quote` (AL30D, BCBA, t1) | Simulador, 12/12/2026 14:49 |
| `validate_order.json` | `validate_order` (compra AL30 a mercado por $1.000.000, t1): `requires_ddjj`. AL30D y S29E7 devolvieron lo mismo | Simulador, 12/12/2026 |
