locals {
  rg           = "${var.name}-rg"
  placeholder  = "mcr.microsoft.com/k8se/quickstart:latest"
  backend_img  = var.image_tag == "" ? local.placeholder : "${azurerm_container_registry.acr.login_server}/${var.name}-backend:${var.image_tag}"
  frontend_img = var.image_tag == "" ? local.placeholder : "${azurerm_container_registry.acr.login_server}/${var.name}-frontend:${var.image_tag}"
  # Container Apps FQDNs are <app>.<env default domain>, known once the env exists.
  backend_url  = "https://${var.name}-backend.${azurerm_container_app_environment.env.default_domain}"
  frontend_url = "https://${var.name}-frontend.${azurerm_container_app_environment.env.default_domain}"
}

resource "azurerm_resource_group" "rg" {
  name     = local.rg
  location = var.location
}

# App storage: IOL token and traces (the same account also holds the tfstate container, see bootstrap.sh).
resource "azurerm_storage_account" "app" {
  name                     = "${var.name}${random_string.sa.result}"
  resource_group_name      = azurerm_resource_group.rg.name
  location                 = azurerm_resource_group.rg.location
  account_tier             = "Standard"
  account_replication_type = "LRS"
  min_tls_version          = "TLS1_2"
}

resource "random_string" "sa" {
  length  = 6
  upper   = false
  special = false
}

resource "azurerm_storage_container" "traces" {
  name                  = "traces"
  storage_account_id    = azurerm_storage_account.app.id
  container_access_type = "private"
}

resource "azurerm_storage_container" "token" {
  name                  = "token"
  storage_account_id    = azurerm_storage_account.app.id
  container_access_type = "private"
}

resource "azurerm_storage_container" "state" {
  name                  = "state"
  storage_account_id    = azurerm_storage_account.app.id
  container_access_type = "private"
}

resource "azurerm_container_registry" "acr" {
  name                = "${var.name}${random_string.sa.result}"
  resource_group_name = azurerm_resource_group.rg.name
  location            = azurerm_resource_group.rg.location
  sku                 = "Basic"
  admin_enabled       = true
}

resource "azurerm_container_app_environment" "env" {
  name                = "${var.name}-env"
  resource_group_name = azurerm_resource_group.rg.name
  location            = azurerm_resource_group.rg.location
}

resource "azurerm_container_app" "backend" {
  name                         = "${var.name}-backend"
  resource_group_name          = azurerm_resource_group.rg.name
  container_app_environment_id = azurerm_container_app_environment.env.id
  revision_mode                = "Single"

  registry {
    server               = azurerm_container_registry.acr.login_server
    username             = azurerm_container_registry.acr.admin_username
    password_secret_name = "acr-password"
  }

  secret {
    name  = "acr-password"
    value = azurerm_container_registry.acr.admin_password
  }
  secret {
    name  = "storage-conn"
    value = azurerm_storage_account.app.primary_connection_string
  }
  secret {
    name  = "iol-username"
    value = var.iol_username == "" ? "unset" : var.iol_username
  }
  secret {
    name  = "iol-password"
    value = var.iol_password == "" ? "unset" : var.iol_password
  }
  secret {
    name  = "anthropic-key"
    value = var.anthropic_api_key == "" ? "unset" : var.anthropic_api_key
  }

  ingress {
    external_enabled = true
    target_port      = var.image_tag == "" ? 80 : 8000
    traffic_weight {
      latest_revision = true
      percentage      = 100
    }
  }

  template {
    min_replicas = 1
    max_replicas = 1
    container {
      name   = "backend"
      image  = local.backend_img
      cpu    = 0.5
      memory = "1Gi"

      env {
        name  = "PORT"
        value = "8000"
      }
      env {
        name  = "CORS_ORIGIN"
        value = local.frontend_url
      }
      # Botón "Conectar IOL": callback OAuth en <backend>/mcp/callback y vuelta al front.
      env {
        name  = "PUBLIC_BACKEND_URL"
        value = local.backend_url
      }
      env {
        name  = "FRONTEND_URL"
        value = local.frontend_url
      }
      env {
        name  = "MCP_TOKEN_STORE"
        value = "azure-blob"
      }
      env {
        name  = "TOKEN_CONTAINER"
        value = azurerm_storage_container.token.name
      }
      env {
        name  = "TRACE_CONTAINER"
        value = azurerm_storage_container.traces.name
      }
      env {
        name  = "STATE_CONTAINER"
        value = azurerm_storage_container.state.name
      }
      env {
        name        = "AZURE_STORAGE_CONNECTION_STRING"
        secret_name = "storage-conn"
      }
      env {
        name        = "IOL_USERNAME"
        secret_name = "iol-username"
      }
      env {
        name        = "IOL_PASSWORD"
        secret_name = "iol-password"
      }
      env {
        name        = "ANTHROPIC_API_KEY"
        secret_name = "anthropic-key"
      }
    }
  }
}

# The frontend inlines NEXT_PUBLIC_API_URL at build time (see deploy.sh), so it needs no runtime env.
resource "azurerm_container_app" "frontend" {
  name                         = "${var.name}-frontend"
  resource_group_name          = azurerm_resource_group.rg.name
  container_app_environment_id = azurerm_container_app_environment.env.id
  revision_mode                = "Single"

  registry {
    server               = azurerm_container_registry.acr.login_server
    username             = azurerm_container_registry.acr.admin_username
    password_secret_name = "acr-password"
  }

  secret {
    name  = "acr-password"
    value = azurerm_container_registry.acr.admin_password
  }

  ingress {
    external_enabled = true
    target_port      = var.image_tag == "" ? 80 : 3000
    traffic_weight {
      latest_revision = true
      percentage      = 100
    }
  }

  template {
    min_replicas = 1
    max_replicas = 1
    container {
      name   = "frontend"
      image  = local.frontend_img
      cpu    = 0.5
      memory = "1Gi"
    }
  }
}
