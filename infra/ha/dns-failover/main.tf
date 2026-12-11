# Optional managed DNS proposal. Do not apply before owner approval, zone import,
# full NS/MX/TXT/CAA/DNSSEC inventory, account/billing and forced-SNI acceptance.
terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

variable "zone_id" {
  type        = string
  description = "Approved existing Route 53 public zone; this module does not change registrar NS."
}

locals {
  entries = {
    a = { ip = "72.56.83.148", host = "api-a.prettylisavpn.com" }
    b = { ip = "62.83.149.83", host = "api-b.prettylisavpn.com" }
  }
  records = { for pair in setproduct(toset(["prettylisavpn.com", "www.prettylisavpn.com", "api.prettylisavpn.com"]), toset(["a", "b"])) : "${pair[0]}-${pair[1]}" => { name = pair[0], entry = pair[1] } }
}

resource "aws_route53_record" "direct" {
  for_each = local.entries
  zone_id  = var.zone_id
  name     = each.value.host
  type     = "A"
  ttl      = 60
  records  = [each.value.ip]
}

resource "aws_route53_health_check" "entry" {
  for_each          = local.entries
  ip_address        = each.value.ip
  fqdn              = each.value.host
  port              = 443
  type              = "HTTPS_STR_MATCH"
  resource_path     = "/ready"
  search_string     = "ready"
  enable_sni        = true
  failure_threshold = 3
  request_interval  = 30
  tags              = { Name = "PrettyLisaVPN-entry-${each.key}" }
}

resource "aws_route53_record" "common" {
  for_each        = local.records
  zone_id         = var.zone_id
  name            = each.value.name
  type            = "A"
  ttl             = 60
  records         = [local.entries[each.value.entry].ip]
  set_identifier  = "PrettyLisaVPN-${each.value.entry}"
  health_check_id = aws_route53_health_check.entry[each.value.entry].id
  weighted_routing_policy { weight = 1 }
}
