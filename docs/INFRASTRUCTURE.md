# Infrastructure Overview (Phase 6A / 6B)

CloudScale's AWS deployment design lives under `infra/terraform/` and `infra/scripts/`.

## What Is Included (Phase 6A — Offline Verified)

- **Networking:** Dedicated VPC, restricted ingress Security Group (HTTPS only), controlled egress.
- **Compute & Access:** Single-node EC2 instance with mandatory **IMDSv2**, encrypted EBS volumes, least-privilege IAM instance profile, and **AWS Systems Manager (Session Manager)** instead of open SSH.
- **Activation Scripts:** `infra/scripts/bootstrap-cloudscale.sh`, `release-cloudscale.sh`, and `check-compose.sh` for repeatable image integrity and Compose policy checks.
- **Tests:** `infra/terraform/tests/cloudscale.tftest.hcl` covering network/firewall, compute/IAM, custom dev networks, and invalid input rejections (**8/8 passing** offline with Terraform `v1.13.5`).

## Runtime prerequisites

The single-node Terraform output alone cannot support isolated execution. Set up separate builder and runtime Docker daemons with distinct IDs and private HTTPS endpoints. The runtime must own the release workload network and the web and worker services must reach those workloads. A standalone bridge on an unrelated remote machine will not provide this connectivity. Confirm runtime routing and network policy before activation.

Use the variables in [cloudscale.env.example](../infra/compose/cloudscale.env.example). Maintain separate read-only TLS directories with ca.pem, cert.pem and key.pem. For Linux bind mounts give the node service group read access to the keys and Redis file (for example root:1000 mode 0440, TLS directories 0750 inside a protected parent). The operator environment remains root-only 0600. Complete [Redis migration](DEVELOPMENT.md#redis-setup-and-migration) before activating an upgrade. Keep public execution disabled. Local Docker socket access remains host-equivalent even for UID 1000. Restrict trusted-local mode to reviewed workloads. Set CLOUDSCALE_DOCKER_SOCKET_GID to the numeric socket group when required. Never change socket permissions to world writable.

The local cloud Compose harness substitutes trusted-local execution and internal TLS to test routing, migrations and service recovery. Only offline policy and unit tests cover the isolated configuration. Separate hosts, private routing, certificate issuance, runtime containment and production incident drills still require deployment verification.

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
