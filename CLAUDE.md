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
| Team work: milestones, epics, stories and blockers | GitHub project board: https://github.com/users/Santiago-Garrote/projects/4 (day setup steps in `docs/info/checklist.md`) |
| Overview of all competition info | `docs/info/index.md` |
| Research on IOL, organizers, past hackathons, recommended ideas (in Spanish, partly inferred) | `docs/research.md` |

## Team: 3 people

- [@Santiago-Garrote](https://github.com/Santiago-Garrote)
- [@Santino2005](https://github.com/Santino2005)
- [@EliseoAlanis](https://github.com/EliseoAlanis)

**Split work three ways.** When planning or implementing, break work into 3 streams that can proceed in parallel with minimal file overlap (e.g. IOL data layer, backend/agent logic, frontend/deploy/demo). Agree on interfaces early (function signatures, JSON shapes) so nobody blocks anybody. Assignments are the team's decision: until they are filled in below, ask before assuming who owns what.

| Stream | Owner | Scope |
|--------|-------|-------|
| _tbd_  | _tbd_ | _tbd_ |

## Working conventions

- Pull before you push; small, frequent commits; don't reformat files you don't own.
- Secrets (IOL credentials/tokens, AI API keys) go in env vars, never in git. `.gitignore` ignores all dotfiles, so keep an `env.example` (not a dotfile) listing variable names.
- Prefer the simplest thing that demos well and is deployed; cut scope early.
- Keep the README current: what it does, live URL, how to run locally, env vars.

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
- **Merging:** Claude may merge PRs (`gh pr merge`) that target `epic/*` or `milestone/*` branches without asking. A PR into `main` is a release: ask first.
- **Done means moved:** when a story PR merges into its epic branch, its issue must be closed and its board Status set to Done. `.github/workflows/issue-done.yml` closes the issue and the project's built-in "Item closed → Done" workflow moves the board (enable it once in the project UI). After merging, Claude checks with `gh issue view <n> --json state,projectItems` that the issue is closed and Done before telling the user the story is finished. If it is not, do it by hand and say so.
- **Blocked stories:** if a story is marked blocked, don't start it until its blocker is merged into the epic or milestone branch it needs.
- **Releases:** merging a milestone into `main` triggers CI to build the Podman images and push them to GHCR, tagged with the milestone (`m0`, `m1`…).
- **Containers:** Podman only, never Docker. Images are built from `Containerfile`s; run them locally with `podman-compose`.
- **Infrastructure:** everything runs as Podman images on Azure Container Apps (Azure for Students subscription, `azurerm` Terraform provider, state in an Azure Storage account). Everything is managed through Terraform; never create or change infrastructure by hand in the Azure portal. Keep state (IOL token, traces) in Azure storage, never on the container.
- **Environment:** run `nix develop` for the shared dev shell.
- **Secrets:** `.env.example` is the template. Real values live encrypted in `secrets.enc.yaml` (sops + age, team keys in `.sops.yaml`). `nix run .#secrets` decrypts them into a local `.env`. Never commit `.env` or a private age key, and never print secret values.
