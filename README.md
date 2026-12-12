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
