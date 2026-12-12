# HackIOL

Hackathon project for HackaIOL (2026-12-12, 11:00–19:00 ART). We build on the IOL MCP, which hits the competition simulator, not IOL's real market.

## Docs index

Read the relevant file when a task needs it. Don't guess.

| When you need… | Read |
|----------------|------|
| IOL MCP tools, params, access modes, validate → execute flow, DDJJ flow | `docs/info/mcp.md` |
| How the simulator works, account setup | `docs/info/simulator.md` |
| Timeline, code freeze, demo time | `docs/info/schedule.md` |
| Competition rules, do/don't | `docs/info/rules.md` |
| Scoring weights, how to submit | `docs/info/judging.md` |
| Project ideas | `docs/info/ideas.md` |
| Team to-do list | `docs/info/checklist.md` |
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
