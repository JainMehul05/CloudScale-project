output "instance_id" {
  value       = aws_instance.host.id
  description = "EC2 ID for Systems Manager Session Manager."
}

output "public_ipv4" {
  value       = aws_eip.host.public_ip
  description = "Elastic IPv4 address for the future CloudScale domain's A record."
}

output "root_volume_id" {
  value       = one(aws_instance.host.root_block_device).volume_id
  description = "Retained EC2 root volume ID for snapshots and recovery."
}

output "subnet_cidr" {
  value       = aws_subnet.public.cidr_block
  description = "Computed public subnet CIDR."
}
