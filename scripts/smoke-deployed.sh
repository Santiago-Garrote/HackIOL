#!/usr/bin/env bash
# Checks that the deployed frontend and backend are wired together (M0-B5):
#   scripts/smoke-deployed.sh [FRONTEND_URL BACKEND_URL]
# Without arguments it reads both URLs from `terraform output` in infra/.
set -euo pipefail
root=$(git rev-parse --show-toplevel)
front="${1:-$(terraform -chdir="$root/infra" output -raw frontend_url)}"
back="${2:-$(terraform -chdir="$root/infra" output -raw backend_url)}"
fail=0
check() { if "${@:2}"; then echo "ok    $1"; else echo "FAIL  $1"; fail=1; fi; }

check "backend /health" bash -c "curl -fsS '$back/health' | grep -q '\"ok\":true'"
check "backend /balance returns the live simulator balance (ars, usd)" \
  bash -c "curl -fsS '$back/balance' | grep -q '\"ars\":' "
check "CORS allows the frontend origin" \
  bash -c "curl -fsS -D- -o/dev/null -H 'Origin: $front' '$back/health' | grep -qi 'access-control-allow-origin: $front'"
check "frontend responds" curl -fsS -o /dev/null "$front"

exit "$fail"
