# Security Policy

## Reporting a Vulnerability

Please do **not** open a public GitHub issue for security vulnerabilities.

Instead, report potential issues privately via GitHub Security Advisories on [`JainMehul05/CloudScale-project`](https://github.com/JainMehul05/CloudScale-project/security/advisories/new) or contact the repository maintainer directly.

Please include:
- A clear description of the issue and affected component (`apps/web`, `apps/worker`, `infra/`, etc.).
- Minimal reproduction steps (against an isolated local fixture whenever possible).
- Potential impact and any suggested remediation.

## Scope & Known Limitations

CloudScale is a self-hosted deployment platform. Please review [docs/SECURITY.md](docs/SECURITY.md) for documented security boundaries (including worker Docker socket exposure in `trusted-local` mode, historical Git artifact notes, and current `npm audit` status) before reporting already-documented design constraints.
