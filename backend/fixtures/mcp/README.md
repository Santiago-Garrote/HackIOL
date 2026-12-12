# Fixtures del MCP

Respuestas guardadas de las tools del MCP de IOL. `FixtureMcpClient` (`MCP_MODE=fixture`) las lee en lugar de llamar al simulador.

- `<tool>.json`: respuesta para cualquier combinación de argumentos.
- `<tool>__<argsKey>.json`: respuesta para esos argumentos; tiene prioridad. `argsKey` son los argumentos `clave=valor` ordenados por clave y unidos con `__` (ver `argsKey()` en `src/mcp/fixture-client.ts`). Ejemplo: `get_asset_quote__market=BCBA__symbol=AL30.json`.

Guardá la respuesta tal cual la devuelve la tool, con su envoltorio (`{"result": ...}` si viene así). Solo tools de lectura: nunca grabes fixtures llamando a `place_*` ni a `accept_ddjj`.

| Archivo | Tool | Origen |
|---------|------|--------|
| `get_caucion_rates.json` | `get_caucion_rates` (ARS, colocadora) | Simulador, 12/12/2026 |
| `get_caucion_rate__caucion_type=colocadora__currency=ARS__days=<N>.json` (N = 1, 7, 14, 30, 60) | `get_caucion_rate` (ARS, colocadora, N días) | Simulador, 12/12/2026 |
| `get_caucion_rate__caucion_type=colocadora__currency=ARS__days=180.json` | `get_caucion_rate` a 180 días: `{"error": "No term available…"}` | Simulador, 12/12/2026 |
| `validate_caucion__amount=1000000__caucion_type=colocadora__currency=ARS__days=<N>.json` (N = 1, 30) | `validate_caucion` ($1.000.000, ARS, colocadora). Solo trae `valid` y `validation_id`: **no informa comisiones** | Simulador, 12/12/2026 |
| `validate_caucion.json` | `validate_caucion` para cualquier monto y plazo (copia de la de 30 días) | Simulador, 12/12/2026 |
