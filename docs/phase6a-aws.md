# Phase 6A AWS reference architecture

```mermaid
flowchart LR
    GitHub -->|Signed POST| edge["Elastic IP / HTTPS Caddy"]
    Operator -->|Allowlisted HTTPS| edge
    Admin -->|Session Manager| ssm
    subgraph host["Ubuntu EC2 host"]
      ssm["SSM Agent"]
      edge -->|Ingress bridge| web["CloudScale web"]
      web <-->|Control-plane bridge| pg["PostgreSQL"]
      web <-->|BullMQ| redis["Redis"]
      redis --> worker["CloudScale worker"]
      worker -->|Local Docker socket| runtime["Docker build and runtime"]
      web -->|Workload bridge| workload["Application containers"]
      runtime --> workload
      pg --- storage["Encrypted gp3 and named volumes"]
      redis --- storage
      edge --- storage
    end
```

## Network and access

- Terraform creates a VPC, a public subnet, an internet gateway and route, one security group, and one x86-64 EC2 instance. The instance uses an Elastic IPv4 address for DNS. Managed databases, NAT gateways, load balancers, and private subnets are outside this single-host design.
- The security group exposes TCP 80 for ACME and redirects, plus configurable TCP 443 ingress. It permits outbound TCP 80 and 443 for package repositories, registries, GitHub, ACME, and Systems Manager. Database, Redis, application, SSH and Docker TCP ports are absent from public ingress. The cloud Compose override removes direct port publication for the web, PostgreSQL, and Redis services.
- Caddy enforces operator CIDRs on platform routes. Its public application exception is the exact GitHub webhook POST path. CloudScale verifies the webhook signature and deduplicates the delivery. Caddy supplies the client address used by the app's IP rate limiter.
- The EC2 profile attaches only the AWS-managed Systems Manager core policy. Configure equivalent Session Manager authorization for operator identities separately. The instance has no SSH key and defaults to termination protection. IMDSv2 requires one network hop and IPv6 metadata is disabled. Host bootstrap also drops forwarded container traffic to IPv4 metadata in `DOCKER-USER`. [Systems Manager policy reference](https://docs.aws.amazon.com/aws-managed-policy/latest/reference/AmazonSSMManagedInstanceCore.html)

## Trusted deployment model

Web and worker retain local Docker socket access for lifecycle operations and builds. The proxy and application containers receive no socket mount. The worker and web share a workload bridge for health checks and workload routing. Containers on that bridge can address services attached to it. Docker access and same-host kernel exposure make this suitable for trusted operators and repositories. Use stronger host and workload isolation before admitting arbitrary tenants or code.

## Runtime and storage

Cloud-init installs Ubuntu-maintained Docker Engine and Compose v2 packages. Release activation verifies the installed Compose version, runtime configuration, and Caddy configuration, tags the platform images by release SHA-256, applies the web Prisma migration lineage, and starts services. Candidate builds leave the active release's image tags intact. Systemd provides startup and controlled shutdown. Diagnostic logs are available through Compose and the systemd journal. Docker log rotation bounds platform service log growth.

Runtime secrets belong in a root-owned mode-0600 file outside the repository. The Terraform configuration accepts no runtime credentials. Terraform state still contains AWS resource metadata, tags and bootstrap user data. Store it as sensitive infrastructure data. Git excludes local Terraform state, plan files, and variable files, and includes the signed provider checksums.

The encrypted gp3 root volume holds the persistent PostgreSQL, Redis AOF, and Caddy named volumes, as well as image layers. Terraform retains it at termination. Record its output ID, back up PostgreSQL with database-aware backups, and plan periodic encrypted EBS snapshots and a restore drill. Detached volumes, snapshots, compute, outbound transfer, and public IPv4 may incur charges. The design uses a single modest EC2 host and no always-on NAT or load balancer.

## Local verification

```powershell
.\infra\scripts\Test-Infrastructure.ps1
.\infra\scripts\Test-CloudCompose.ps1
```

The first command validates Terraform and runs mocked network, IAM, compute, storage, tagging, and input contracts. The second builds the actual stack, migrates a disposable database, exercises HTTPS with a local test CA, checks operator and webhook routing, restarts the worker, and tears down its isolated resources. GitHub Actions validates the lockfile, Terraform policies, bootstrap syntax, and rendered Compose policy on Ubuntu. Live cloud-init, SSM connectivity, public DNS/ACME, AWS billing, and volume restore remain Phase 6B checks.

## D: workspace and Docker Desktop

Set `TEMP`, `TMP`, and `npm_config_cache` per shell to the matching directories under `D:\CloudScale-workspace`. That scratch root also holds Terraform provider and working data, regression logs, and disposable Chrome/Edge profiles. The Git working tree remains on D:. Docker image layers still use Docker Desktop's configured Linux disk. Windows tools may still write system data to C:.

Inspect Docker images, containers, networks, volumes, and build cache before cleanup. Teardown targets test-owned resources verified by their unique Compose project. Preserve persistent database volumes and unknown resources. To relocate the WSL2 disk, plan downtime and a recoverable backup, then check **Settings → Resources → Advanced → Disk image location**. If your Docker Desktop build offers the setting, select an empty directory on D: and apply the change. Verify the Linux engine and the recorded test and development volume inventory after restart. [Docker Desktop settings](https://docs.docker.com/desktop/settings-and-maintenance/settings/) · [Docker Desktop backup and restore](https://docs.docker.com/desktop/settings-and-maintenance/backup-and-restore/)
