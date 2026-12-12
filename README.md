# HackIOL

Hackathon project for HackaIOL (2026-12-12). Competition rules, schedule, judging and IOL MCP reference: [docs](docs/index.md).

## Team

- [@Santiago-Garrote](https://github.com/Santiago-Garrote)
- [@Santino2005](https://github.com/Santino2005)
- [@EliseoAlanis](https://github.com/EliseoAlanis)

## Getting started

```bash
git clone git@github.com:Santiago-Garrote/HackIOL.git
cd HackIOL
```

## Secrets

Real values live encrypted in `secrets.enc.yaml` (sops + age; recipients in `.sops.yaml`). `.env.example` lists the variable names.

1. `nix develop`
2. Generate your key once: `age-keygen -o ~/.config/sops/age/keys.txt` and send the **public** key (`age1...`) to a teammate who already has access. They add it to `.sops.yaml` and run `sops updatekeys secrets.enc.yaml`.
3. `nix run .#secrets` decrypts into a local `.env`.

The dev shell installs a pre-commit hook that blocks committing `.env` files and age private keys.

`secrets.enc.yaml` holds `CHANGEME` placeholders until real values are set with `sops secrets.enc.yaml`.

## Run locally with Podman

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
