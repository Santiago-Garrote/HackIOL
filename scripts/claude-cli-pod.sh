#!/usr/bin/env bash
# Starts the local backend pod with CLAUDE_CLI=1 using your Claude subscription token,
# headless: no UI and no browser inside the container.
#
# One-time, on the host (this is the only step that opens a browser):
#   claude setup-token        # prints a long-lived token
#   export CLAUDE_CODE_OAUTH_TOKEN=<token>   # or put it in the root .env (never commit it)
#
# Then: scripts/claude-cli-pod.sh
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -z "${CLAUDE_CODE_OAUTH_TOKEN:-}" ] && [ -f .env ]; then
  CLAUDE_CODE_OAUTH_TOKEN="$(sed -n 's/^CLAUDE_CODE_OAUTH_TOKEN=//p' .env | tail -n1 | tr -d '"'"'")"
fi
if [ -z "${CLAUDE_CODE_OAUTH_TOKEN:-}" ]; then
  echo "Falta CLAUDE_CODE_OAUTH_TOKEN. Corré 'claude setup-token' una vez en tu máquina y exportalo (o ponelo en .env)." >&2
  exit 1
fi
export CLAUDE_CODE_OAUTH_TOKEN

# The podman from `nix develop` has no rootless storage config on NixOS (permission denied on
# /var/lib/containers); prefer the system one, which created the running containers.
[ -x /run/current-system/sw/bin/podman ] && export PATH="/run/current-system/sw/bin:$PATH"

compose=(podman-compose -f compose.yaml -f compose.claude-cli.yaml)

# Reuse the running container, no image rebuild. The env of a running process cannot be changed, so
# only if it was not started with the override (CLAUDE_CLI=1, NODE_ENV!=production, token set) is
# the container recreated from the same image (`--no-build`); the image and .data volume are kept.
if "${compose[@]}" exec -T backend sh -c \
  '[ "$CLAUDE_CLI" = 1 ] && [ "$NODE_ENV" != production ] && [ -n "$CLAUDE_CODE_OAUTH_TOKEN" ]' >/dev/null 2>&1; then
  echo "› El backend ya corre con CLAUDE_CLI=1: lo modifico en el lugar"
else
  echo "› El backend corriendo no tiene CLAUDE_CLI=1: recreo solo el contenedor (misma imagen, sin build)"
  # A backend started by docker-compose is named hackiol-backend-1 with image hackiol-backend;
  # podman-compose looks for hackiol_backend. Reuse the image under that name and free the port.
  if ! podman image exists hackiol_backend:latest && podman image exists hackiol-backend:latest; then
    podman tag hackiol-backend:latest hackiol_backend:latest
  fi
  podman rm -f hackiol-backend-1 >/dev/null 2>&1 || true
  "${compose[@]}" up -d --no-build --force-recreate backend
fi

echo "› Instalando Claude Code en el contenedor (si falta)"
"${compose[@]}" exec -T backend sh -c '
  mkdir -p "$HOME" /tmp/claude-cli
  [ -x "$CLAUDE_CLI_BIN" ] || npm install --prefix /tmp/claude-cli --no-audit --no-fund @anthropic-ai/claude-code
'

echo "› Probando la sesión de la suscripción"
"${compose[@]}" exec -T backend sh -c '"$CLAUDE_CLI_BIN" -p "Respondé solo: ok" --no-session-persistence --tools ""'

echo "Listo: el backend en http://localhost:${BACKEND_PORT:-8000} usa tu suscripción vía CLAUDE_CLI."
echo "Para volver al modo normal: podman-compose up -d --force-recreate backend"
