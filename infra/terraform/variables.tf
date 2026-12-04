variable "aws_region" {
  description = "Commercial AWS region for the host."
  type        = string
  default     = "us-east-1"
  validation {
    condition     = can(regex("^(us|af|ap|ca|eu|il|me|mx|sa)-[a-z]+-[0-9]+$", var.aws_region))
    error_message = "Use a commercial AWS region name."
  }
}

variable "availability_zone" {
  description = "Availability zone in aws_region, such as us-east-1a."
  type        = string
  validation {
    condition     = can(regex("^[a-z]{2}-[a-z]+-[0-9]+[a-z]$", var.availability_zone)) && startswith(var.availability_zone, var.aws_region)
    error_message = "Use a standard availability zone in aws_region."
  }
}

variable "environment" {
  description = "Environment identifier used in names and tags."
  type        = string
  default     = "development"
  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{1,20}$", var.environment))
    error_message = "Use 2–21 lowercase ASCII letters, digits, and hyphens, starting with a letter."
  }
}

variable "vpc_cidr" {
  description = "Canonical private IPv4 VPC CIDR. Terraform assigns its first subnet four additional prefix bits."
  type        = string
  default     = "10.42.0.0/16"
  validation {
    condition = try(
      cidrhost(var.vpc_cidr, 0) == split("/", var.vpc_cidr)[0] &&
      tonumber(split("/", var.vpc_cidr)[1]) <= 24 &&
      (
        startswith(var.vpc_cidr, "10.") && tonumber(split("/", var.vpc_cidr)[1]) >= 16 ||
        startswith(var.vpc_cidr, "192.168.") && tonumber(split("/", var.vpc_cidr)[1]) >= 16 ||
        can(regex("^172[.](1[6-9]|2[0-9]|3[01])[.]", var.vpc_cidr)) && tonumber(split("/", var.vpc_cidr)[1]) >= 16
      ),
      false
    )
    error_message = "Use a canonical RFC1918 IPv4 CIDR with a /16 to /24 prefix."
  }
}

variable "ami_id" {
  description = "Pinned Canonical Ubuntu Server 24.04 LTS x86-64 AMI ID in aws_region."
  type        = string
  nullable    = false
  validation {
    condition     = can(regex("^ami-[0-9a-f]{17}$", var.ami_id))
    error_message = "Supply the region-specific AMI ID."
  }
}

variable "instance_type" {
  description = "x86-64 EC2 type sized for Docker builds."
  type        = string
  default     = "t3.large"
  validation {
    condition     = can(regex("^(t3a?|m[567]a?|c[567]a?)[.][a-z0-9]+$", var.instance_type))
    error_message = "Use a supported x86-64 T, M or C family."
  }
}

variable "root_volume_gib" {
  description = "Encrypted gp3 root storage for images and named Docker volumes."
  type        = number
  default     = 60
  validation {
    condition     = var.root_volume_gib >= 32 && var.root_volume_gib <= 512 && floor(var.root_volume_gib) == var.root_volume_gib
    error_message = "Root storage must be a whole number from 32 to 512 GiB."
  }
}

variable "https_ingress_cidrs" {
  description = "IPv4 networks allowed to reach HTTPS, including GitHub when webhooks are enabled."
  type        = set(string)
  default     = ["0.0.0.0/0"]
  validation {
    condition     = length(var.https_ingress_cidrs) > 0 && alltrue([for cidr in var.https_ingress_cidrs : can(cidrnetmask(cidr))])
    error_message = "Supply at least one valid IPv4 CIDR."
  }
}

variable "termination_protection" {
  description = "Protect the instance from accidental termination. Disable explicitly before intentional destruction."
  type        = bool
  default     = true
}
