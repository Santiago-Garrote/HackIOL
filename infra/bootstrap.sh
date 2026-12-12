#!/usr/bin/env bash
# Creates the Terraform state backend (resource group + storage account + tfstate container).
# Idempotent. The only thing not managed by Terraform: it has to exist before `terraform init`.
# Needs `az login`. Prints nothing secret.
set -euo pipefail
LOCATION="${LOCATION:-eastus2}"
RG="${STATE_RG:-hackiol-tfstate-rg}"
SA="${STATE_SA:-hackioltfstate$(az account show --query id -o tsv | tr -d - | cut -c1-8)}"

az group create -n "$RG" -l "$LOCATION" -o none
az storage account show -n "$SA" -g "$RG" -o none 2>/dev/null ||
  az storage account create -n "$SA" -g "$RG" -l "$LOCATION" --sku Standard_LRS --min-tls-version TLS1_2 -o none
az storage container create --account-name "$SA" -n tfstate --auth-mode login -o none
echo "$RG $SA"
