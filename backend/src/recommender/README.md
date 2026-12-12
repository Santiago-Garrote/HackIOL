# Recomendador

Del texto del usuario ("Tengo $1.000.000 para 30 días") a una lista rankeada de `Option` (ver `src/contracts.ts`).

## El punto de entrada

`POST /recommend` (`src/routes/recommend.ts`) valida el body y llama a una sola función:

```ts
// src/recommender/index.ts
export async function recommend(req: RecommendRequest, mcp: McpClient): Promise<RecommendResponse>
```

Hace `parseIntent` → caución, LECAP y MEP en paralelo → `rankOptions`, con `getMepRate` para el `mep` de la respuesta.

- Si el texto no alcanza, tira `HttpError(422, repregunta)`: la ruta responde `422 { error: "¿Para cuántos días?…" }` y el frontend muestra el texto.
- Una opción que falla o devuelve `null` no rompe la respuesta; si no queda ninguna, `options: []` con el `traceId`.
- Si IOL no da el dólar MEP, se descarta la opción MEP y `mep` vale 0.
- Comisiones (`options/fees.ts`): por cada punta, la que informa IOL al validar esa orden (`validate_*`); si no, la tasa que IOL cobró en las últimas órdenes ejecutadas de la cuenta (`loadFeeRate`); si tampoco hay, queda sin informar ("IOL la informa al validar"), no se resta y la opción lo dice en un riesgo que empieza con `FEE_UNKNOWN_PREFIX`. Nunca hay una tasa fija.
- Instrumentos (`market-discovery.ts`): las curvas salen de `get_yield_curves`, el par MEP/CCL (y el bono en dólares) es el soberano más operado hoy según `get_asset_quote`, y los FCI money market salen de todo el listado de `get_fci_funds`. Cada elección queda en la traza con su motivo.

## Dónde va cada cosa

| Archivo | Qué hace |
|---------|----------|
| `index.ts` | Orquesta: parse → arma cada opción → ranker → `RecommendResponse`. Abre la traza. |
| `parse.ts` | Texto → `{ amount: Money; termDays: number; goal?: string }`. El parser del mock está en `src/mocks/mock-api.ts` (`parseIntent`) como punto de partida. |
| `options/<instrumento>.ts` | Una opción por archivo (`caucion.ts`, `lecap.ts`, `mep.ts`…). Cada uno exporta una función que recibe el intent y el `McpClient` y devuelve una `Option` o `null` si no aplica. |
| `ranker.ts` | Ordena las opciones según el perfil (`conservador`, `moderado`, `agresivo`). |

Así cada opción es un archivo aparte y varias personas trabajan en paralelo sin pisarse.

## Reglas

- **Todo recibe un `McpClient`** (`src/mcp/types.ts`), nunca lo crea. En producción es el MCP real de IOL; los tests pasan un `fakeMcp` (`test/helpers/fake-mcp.ts`).
- **Trazas:** `startTrace("recommend")` de `src/traces/store.ts` da el `traceId` que va en la respuesta y en cada `Option`. Agregá pasos con `addStep(traceId, "data" | "reasoning" | "alternatives" | "decision", resumen, detalle?)`. El frontend los muestra con `GET /traces/:id`.
- El Recomendador solo lee: nunca llama a `place_*` ni a `accept_ddjj`. Ejecutar es de `routes/execute.ts`.
