# Blindame (HackIOL)

> **URL: [https://hackiol-frontend.ambitiouspebble-0ef5a236.eastus2.azurecontainerapps.io/](https://hackiol-frontend.ambitiouspebble-0ef5a236.eastus2.azurecontainerapps.io/)**
>
> Si el deploy no responde, se corre localmente en 5 minutos y sin cuenta de IOL: ver [Correrlo localmente](#correrlo-localmente).
>
> **Para el jurado:** [manual de uso con un recorrido de 8 minutos](docs/MANUAL-JURADO.md).

Le decís cuánta plata tenés, para cuándo la necesitás y qué te preocupa. Te dice dónde ponerla según tu perfil, con el resultado neto de cada opción, y la ejecuta con tu confirmación.

Proyecto para la HackaIOL (12/12/2026), construido sobre el MCP de IOL contra el simulador de la competencia.

## Módulos

| Módulo | Qué hace |
|--------|----------|
| **Recomendador** | Para un monto y un plazo ("tengo $1.000.000 para 30 días") compara caución, LECAP y dólar MEP con datos reales de IOL y te dice cuál te deja más plata y por qué. |
| **Stress test** | Convierte un titular ("el dólar salta 30%") en "esto le pasaría a tu plata si se repite una crisis parecida". |
| **Auto inversor** | Ejecuta la opción elegida siguiendo validar → mostrar costo → confirmar → ejecutar → registrar, con la traza de cada decisión. |

## Manual de uso (para el jurado)

No hace falta cuenta ni instalar nada: entrá a la URL de arriba. Todo corre contra el **simulador** de la HackaIOL, no contra el mercado real. Recorrido sugerido, unos 8 minutos:

1. **Elegí un perfil** (conservador, moderado o agresivo). Condiciona todo: la IA no propone nada en contra de él y, antes de cada validación, el código bloquea los instrumentos que tu perfil no permite (un conservador no puede comprar acciones: lo ves explicado y queda en la traza).
2. **Recomendador, «¿Dónde pongo mi plata?»** (Blindame → Recomendador). Escribí una intención o tocá un ejemplo: `Tengo $1.000.000 para 30 días`, `Tengo 500 mil para 2 meses`, `Quiero pasar $2.000.000 a dólares`. Obtenés las opciones agrupadas por perfil (caución, LECAP, dólar MEP), cada una con su resultado neto estimado, riesgos y una explicación simple, con datos reales del MCP de IOL. Si falta un dato (por ejemplo el plazo), repregunta en vez de inventarlo.
3. **Stress test, «¿Y si pasa esto?»** (Blindame → Stress test). Escribí un titular real o hipotético: `Se adelantan las elecciones y gana la oposición`, `El dólar salta 30%`, `El BCRA levanta el cepo`. La IA busca en internet el antecedente histórico más parecido y su ventana de fechas (las fuentes quedan en la traza). Los números no los inventa la IA: salen de `get_price_history` de IOL y se aplican a tu cartera o a las opciones del Recomendador. Es un escenario, no una predicción. Si no hay antecedente confiable, lo dice.
4. **Auto inversor: ejecutar con tu OK.** Desde una opción del Recomendador tocá el botón de ejecutar. El flujo es siempre validar → mostrar costo y riesgo → confirmar → ejecutar → registrar. La declaración jurada (DDJJ), si IOL la pide, solo se acepta cuando tocás «Acepto». Nunca se acepta sola.
5. **Trazas, «Todo lo que decidimos»** (Blindame → Trazas). Abrí cualquier traza para ver la línea de tiempo: disparador → datos (cada llamada a IOL con sus valores) → razonamiento → alternativas → decisión → validación → confirmación → resultado. Las trazas de módulos encadenados se enlazan, así que podés seguir una decisión desde el titular hasta la orden ejecutada.
6. **Extras.** *Reglas*: reglas permanentes para el Auto inversor. *Módulos*: guardián de stop-loss/take-profit, calendario de cobros y seguro con puts; solo proponen, y toda operación pasa por el mismo flujo de validar y confirmar.

## Correrlo localmente

Requisitos: Node 22 o más nuevo y npm. Con Nix, `nix develop` trae todo.

### 1. Backend (http://localhost:8000)

El backend usa **solo datos reales**: llama al MCP de IOL (el simulador de la competencia) y busca en internet. No hay modo de datos grabados. Hace falta una cuenta de IOL habilitada en el simulador.

```sh
cd backend
npm ci
cp env.example .env
npm run login              # una vez: abre el login de IOL en el navegador (scripts/login.ts)
npm run smoke              # opcional: comprueba el token con get_balance
npm run dev
```

El token se guarda en `backend/.data/iol-token.json`, que git ignora, y se refresca solo. Sin token, el backend lo avisa fuerte al arrancar y las rutas que usan IOL responden 502 con el motivo y cómo arreglarlo; nunca vuelve a datos de prueba.

Probalo (en Windows, desde Git Bash; o directamente desde el frontend):

```sh
curl http://localhost:8000/health
curl -X POST http://localhost:8000/recommend -H "Content-Type: application/json" -d '{"text":"tengo $1.000.000 para 30 días","profile":"moderado"}'
```

### 2. Frontend (http://localhost:3000)

En otra terminal:

```sh
cd frontend
cp env.example .env.local
npm install
npm run dev
```

El frontend siempre usa el backend real: no hay datos de prueba. Toma su URL de `NEXT_PUBLIC_API_URL` en `frontend/.env.local`; sin esa variable, `npm run dev` usa `http://localhost:8000` y `npm run build` falla. Reiniciá `npm run dev` después de cambiarla.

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

The backend always calls the live IOL MCP: run `cd backend && npm run login` on the host first; the token in `backend/.data/` is mounted into the container. Without it, every IOL route answers 502.

The backend reads `.env` via `env_file`; images never contain secrets. Variables read by `compose.yaml` (set them in your shell or in `.env`):

| Variable | Default | Use |
|----------|---------|-----|
| `NEXT_PUBLIC_API_URL` | `http://localhost:8000` | Backend URL as seen by the browser. Build time. |
| `FRONTEND_PORT` / `BACKEND_PORT` | `3000` / `8000` | Host ports. If you change them, also set `CORS_ORIGIN` (frontend origin) and `NEXT_PUBLIC_API_URL`. |
| `CORS_ORIGIN` | `http://localhost:3000` | Origin the backend allows. |
| `AZURE_STORAGE_CONNECTION_STRING` | empty | With it, traces and app state (recommended options, discovered crises, standing rules, trace list) are kept in Azure Blob Storage and survive restarts. Empty: in memory. |
| `STATE_CONTAINER` | `state` | Blob container for app state (`<namespace>/<key>.json`). Created on first use if missing. |

The browser calls the backend directly, so `NEXT_PUBLIC_API_URL` uses the host port, not the service name. Between containers the backend is `http://backend:8000`.

## Deploy to Azure

Everything runs on Azure Container Apps (Azure for Students, region `eastus2`) and is managed by Terraform in `infra/`. State lives in a storage account created by `infra/bootstrap.sh`.

```bash
nix develop
az login                       # once; the subscription must be "Azure for Students"
nix run .#deploy               # bootstrap state, build + push images with Podman, terraform apply, print the URL
scripts/smoke-deployed.sh      # checks health, balance, CORS and the frontend on the deployed URLs
```

- Needs the sops age key (see Secrets): IOL and Anthropic values go to the backend as Container Apps secrets, never into images.
- `LOCATION=<region> nix run .#deploy` overrides the region. The subscription policy only allows `eastus2`, `northcentralus`, `southcentralus`, `mexicocentral` and `southafricanorth`.
- The first apply registers `Microsoft.App` and `Microsoft.ContainerRegistry`.
- The IOL OAuth token lives in the `token` blob container. Seed it once from your machine: `cd backend && MCP_TOKEN_STORE=azure-blob AZURE_STORAGE_CONNECTION_STRING=<from the portal or terraform> npm run login`.
- Never create or change Azure resources by hand; change `infra/` and redeploy.
- `IMAGE_TAG=<tag>` names the images in ACR (default: short commit SHA). `SKIP_BUILD=1 IMAGE_TAG=<tag>` redeploys a tag already in ACR without building (rollback).

### Deploy con un botón

GitHub → **Actions** → **Deploy** → **Run workflow**:

1. **Use workflow from**: the branch to build (`main` = last release).
2. **image_tag**: empty = short commit SHA (recommended: a new tag always creates a new Container Apps revision). Reusing a tag like `latest` does not roll out new code.
3. **build**: untick it and set `image_tag` to a tag already in ACR to roll back without building.

It runs the same `nix run .#deploy` (`.github/workflows/deploy.yml`); the URL shows up in the run summary. Two deploys never run at the same time. GHCR's milestone images (`m1`, `m2`…) are not used here: the frontend bakes the backend URL in at build time, so the deploy builds its own images into ACR.

GitHub secrets it needs (Settings → Secrets and variables → Actions; names only, values never go in git):

| Secret | What |
|--------|------|
| `AZURE_CLIENT_ID` | App registration (or user-assigned identity) with a federated credential for this repo, subject `repo:<owner>/HackIOL:environment:production`. Needs Contributor on the subscription (Terraform creates resource groups and registers providers) and Storage Blob Data Contributor on the tfstate storage account (`bootstrap.sh` uses `--auth-mode login`). |
| `AZURE_TENANT_ID` | Tenant of that identity. |
| `AZURE_SUBSCRIPTION_ID` | The Azure for Students subscription. |
| `SOPS_AGE_KEY` | Private age key of a CI-only key pair (`AGE-SECRET-KEY-…`). Add its public key to `.sops.yaml` and run `sops updatekeys secrets.enc.yaml` before the first run. |

The job uses the `production` environment, so the OIDC subject is the same whatever branch you deploy.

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
- **Impuestos.** Los resultados y el ranking son antes de impuestos. El Recomendador estima impuestos solo con IA: no hay alícuotas escritas a mano. Con `ANTHROPIC_API_KEY` (o `CLAUDE_CLI=1` local) busca en internet la normativa vigente de Ganancias para cada tipo de instrumento (`backend/src/recommender/tax-rules-source.ts`), valida cada regla (alícuota entre 0 y 50%, norma y fuente) y guarda la última búsqueda válida en el estado persistente (`tax-rules/latest`), así sirve tras un reinicio y muestra su fecha. Sin IA, si la búsqueda falla y no hay reglas guardadas, o si un tipo de instrumento no vino en la búsqueda, la opción dice «Impuestos sin estimar» con el motivo en riesgos, explicación y traza, sin inventar una alícuota. Bienes Personales no se estima.
- **Stress test.** `POST /stress` es real y **necesita IA** (`ANTHROPIC_API_KEY`, o `CLAUDE_CLI=1` en local). No hay catálogo fijo de crisis: Claude busca en internet el antecedente histórico más parecido al titular y su ventana de fechas (`backend/src/stress/discover.ts`, con las fuentes en la traza); las crisis encontradas se guardan en el estado persistente y la IA puede reutilizarlas en titulares siguientes. Las fechas que propone se validan y nunca se inventan. Sin IA, o si la búsqueda no encuentra nada, la respuesta es `noPrecedent: true` con el motivo en `noPrecedentReason` y en la traza. Los shocks salen de `get_price_history` en esa ventana, aplicados a la cartera (`get_portfolio`) o a las opciones del Recomendador (`optionIds`, guardadas 24 h). La clase de cada activo sale de IOL (`get_asset_info` o el tipo del portfolio) y, si no alcanza, de internet; no hay listas fijas de tickers. Un activo que no existía en la crisis usa como proxy otro de su clase en la cartera o un comparable sugerido por internet, siempre validado con `get_price_history`, y lo dice en el label. Si no se puede clasificar ni medir, aparece como «sin datos» con impacto 0. El dólar MEP se mide con los pares estructurales bono en pesos / especie `D` (AL30/AL30D, AY24/AY24D, GD30/GD30D). Caución y LECAP muestran 0% nominal porque IOL no tiene historia de tasas; la pérdida medida en dólares queda en la traza.
- **Ejecución.** `/execute/*` opera contra el MCP de IOL: siempre `validate_*` antes de `place_*`/`subscribe_fci`, la validación se guarda en el servidor y vence a los 5 minutos (o lo que diga IOL), `accept_ddjj` solo se llama cuando el usuario tocó «Acepto», y órdenes en dólares de más de USD 1.000 se rechazan. MEP ejecuta la primera pata (compra de AL30 en pesos); la venta de AL30D se hace cuando liquida. Caución y FCI no tienen `get_order_status`: su estado es el que devolvió IOL al enviarlas. Las validaciones y DDJJ pendientes viven en memoria del proceso (duran minutos).
- **Trazas y estado.** Sin `AZURE_STORAGE_CONNECTION_STRING` quedan en memoria y se pierden al reiniciar el backend; con esa variable se guardan en Azure Blob Storage: las trazas en `TRACE_CONTAINER` y el resto del estado (opciones recomendadas por 24 h, crisis descubiertas, reglas permanentes y el listado de `GET /traces`) en `STATE_CONTAINER` (`backend/src/storage/kv.ts`).
- **Reglas permanentes.** Se guardan en el backend (`GET /rules`, `PUT /rules`); la primera vez se suben las que hubiera en el `localStorage` del navegador.
- **IA sin API key, solo en tu máquina.** Con `CLAUDE_CLI=1` y sin `ANTHROPIC_API_KEY`, las búsquedas web (antecedente del Stress test, clase de activos) usan tu Claude Code logueado (`claude -p`, solo con la herramienta WebSearch). Es para probar localmente con tu propia sesión; no se activa con `NODE_ENV=production` y no va en el contenedor ni en Azure: ahí se usa una API key.

## Próximos pasos

Del plan de construcción en [`PRODUCT.md`](PRODUCT.md):

- **M2:** FCIs money market (rendimiento sacado de la historia de cuotapartes) y opciones agrupadas por perfil. Shocks sobre la cartera real. Política de perfil en código antes de cada `validate_*`. Línea de tiempo de la traza.
- **M3:** impuestos en el neto, más bonos y CCL. El Stress test alimenta al Recomendador. Traza completa con razonamiento y alternativas.
- **M4:** playbooks para compartir, visión implícita del mercado (volatilidad de opciones, curva de tasas), reglas permanentes para el Auto inversor.

## Aviso

**Esto no es asesoramiento financiero.** Es un proyecto de hackathon que corre contra el simulador de la competencia, no contra el mercado real.

## Más información

- [`docs/MANUAL-JURADO.md`](docs/MANUAL-JURADO.md): manual de uso para el jurado (recorrido y cómo correrlo).
- [`PRODUCT.md`](PRODUCT.md): qué construimos, arquitectura, principios y plan.
- [`docs/`](docs/index.md): reglas, cronograma, criterios de evaluación, simulador y referencia del MCP de IOL.
- [`backend/README.md`](backend/README.md) y [`frontend/README.md`](frontend/README.md): detalle de cada parte.

## Equipo

[@Santiago-Garrote](https://github.com/Santiago-Garrote) · [@Santino2005](https://github.com/Santino2005) · [@EliseoAlanis](https://github.com/EliseoAlanis)
