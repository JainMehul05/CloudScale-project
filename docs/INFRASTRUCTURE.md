# Infrastructure Overview (Phase 6A / 6B)

CloudScale's AWS deployment design lives under `infra/terraform/` and `infra/scripts/`.

## What Is Included (Phase 6A — Offline Verified)

- **Networking:** Dedicated VPC, restricted ingress Security Group (HTTPS only), controlled egress.
- **Compute & Access:** Single-node EC2 instance with mandatory **IMDSv2**, encrypted EBS volumes, least-privilege IAM instance profile, and **AWS Systems Manager (Session Manager)** instead of open SSH.
- **Activation Scripts:** `infra/scripts/bootstrap-cloudscale.sh`, `release-cloudscale.sh`, and `check-compose.sh` for repeatable image integrity and Compose policy checks.
- **Tests:** `infra/terraform/tests/cloudscale.tftest.hcl` covering network/firewall, compute/IAM, custom dev networks, and invalid input rejections (**8/8 passing** offline with Terraform `v1.13.5`).

## Offline Validation

```powershell
Push-Location infra/terraform
terraform fmt -check -recursive
terraform init -backend=false -plugin-dir="D:\CloudScale-workspace\terraform-cache"
terraform validate
terraform test
Pop-Location
```

## Phase 6B Status

Actual AWS provisioning has **not** been executed. No billable cloud resources should be created without explicit operator approval. Follow [phase6a-aws.md](phase6a-aws.md) and [phase6b-aws-deployment.md](phase6b-aws-deployment.md) when preparing a real cloud environment.
