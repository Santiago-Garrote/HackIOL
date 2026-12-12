output "frontend_url" {
  value = local.frontend_url
}

output "backend_url" {
  value = local.backend_url
}

output "registry" {
  value = azurerm_container_registry.acr.login_server
}

output "resource_group" {
  value = azurerm_resource_group.rg.name
}
