terraform {
  required_version = ">= 1.6"

  required_providers {
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.0"
    }
  }

  # State lives in the storage account created by bootstrap.sh.
  # Configured at init time: scripts pass -backend-config (see deploy.sh).
  backend "azurerm" {}
}

provider "azurerm" {
  features {}
  # Students subscriptions start with these unregistered; let Terraform register them.
  resource_providers_to_register = ["Microsoft.App", "Microsoft.ContainerRegistry"]
  # ARM_SUBSCRIPTION_ID is exported by deploy.sh from `az account show`.
}
