#!/usr/bin/env bash
# Seeds the IOL OAuth token into the deployed app's blob storage (M0-B5).
# Opens a browser for the IOL login, then stores the token in the `token` container
# so the deployed backend can call the MCP. Needs `az login`. Run: nix develop -c infra/seed-token.sh
set -euo pipefail
root=$(git rev-parse --show-toplevel)
NAME="${NAME:-hackiol}"   # Terraform `name` prefix
rg="${RESOURCE_GROUP:-$NAME-rg}"
account=$(az storage account list -g "$rg" --query "[?starts_with(name,'$NAME') && !contains(name,'tfstate')].name | [0]" -o tsv)
[ -n "$account" ] || { echo "no app storage account in $rg" >&2; exit 1; }
conn=$(az storage account show-connection-string -g "$rg" -n "$account" --query connectionString -o tsv)

cd "$root/backend"
[ -d node_modules ] || npm ci --silent
MCP_TOKEN_STORE=azure-blob AZURE_STORAGE_CONNECTION_STRING="$conn" TOKEN_CONTAINER=token npm run login
echo "Token stored in $account/token."
