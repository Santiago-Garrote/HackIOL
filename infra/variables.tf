variable "location" {
  description = "Azure region. Allowed by the subscription policy (eastus2, northcentralus, southcentralus, mexicocentral, southafricanorth), all of which support Container Apps."
  type        = string
  default     = "eastus2"
}

variable "name" {
  description = "Prefix for every resource."
  type        = string
  default     = "hackiol"
}

variable "image_tag" {
  description = "Tag of the backend/frontend images in the registry. Empty = placeholder image (base-only apply)."
  type        = string
  default     = ""
}

variable "mcp_mode" {
  type    = string
  default = "live"
}

variable "iol_username" {
  type      = string
  sensitive = true
  default   = ""
}

variable "iol_password" {
  type      = string
  sensitive = true
  default   = ""
}

variable "anthropic_api_key" {
  type      = string
  sensitive = true
  default   = ""
}
