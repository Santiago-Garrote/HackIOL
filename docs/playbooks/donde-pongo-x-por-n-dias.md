# Playbook: Dónde pongo $X por N días

> Pegá este playbook en Claude con el conector de IOL activo. Reemplazá `$X`, `N` y el perfil por los tuyos.
> Es el mismo flujo que corre el Recomendador de HackIOL; podés bajar el de una recomendación concreta con `GET /traces/:id/playbook`.

## Pedido

> Tengo $X en pesos para N días. Mi perfil es conservador / moderado / agresivo. ¿Dónde los pongo?

## Pasos con el conector de IOL

1. `get_balance`: confirmá cuánto efectivo en pesos hay disponible.
2. `get_caucion_rate` con `{"currency":"ARS","days":N}`: tasa (TNA) de la caución colocadora a ese plazo.
3. `validate_caucion` con el monto y el plazo: comisiones reales y mínimo (hoy AR$ 100.000). Si `valid` es `false`, descartá la caución y decí por qué.
4. `get_yield_curve` (curva de LECAPs/BONCAPs): elegí la letra que vence más cerca de N días.
5. `simulate_fixed_income_by_amount` con esa letra y `$X`: lo que cobrás al vencimiento.
6. `get_fci_funds` y `get_price_history` del fondo: rendimiento reciente de un FCI money market.
7. Dólar MEP (`get_asset_quote` de AL30 y AL30D): para mostrar el resultado también en dólares.

## Regla de decisión

- Compará todas las opciones por **resultado neto en pesos** al cabo de N días, después de comisiones.
- Filtrá por perfil: conservador solo riesgo bajo (caución, money market, LECAP); moderado y agresivo pueden sumar opciones de más riesgo.
- Ordená por neto y explicá en una línea por qué gana la primera.
- Mostrá cada opción descartada y el motivo (monto bajo el mínimo, ninguna letra cerca del plazo, IOL no respondió).

## Si el usuario quiere ejecutar

1. Llamá al `validate_*` que corresponde (`validate_caucion`, `validate_order`, `validate_fci_subscription`) y mostrá costo y comisiones.
2. Si responde `requires_ddjj`: `get_ddjj`, mostrá el link y **preguntá**. Solo con un sí explícito, `accept_ddjj` y volvé a validar.
3. Si devuelve `confirmation_url`, compartí el link y no ejecutes. Si devuelve `validation_id`, ejecutá solo después de que el usuario confirme.

## Recaudos

- Siempre `validate_*` antes de ejecutar una orden, caución o FCI.
- Nunca `accept_ddjj` sin el sí explícito del usuario.
- No es asesoramiento financiero.
