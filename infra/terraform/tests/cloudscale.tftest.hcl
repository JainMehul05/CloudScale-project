mock_provider "aws" {
  mock_resource "aws_instance" {
    defaults = {
      id = "i-0123456789abcdef0"
    }
  }

  mock_resource "aws_eip" {
    defaults = {
      public_ip = "192.0.2.25"
    }
  }
}

variables {
  ami_id            = "ami-0123456789abcdef0"
  availability_zone = "us-east-1a"
}

run "network_and_firewall" {
  # Computed provider identifiers are available after an in-memory mock apply.
  command = apply

  assert {
    condition     = aws_vpc.main.enable_dns_hostnames && aws_vpc.main.enable_dns_support && output.subnet_cidr == "10.42.0.0/20" && !aws_subnet.public.map_public_ip_on_launch
    error_message = "The dedicated public subnet must have the expected CIDR and avoid implicit instance addresses."
  }

  assert {
    condition     = aws_route_table_association.public.route_table_id == aws_route_table.public.id && aws_route.public.gateway_id == aws_internet_gateway.public.id && aws_route.public.destination_cidr_block == "0.0.0.0/0"
    error_message = "The public subnet must use the intended internet route."
  }

  assert {
    condition     = toset([for rule in aws_security_group.host.ingress : "${rule.protocol}:${rule.from_port}:${rule.to_port}"]) == toset(["tcp:80:80", "tcp:443:443"])
    error_message = "Only the reverse proxy ports may be open inbound."
  }

  assert {
    condition     = toset([for rule in aws_security_group.host.egress : "${rule.protocol}:${rule.from_port}:${rule.to_port}"]) == toset(["tcp:80:80", "tcp:443:443"])
    error_message = "Outbound must be limited to HTTP and HTTPS."
  }
}

run "compute_and_iam" {
  command = apply

  assert {
    condition     = one(aws_instance.host.metadata_options).http_tokens == "required" && one(aws_instance.host.metadata_options).http_put_response_hop_limit == 1 && one(aws_instance.host.metadata_options).http_protocol_ipv6 == "disabled"
    error_message = "The instance must enforce IMDSv2 with a single hop and an IPv4-only metadata endpoint."
  }

  assert {
    condition     = aws_instance.host.disable_api_termination && one(aws_instance.host.root_block_device).encrypted && !one(aws_instance.host.root_block_device).delete_on_termination && one(aws_instance.host.root_block_device).volume_size == 60
    error_message = "The host must use encrypted, retained storage and default termination protection."
  }

  assert {
    condition     = aws_instance.host.iam_instance_profile == aws_iam_instance_profile.host.name && aws_iam_role_policy_attachment.ssm.policy_arn == "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore" && one(jsondecode(aws_iam_role.host.assume_role_policy).Statement).Principal.Service == "ec2.amazonaws.com"
    error_message = "The host must use EC2-only trust and the scoped SSM policy."
  }

  assert {
    condition     = aws_instance.host.volume_tags.Project == "CloudScale" && aws_eip.host.instance == output.instance_id && output.public_ipv4 == "192.0.2.25"
    error_message = "The host outputs and durable storage tags must follow the contract."
  }
}

run "custom_development_network" {
  command = plan
  variables {
    vpc_cidr            = "172.25.0.0/20"
    https_ingress_cidrs = ["192.0.2.0/24"]
    root_volume_gib     = 80
    instance_type       = "t3a.large"
    environment         = "fixture"
  }

  assert {
    condition     = output.subnet_cidr == "172.25.0.0/24" && one([for rule in aws_security_group.host.ingress : one(rule.cidr_blocks) if rule.from_port == 443]) == "192.0.2.0/24" && aws_instance.host.tags.Name == "cloudscale-fixture" && one(aws_instance.host.root_block_device).volume_size == 80 && aws_instance.host.instance_type == "t3a.large"
    error_message = "Custom subnet, HTTPS scope, environment tags, instance type and disk size must be honored."
  }
}

run "reject_blank_ami" {
  command = plan
  variables {
    ami_id = ""
  }
  expect_failures = [var.ami_id]
}

run "reject_public_vpc" {
  command = plan
  variables {
    vpc_cidr = "203.0.0.0/16"
  }
  expect_failures = [var.vpc_cidr]
}

run "reject_noncanonical_cidr" {
  command = plan
  variables {
    vpc_cidr = "10.42.0.15/16"
  }
  expect_failures = [var.vpc_cidr]
}

run "reject_mismatched_availability_zone" {
  command = plan
  variables {
    availability_zone = "us-west-2a"
  }
  expect_failures = [var.availability_zone]
}

run "reject_invalid_host_storage_and_ingress" {
  command = plan
  variables {
    root_volume_gib     = 10
    instance_type       = "t4g.large"
    https_ingress_cidrs = ["::/0"]
  }
  expect_failures = [var.root_volume_gib, var.instance_type, var.https_ingress_cidrs]
}
