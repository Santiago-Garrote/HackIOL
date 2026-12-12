# Blindame (HackIOL)

> **URL: (pendiente)**
>
> Si el deploy no responde, se corre localmente en 5 minutos y sin cuenta de IOL: ver [Correrlo localmente](#correrlo-localmente).

Le decís cuánta plata tenés, para cuándo la necesitás y qué te preocupa. Te dice dónde ponerla según tu perfil, con el resultado neto de cada opción, y la ejecuta con tu confirmación.

Proyecto para la HackaIOL (12/12/2026), construido sobre el MCP de IOL contra el simulador de la competencia.

## Módulos

| Módulo | Qué hace |
|--------|----------|
| **Recomendador** | Para un monto y un plazo ("tengo $1.000.000 para 30 días") compara caución, LECAP y dólar MEP con datos reales de IOL y te dice cuál te deja más plata y por qué. |
| **Stress test** | Convierte un titular ("el dólar salta 30%") en "esto le pasaría a tu plata si se repite una crisis parecida". |
| **Auto inversor** | Ejecuta la opción elegida siguiendo validar → mostrar costo → confirmar → ejecutar → registrar, con la traza de cada decisión. |

## Correrlo localmente

Requisitos: Node 22 o más nuevo y npm. Con Nix, `nix develop` trae todo.

### 1. Backend (http://localhost:8000)

```sh
cd backend
npm ci
cp env.example .env
npm run dev
```

Arranca en modo `MCP_MODE=fixture`: **no necesita cuenta de IOL**. En vez de llamar al MCP, el backend lee respuestas reales del simulador, grabadas hoy en `backend/fixtures/mcp/`.

Probalo (en Windows, desde Git Bash; o directamente desde el frontend):

```sh
curl http://localhost:8000/health
curl -X POST http://localhost:8000/recommend -H "Content-Type: application/json" -d '{"text":"tengo $1.000.000 para 30 días","profile":"moderado"}'
```

Las respuestas grabadas cubren $1.000.000 a 30 días ("Tengo $1.000.000 para 30 días", uno de los ejemplos del frontend). Con otros montos o plazos, en modo fixture puede faltar alguna opción.

### 2. Frontend (http://localhost:3000)

En otra terminal:

```sh
cd frontend
cp env.example .env.local
npm install
npm run dev
```

Con `NEXT_PUBLIC_API_URL` (por ejemplo `http://localhost:8000`) en `frontend/.env.local`, el frontend usa el backend y nunca vuelve a los datos de prueba. Sin esa variable, o con `NEXT_PUBLIC_USE_MOCKS=1`, usa datos de prueba en memoria y no necesita el backend. Reiniciá `npm run dev` después de cambiarla.

### Con el MCP real de IOL (opcional)

Hace falta una cuenta de IOL habilitada en el simulador.

```sh
cd backend
npm run login              # una vez: abre el login de IOL en el navegador
npm run smoke              # comprueba el token con get_balance
```

Después poné `MCP_MODE=live` en `backend/.env` y corré `npm run dev`. El token se guarda en `backend/.data/iol-token.json`, que git ignora, y se refresca solo.

Todas las variables y scripts están en [`backend/README.md`](backend/README.md), [`backend/env.example`](backend/env.example) y [`frontend/README.md`](frontend/README.md).

## Secretos (sops + age)

Real values live encrypted in `secrets.enc.yaml` (sops + age; recipients in `.sops.yaml`). `.env.example` lists the variable names.

1. `nix develop`
2. Generate your key once: `age-keygen -o ~/.config/sops/age/keys.txt` and send the **public** key (`age1...`) to a teammate who already has access. They add it to `.sops.yaml` and run `sops updatekeys secrets.enc.yaml`.
3. `nix run .#secrets` decrypts into a local `.env`.

The dev shell installs a pre-commit hook that blocks committing `.env` files and age private keys.

`secrets.enc.yaml` holds `CHANGEME` placeholders until real values are set with `sops secrets.enc.yaml`.

## Correrlo con Podman

Podman only, no Docker. Needs the backend (`backend/`) and frontend (`frontend/`) on the branch.

```bash
nix develop            # podman + podman-compose
nix run .#secrets      # writes .env; optional, the stack also starts without it
podman-compose up -d --build
```

- Frontend: http://localhost:3000
- Backend: http://localhost:8000/health and http://localhost:8000/balance

`podman-compose logs -f` follows the logs; `podman-compose down` stops everything.

The backend reads `.env` via `env_file`; images never contain secrets. Variables read by `compose.yaml` (set them in your shell or in `.env`):

| Variable | Default | Use |
|----------|---------|-----|
| `MCP_MODE` | `fixture` | `live` calls the real IOL MCP. Run `cd backend && npm run login` on the host first; the token in `backend/.data/` is mounted into the container. |
| `MOCK_ACCESS_MODE` | empty | `confirm` simulates "Confirmar operaciones". |
| `NEXT_PUBLIC_API_MODE` | `live` | `mock` makes the frontend use its in-memory mocks. Build time: rebuild after changing it. |
| `NEXT_PUBLIC_API_URL` | `http://localhost:8000` | Backend URL as seen by the browser. Build time. |
| `FRONTEND_PORT` / `BACKEND_PORT` | `3000` / `8000` | Host ports. If you change them, also set `CORS_ORIGIN` (frontend origin) and `NEXT_PUBLIC_API_URL`. |
| `CORS_ORIGIN` | `http://localhost:3000` | Origin the backend allows. |

The browser calls the backend directly, so `NEXT_PUBLIC_API_URL` uses the host port, not the service name. Between containers the backend is `http://backend:8000`.

## Tools de IOL que usamos

El backend habla con el MCP de IOL, no con la API REST, porque la API REST no tiene caución ni las tools `validate_*`.

Las llama el código del Recomendador (`backend/src/recommender/options/`) y la ruta `GET /balance`:

| Tool | Para qué |
|------|----------|
| `get_balance` | Saldo disponible para operar (`GET /balance`). |
| `get_caucion_rate` | Tasa de caución colocadora en pesos para el plazo pedido. |
| `validate_caucion` | Valida la caución (monto mínimo, plazo) antes de recomendarla. |
| `get_yield_curve` | Curva de tasa fija soberana (`ars-fija-soberana`), para elegir la LECAP que vence más cerca del plazo. |
| `simulate_fixed_income_by_amount` | Nominales, costo y ganancia de comprar esa LECAP por el monto pedido. |
| `get_asset_quote` | Precios de AL30 y AL30D para calcular el dólar MEP. |
| `validate_order` | Valida las órdenes de LECAP y de MEP antes de recomendarlas. |

Cada paso del cálculo se anota en la traza de la recomendación, que se consulta en `GET /traces/:id`. La referencia completa de las 44 tools está en [`docs/info/mcp.md`](docs/info/mcp.md).

## Limitaciones conocidas

- **Comisiones.** En el simulador, `validate_caucion` no informa comisiones, y `validate_order` pide la declaración jurada (DDJJ) antes de dar costos. Por eso MEP y LECAP usan una comisión estimada de 0,5% por punta, la tarifa que IOL cobró hoy en órdenes reales del simulador (MEP tiene dos puntas, LECAP una porque se tiene al vencimiento). La caución se muestra sin comisión porque IOL no la informa, así que su neto puede ser algo menor.
- **Impuestos.** Los resultados son antes de impuestos.
- **Stress test.** `POST /stress` es real: el titular se clasifica contra el catálogo de crisis y los shocks salen de `get_price_history` en la ventana de esa crisis, aplicados a la cartera (`get_portfolio`) o a las opciones del Recomendador (`optionIds`, guardadas en memoria del proceso). Los activos que no existían en la crisis usan un proxy de su clase (por ejemplo AL30 → AY24 en PASO 2019) y lo dicen en el label. Caución y LECAP muestran 0% nominal porque IOL no tiene historia de tasas; la pérdida medida en dólares queda en la traza. Los fixtures solo cubren la ventana de PASO 2019.
- **Ejecución.** Las rutas `/execute/*` todavía responden con datos simulados: el flujo funciona de punta a punta, pero no opera contra IOL.
- **Trazas.** Sin `AZURE_STORAGE_CONNECTION_STRING` quedan en memoria y se pierden al reiniciar el backend; con esa variable se guardan en Azure Blob Storage.
- **Modo fixture.** Solo cubre los montos y plazos grabados.

## Próximos pasos

Del plan de construcción en [`PRODUCT.md`](PRODUCT.md):

- **M2:** FCIs money market (rendimiento sacado de la historia de cuotapartes) y opciones agrupadas por perfil. Shocks sobre la cartera real. Política de perfil en código antes de cada `validate_*`. Línea de tiempo de la traza.
- **M3:** impuestos en el neto, más bonos y CCL. El Stress test alimenta al Recomendador. Traza completa con razonamiento y alternativas.
- **M4:** playbooks para compartir, visión implícita del mercado (volatilidad de opciones, curva de tasas), reglas permanentes para el Auto inversor.

## Aviso

**Esto no es asesoramiento financiero.** Es un proyecto de hackathon que corre contra el simulador de la competencia, no contra el mercado real.

## Más información

- [`PRODUCT.md`](PRODUCT.md): qué construimos, arquitectura, principios y plan.
- [`docs/`](docs/index.md): reglas, cronograma, criterios de evaluación, simulador y referencia del MCP de IOL.
- [`backend/README.md`](backend/README.md) y [`frontend/README.md`](frontend/README.md): detalle de cada parte.

## Equipo

[@Santiago-Garrote](https://github.com/Santiago-Garrote) · [@Santino2005](https://github.com/Santino2005) · [@EliseoAlanis](https://github.com/EliseoAlanis)
