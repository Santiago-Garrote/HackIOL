# Backend HackIOL

API en TypeScript con [Hono](https://hono.dev) sobre Node 22. Sirve al frontend (`frontend/`) las rutas de `frontend/src/lib/api/http.ts`.

## Correrlo

```sh
cd backend
npm ci
npm run dev        # http://localhost:8000/health → { "ok": true }
```

Para producción: `npm run build && npm start`.

## Scripts

| Script | Qué hace |
|--------|----------|
| `dev` | Servidor con recarga (tsx). Carga `backend/.env` si existe. |
| `build` / `start` | Compila a `dist/` y lo sirve con Node. |
| `test` | Tests con vitest. |
| `typecheck` | `tsc --noEmit` sobre `src/` y `test/`. |
| `check:contracts` | Verifica que `src/contracts.ts` sea copia exacta de `frontend/src/lib/contracts.ts` (si está en la rama). |

## Variables de entorno

Listadas en [`env.example`](env.example). Copialo a `backend/.env`.

| Variable | Por defecto | Uso |
|----------|-------------|-----|
| `PORT` | `8000` | Puerto HTTP. |
| `CORS_ORIGIN` | `http://localhost:3000` | Orígenes permitidos, separados por coma. |
| `MCP_MODE` | `fixture` | `fixture` lee `fixtures/mcp/`; `live` usa el MCP real (pendiente, #16/#17). |
| `MOCK_ACCESS_MODE` | vacío | `confirm` hace que `/execute/validate` devuelva `confirmation_url`. |

## Rutas

| Ruta | Archivo | Estado |
|------|---------|--------|
| `GET /health` | `src/app.ts` | Real |
| `GET /balance` | `src/routes/balance.ts` | Mock |
| `POST /recommend` | `src/routes/recommend.ts` → `src/recommender/` | Mock |
| `POST /stress` | `src/routes/stress.ts` | Mock |
| `POST /execute/validate`, `/execute/ddjj`, `/execute/confirm`, `GET /execute/status/:id` | `src/routes/execute.ts` | Mock |
| `GET /traces/:id` | `src/routes/traces.ts` | Real (en memoria) |

Los mocks (`src/mocks/`) son los del frontend portados: guardan estado en memoria, así el flujo recomendar → validar → DDJJ → confirmar → estado → traza funciona entero. Para reemplazar uno, cambiá el handler de su archivo en `src/routes/`.

## Estructura

```
src/
  app.ts            arma la app (CORS, rutas, errores); los tests la usan sin abrir puerto
  index.ts          la sirve en PORT
  config.ts         variables de entorno
  contracts.ts      copia exacta del contrato del frontend (no editar acá)
  mcp/              McpClient, FixtureMcpClient y getMcpClient() según MCP_MODE
  traces/store.ts   trazas en memoria: startTrace, addStep, getTrace
  routes/           un archivo por módulo
  recommender/      lógica del Recomendador (ver su README)
  mocks/            fixtures y respuestas simuladas
fixtures/mcp/       respuestas guardadas de las tools del MCP
```

## Contratos

`src/contracts.ts` es copia de `frontend/src/lib/contracts.ts`, que es la fuente de verdad. Los cambios se hacen primero en el frontend; después se copian acá y `npm run check:contracts` confirma que coinciden.
