# Phase 6B deployment runbook

Live AWS provisioning is deferred. This runbook applies after an AWS account, budget, deployment authorization, and public domain are available.

1. Select an AWS region, standard availability zone, and Canonical Ubuntu Server 24.04 LTS amd64 AMI. Confirm the AMI has Systems Manager Agent enabled. Populate the required Terraform inputs from `infra/terraform/terraform.tfvars.example`.
2. Use a least-privilege infrastructure operator identity and run a reviewed Terraform plan. For shared operation, provision a separate encrypted, access-logged, versioned state bucket with tightly scoped IAM and native S3 state locking before configuring a backend. Terraform currently uses local state, which belongs in protected storage. Never commit state, binary plans, or actual tfvars.
3. After authorized provisioning, point the domain's A record at the Elastic IPv4 output. Use the instance ID to start a Systems Manager session. Confirm `cloud-init status --wait`, inspect `/var/log/cloud-init-output.log`, and verify `systemctl status docker cloudscale-docker-firewall`.
4. Install the cloud runtime environment template as `/etc/cloudscale/cloudscale.env` with root ownership and mode 0600. Generate three independent values using `openssl rand -hex 32`. Set the public domain and trusted operator CIDRs. Configure verification mail, and add the App secrets and grants from the [GitHub App guide](github-cicd.md) if enabling CI/CD. Keep this file out of release archives and preserve the database and encryption keys across upgrades.
5. Build a source archive from a reviewed commit using `git archive --format=tar.gz --output=cloudscale.tar.gz <commit>`. Compute its SHA-256 locally and transfer the archive and expected digest through an approved channel. The activation script accepts releases installed by archive digest.

```bash
sudo bash ./release-cloudscale.sh install ./cloudscale.tar.gz <sha256>
sudo bash /opt/cloudscale/releases/<sha256>/infra/scripts/release-cloudscale.sh activate <sha256>
sudo bash /opt/cloudscale/current/infra/scripts/release-cloudscale.sh logs
sudo journalctl -u cloudscale --no-pager
```

Use the release script from the same reviewed commit for the initial installation. A successful activation sets the current release and enables systemd startup. The default stack expects a fresh database or the web Prisma migration lineage. Review the applied migration history on a copied database before migrating data from another lineage.

Check HTTPS from the operator network and verify that the platform denies access from outside it. Run the real GitHub delivery and preview checks against an authorized disposable repository before publication. Check deployment startup, persistence after reboot, logs, and a database restore on isolated infrastructure.

## Upgrade, rollback, and destroy

Install the next pinned archive, back up and verify the database and storage, then activate the new digest. Activation builds and validates the release before stopping the running web, worker and proxy to migrate. If migration or startup fails, examine Compose and systemd logs before restarting services. If the schema is backward compatible, reactivate the prior digest. For incompatible schema changes, use the tested database backup and the previous release together.

Use `systemctl stop cloudscale` for a controlled shutdown. Review a destroy plan and record backups, the encrypted root-volume ID, and the Elastic IP before authorizing destroy. Disable Terraform's termination protection setting in a reviewed update first. The root volume is retained and remains billable until separately retired. Validate recovery before deleting retained data.
