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
