# Playbook: Qué le pasa a mi cartera si se repite <crisis>

> Pegá este playbook en Claude con el conector de IOL activo. Reemplazá `<crisis>` por un evento (por ejemplo "las PASO 2019") o pegá un titular de hoy.
> Es el flujo del Stress test de HackIOL, a alto nivel.

## Pedido

> ¿Qué le pasa a mi cartera si se repite <crisis>?

## Pasos con el conector de IOL

1. `get_portfolio` con `{"country":"argentina","currency":"ARS"}` (y `estados_Unidos` si hay CEDEARs o activos de EE.UU.): posiciones, valuación y peso de cada una.
2. Identificá la crisis: fecha de inicio y de fin de la ventana (por ejemplo, PASO 2019: 9 al 15 de agosto de 2019). Si es un titular, elegí la crisis histórica más parecida y explicá por qué.
3. `get_price_history` de cada activo de la cartera en esa ventana: variación de precio entre el cierre previo y el peor cierre.
4. Si un activo no existía en esa fecha, usá uno comparable (mismo sector o tipo) y aclaralo.

## Regla de decisión

- Impacto por posición = valuación de hoy × variación del activo en la ventana.
- Impacto total = suma de las posiciones, en pesos y en % de la cartera.
- Mostrá las tres posiciones que más pierden y las que amortiguan (efectivo, dólar, bonos cortos).
- Cerrá con lo que podría reducir el golpe, sin recomendar una operación puntual.

## Si el usuario quiere cubrirse

- Cualquier orden pasa primero por `validate_order` (o el `validate_*` que corresponda) y se ejecuta solo con su confirmación.
- Si aparece `requires_ddjj`: `get_ddjj`, mostrá el link y preguntá. Nunca `accept_ddjj` sin el sí explícito del usuario.

## Recaudos

- El pasado no predice el futuro: es un ejercicio de escenarios.
- Siempre `validate_*` antes de ejecutar.
- Nunca `accept_ddjj` sin el sí explícito del usuario.
- No es asesoramiento financiero.
