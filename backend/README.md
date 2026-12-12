# Backend HackIOL

API en TypeScript con [Hono](https://hono.dev) sobre Node 22. Sirve al frontend (`frontend/`) las rutas de `frontend/src/lib/api/http.ts`.

## Correrlo

El backend usa siempre el MCP real de IOL; no hay modo de datos grabados ni fallback. Antes de arrancar hace falta el token:

```sh
cd backend
npm ci
npm run login      # una vez: abre el consentimiento de IOL; alguien del equipo se loguea con la cuenta del simulador
npm run smoke      # opcional: proceso nuevo, llama get_balance sin volver a loguearse
npm run dev        # http://localhost:8000/health → { "ok": true }; GET /balance trae el saldo vivo
```

Para producción: `npm run build && npm start`. En Azure el token vive en blob storage (`MCP_TOKEN_STORE=azure-blob`) y se carga con `infra/seed-token.sh`.

Al arrancar, el backend abre la conexión al MCP: si no hay token o IOL lo rechaza, lo dice en el log con cómo arreglarlo, y las rutas que usan IOL responden 502 con el motivo.

El token (dura 15 min) se refresca solo y se guarda en `backend/.data/iol-token.json` (o `MCP_TOKEN_FILE`), ignorado por git. IOL rota el refresh token: varios procesos pueden compartir el archivo. Desde otro worktree, apuntá `MCP_TOKEN_FILE` al archivo de quien se logueó o corré `npm run login` ahí. Si el refresh falla, las rutas devuelven 502 `[mcp:auth] ... Run npm run login`.

`LiveMcpClient` (`src/mcp/live-client.ts`) reintenta 2 veces los errores de red (nunca en tools con efectos: `place_*`, `subscribe_*`, `redeem_*`, `cancel_*`, `accept_*`, `update_*`) y tira `McpClientError` con `kind`: `auth`, `tool` o `network`.

## Scripts

| Script | Qué hace |
|--------|----------|
| `dev` | Servidor con recarga (tsx). Carga `backend/.env` si existe. |
| `build` / `start` | Compila a `dist/` y lo sirve con Node. |
| `test` | Tests con vitest. |
| `typecheck` | `tsc --noEmit` sobre `src/` y `test/`. |
| `login` | Login OAuth al MCP de IOL (navegador). Guarda el token. |
| `smoke` | Llama `get_balance` con el token guardado. |
| `check:contracts` | Verifica que `src/contracts.ts` sea copia exacta de `frontend/src/lib/contracts.ts` (si está en la rama). |

## Variables de entorno

Listadas en [`env.example`](env.example). Copialo a `backend/.env`.

| Variable | Por defecto | Uso |
|----------|-------------|-----|
| `PORT` | `8000` | Puerto HTTP. |
| `CORS_ORIGIN` | `http://localhost:3000` | Orígenes permitidos, separados por coma. |
| `MCP_TOKEN_FILE` | `backend/.data/iol-token.json` | Dónde se guarda el token OAuth. |
| `MCP_SERVER_URL` | `https://mcp.invertironline.com` | Servidor MCP. |
| `MCP_OAUTH_CALLBACK_PORT` | `8765` | Puerto del callback local de `npm run login`. |
| `AZURE_STORAGE_CONNECTION_STRING` | vacío | Si está, las trazas se guardan en Azure Blob Storage (`<id>.json`) y sobreviven a un reinicio. Vacío: en memoria. |
| `TRACE_CONTAINER` | `traces` | Container de las trazas. Se crea si no existe. |

## Rutas

| Ruta | Archivo | Estado |
|------|---------|--------|
| `GET /health` | `src/app.ts` | Real |
| `GET /balance` | `src/routes/balance.ts` | Real: `get_balance` → `Balance` (pesos y dólares T0 disponibles, cuenta argentina) |
| `POST /recommend` | `src/routes/recommend.ts` → `src/recommender/` | MCP de IOL + búsqueda web de impuestos |
| `POST /stress` | `src/routes/stress.ts` → `src/stress/` | MCP de IOL + búsqueda web del antecedente |
| `POST /execute/validate`, `/execute/ddjj`, `/execute/confirm`, `GET /execute/status/:id` | `src/routes/execute.ts` | MCP: `validate_*` → `get_ddjj`/`accept_ddjj` (solo con `accepted: true`) → `place_*` → `get_order_status` |
| `GET /traces/:id` | `src/routes/traces.ts` | Real (en memoria; con `AZURE_STORAGE_CONNECTION_STRING`, también en Azure Blob Storage) |

Los tests no llaman a IOL: pasan un MCP falso a `createApp({ mcp })` con `fakeMcp()` de `test/helpers/fake-mcp.ts` (una tool sin handler tira error) y respuestas de ejemplo de `test/helpers/iol-samples.ts`.

## Estructura

```
src/
  app.ts            arma la app (CORS, rutas, errores); los tests la usan sin abrir puerto
  index.ts          la sirve en PORT
  config.ts         variables de entorno
  contracts.ts      copia exacta del contrato del frontend (no editar acá)
  mcp/              McpClient, LiveMcpClient y getMcpClient() (siempre el MCP real); oauth.ts y token-store.ts para el login
  traces/store.ts   trazas en memoria: startTrace, addStep, getTrace (las copia a Azure si está configurado)
  traces/           contrato del TraceLogger, adaptadores en memoria y Azure Blob Storage (blob-logger.ts)
  routes/           un archivo por módulo
  recommender/      lógica del Recomendador (ver su README)
test/helpers/       MCP falso y respuestas de ejemplo para los tests
```

## Contratos

`src/contracts.ts` es copia de `frontend/src/lib/contracts.ts`, que es la fuente de verdad. Los cambios se hacen primero en el frontend; después se copian acá y `npm run check:contracts` confirma que coinciden.
