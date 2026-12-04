# Phase 6A Terraform

This root models one CloudScale deployment host in a commercial AWS region. Network resources are in `network.tf`. The EC2 instance, Elastic IP, and SSM instance profile are in `compute.tf`. One root keeps the network and host lifecycle in one state while the stack has a single deployment target.

Install Terraform 1.13.x and use the committed AWS provider lockfile. On Windows, the validation runner keeps provider downloads, working data, and temporary files on D:.

```powershell
.\infra\scripts\Test-Infrastructure.ps1
```

Equivalent commands from this directory:

```bash
terraform fmt -check -recursive
terraform init -backend=false -input=false -lockfile=readonly
terraform validate
terraform test
```

Initialization downloads the locked provider from the public Terraform registry. Every test uses the mocked AWS provider. Two tests use Terraform's in-memory mock apply to inspect computed resource relationships. The suite needs no AWS credentials and makes no AWS API requests. [HashiCorp provider mocking documentation](https://developer.hashicorp.com/terraform/language/tests/mocking)

See the [architecture and security guide](../../docs/phase6a-aws.md) and the [future deployment runbook](../../docs/phase6b-aws-deployment.md).
