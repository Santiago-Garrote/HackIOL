#!/usr/bin/env bash
# One-command deploy: `nix run .#deploy`. Needs `az login` and the sops age key.
# 1. bootstrap state backend  2. base infra (registry, env)  3. build+push images  4. full apply  5. print URL
set -euo pipefail
cd "$(dirname "$0")"
root=$(git rev-parse --show-toplevel)

export ARM_SUBSCRIPTION_ID="${ARM_SUBSCRIPTION_ID:-$(az account show --query id -o tsv)}"
read -r STATE_RG STATE_SA < <(./bootstrap.sh | tail -1)

# Secrets from sops go to Terraform as TF_VAR_*; never printed.
: "${SOPS_AGE_KEY_FILE:=$HOME/.config/sops/age/keys.txt}"
export SOPS_AGE_KEY_FILE
while IFS== read -r k v; do [[ $k =~ ^[A-Z_]+$ ]] && export "$k=$v"; done < <(sops decrypt --output-type dotenv "$root/secrets.enc.yaml")
export TF_VAR_iol_username="${IOL_USERNAME:-}" TF_VAR_iol_password="${IOL_PASSWORD:-}" TF_VAR_anthropic_api_key="${ANTHROPIC_API_KEY:-}"
[ -n "${LOCATION:-}" ] && export TF_VAR_location="$LOCATION"
# NAME is the Terraform `name` prefix (resource and image names).
NAME="${NAME:-hackiol}"
export TF_VAR_name="$NAME"

terraform init -input=false \
  -backend-config="resource_group_name=$STATE_RG" \
  -backend-config="storage_account_name=$STATE_SA" \
  -backend-config="container_name=tfstate" \
  -backend-config="key=hackiol.tfstate"

# Base first: registry + environment (the image URLs and the backend FQDN come from them).
terraform apply -input=false -auto-approve \
  -target=azurerm_container_registry.acr -target=azurerm_container_app_environment.env
registry=$(terraform output -raw registry)
backend_url=$(terraform output -raw backend_url)
case "$backend_url" in https://*) ;; *) echo "Bad backend_url '$backend_url' from terraform" >&2; exit 1;; esac

# IMAGE_TAG picks the tag in the registry (default: short commit SHA).
# SKIP_BUILD=1 redeploys images already pushed with that tag (rollback), no build.
tag="${IMAGE_TAG:-$(git -C "$root" rev-parse --short HEAD)}"
# PODMAN overrides the binary, e.g. PODMAN=/run/current-system/sw/bin/podman if the dev-shell one lacks rootless config.
PODMAN="${PODMAN:-podman}"
if [ "${SKIP_BUILD:-0}" = 1 ]; then
  for name in "$NAME-backend" "$NAME-frontend"; do
    az acr repository show -n "${registry%%.*}" --image "$name:$tag" -o none ||
      { echo "No $name:$tag in $registry; run without SKIP_BUILD to build it." >&2; exit 1; }
  done
else
  # Podman login with an ACR token (no Docker needed).
  az acr login -n "${registry%%.*}" --expose-token --output tsv --query accessToken |
    $PODMAN login "$registry" -u 00000000-0000-0000-0000-000000000000 --password-stdin
  $PODMAN build -t "$registry/$NAME-backend:$tag" -f "$root/backend/Containerfile" "$root/backend"
  $PODMAN build -t "$registry/$NAME-frontend:$tag" -f "$root/frontend/Containerfile" \
    --build-arg NEXT_PUBLIC_API_URL="$backend_url" "$root/frontend"
  $PODMAN push "$registry/$NAME-backend:$tag"
  $PODMAN push "$registry/$NAME-frontend:$tag"
fi

TF_VAR_image_tag="$tag" terraform apply -input=false -auto-approve
echo "Deployed: $(terraform output -raw frontend_url)"
