# HackIOL

Hackathon project for HackaIOL (2026-12-12, 11:00–19:00 ART). We build on the IOL MCP, which hits the competition simulator, not IOL's real market.

## Docs index

Read the relevant file when a task needs it. Don't guess.

| When you need… | Read |
|----------------|------|
| What we're building: the three modules (Stress test, Recomendador, Auto inversor), architecture, scope, principles and build plan | `PRODUCT.md` |
| IOL MCP tools, params, access modes, validate → execute flow, DDJJ flow | `docs/info/mcp.md` |
| How the simulator works, account setup | `docs/info/simulator.md` |
| Timeline, code freeze, demo time | `docs/info/schedule.md` |
| Competition rules, do/don't | `docs/info/rules.md` |
| Scoring weights, how to submit | `docs/info/judging.md` |
| Project ideas | `docs/info/ideas.md` |
| Team to-do list | `docs/info/checklist.md` |
| Overview of all competition info | `docs/info/index.md` |

## Rules for working here

- Before any order, caución or FCI operation, call the matching `validate_*` tool. Never call `accept_ddjj` without the user's explicit yes.
- `docs/info/mcp.md` was checked against the live server. If a tool's behavior differs from that file, trust the live tool and update the doc.

## Git workflow

Work is split into milestones (M0–M4), epics and stories. See the build plan in `PRODUCT.md`. Each level has its own branch, and each branch merges into the one above it through a PR:

```
main
 └─ milestone/m1                  ← PR to main = release
     └─ epic/m1-r1-recomendador    ← PR to milestone/m1
         └─ story/m1-r2-caucion    ← PR to epic/m1-r1-recomendador
```

- **Naming:** `milestone/m<N>`, `epic/m<N>-<epic id>-<slug>`, `story/m<N>-<story id>-<slug>`. Always use the prefixes: Git can't hold a branch `m1` and a branch `m1/x` at the same time.
- **Where to branch from:** a story branches from its epic, an epic from its milestone, a milestone from `main`.
- **PRs:** every PR targets the branch it came from, never `main` directly. Only `milestone/*` branches merge into `main`.
- **Blocked stories:** if a story is marked blocked, don't start it until its blocker is merged into the epic or milestone branch it needs.
- **Releases:** merging a milestone into `main` triggers CI to build the Podman images and push them to GHCR, tagged with the milestone (`m0`, `m1`…).
- **Containers:** Podman only, never Docker. Images are built from `Containerfile`s; run them locally with `podman-compose`.
- **Infrastructure:** everything is managed through Terraform; never create or change infrastructure by hand in a provider's console. The main flow deploys frontend and backend to Vercel (`vercel` provider). The Podman images are the alternative flow, ready for a container provider (Azure Container Apps, `azurerm` provider). Keep the backend stateless so both flows work.
- **Environment:** run `nix develop` for the shared dev shell.
- **Secrets:** `.env.example` is the template. Real values live encrypted in `secrets.enc.yaml` (sops + age, team keys in `.sops.yaml`). `nix run .#secrets` decrypts them into a local `.env`. Never commit `.env` or a private age key, and never print secret values.
