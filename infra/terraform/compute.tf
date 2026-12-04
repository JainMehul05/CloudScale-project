resource "aws_iam_role" "host" {
  name = "${local.name}-ssm"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { Service = "ec2.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy_attachment" "ssm" {
  role       = aws_iam_role.host.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

resource "aws_iam_instance_profile" "host" {
  name = local.name
  role = aws_iam_role.host.name
}

resource "aws_instance" "host" {
  ami                         = var.ami_id
  instance_type               = var.instance_type
  subnet_id                   = aws_subnet.public.id
  associate_public_ip_address = true
  vpc_security_group_ids      = [aws_security_group.host.id]
  iam_instance_profile        = aws_iam_instance_profile.host.name
  disable_api_termination     = var.termination_protection

  metadata_options {
    http_endpoint               = "enabled"
    http_protocol_ipv6          = "disabled"
    http_tokens                 = "required"
    http_put_response_hop_limit = 1
    instance_metadata_tags      = "disabled"
  }

  root_block_device {
    encrypted             = true
    volume_type           = "gp3"
    volume_size           = var.root_volume_gib
    delete_on_termination = false
  }
  volume_tags = merge(local.tags, { Name = "${local.name}-data" })
  tags        = { Name = local.name }

  user_data = "#cloud-config\n${yamlencode({
    ssh_pwauth = false
    write_files = [{
      path        = "/usr/local/sbin/cloudscale-bootstrap"
      owner       = "root:root"
      permissions = "0750"
      encoding    = "b64"
      content     = filebase64("${path.module}/../scripts/bootstrap-cloudscale.sh")
    }]
    runcmd = [["/usr/local/sbin/cloudscale-bootstrap"]]
  })}"

  depends_on = [aws_route.public, aws_route_table_association.public, aws_iam_role_policy_attachment.ssm]
}

resource "aws_eip" "host" {
  domain   = "vpc"
  instance = aws_instance.host.id
  tags     = { Name = local.name }
}
