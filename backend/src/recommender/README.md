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
- Comisiones: MEP y LECAP usan la misma estimación por punta, `ORDER_FEE_RATE` (0,5%) en `options/fees.ts`. La caución queda en $0 porque `validate_caucion` no informa comisiones.

## Dónde va cada cosa

| Archivo | Qué hace |
|---------|----------|
| `index.ts` | Orquesta: parse → arma cada opción → ranker → `RecommendResponse`. Abre la traza. |
| `parse.ts` | Texto → `{ amount: Money; termDays: number; goal?: string }`. El parser del mock está en `src/mocks/mock-api.ts` (`parseIntent`) como punto de partida. |
| `options/<instrumento>.ts` | Una opción por archivo (`caucion.ts`, `lecap.ts`, `mep.ts`…). Cada uno exporta una función que recibe el intent y el `McpClient` y devuelve una `Option` o `null` si no aplica. |
| `ranker.ts` | Ordena las opciones según el perfil (`conservador`, `moderado`, `agresivo`). |

Así cada opción es un archivo aparte y varias personas trabajan en paralelo sin pisarse.

## Reglas

- **Todo recibe un `McpClient`** (`src/mcp/types.ts`), nunca lo crea. Con `MCP_MODE=fixture` las tools responden desde `backend/fixtures/mcp/<tool>.json`; si falta un fixture, el error dice qué archivo crear. Para probar, guardá ahí la respuesta real de la tool.
- **Trazas:** `startTrace("recommend")` de `src/traces/store.ts` da el `traceId` que va en la respuesta y en cada `Option`. Agregá pasos con `addStep(traceId, "data" | "reasoning" | "alternatives" | "decision", resumen, detalle?)`. El frontend los muestra con `GET /traces/:id`.
- El Recomendador solo lee: nunca llama a `place_*` ni a `accept_ddjj`. Ejecutar es de `routes/execute.ts`.
