# GitHub CI/CD

CloudScale accepts signed GitHub events, records them in PostgreSQL, and reconciles them into deployments using the same BullMQ queue and Docker worker as manual deployments.

## Configure a GitHub App

1. Register a GitHub App and set its webhook URL to `https://<your-cloudscale-host>/api/github/webhook`. Use HTTPS with a trusted certificate and a randomly generated webhook secret of at least 32 characters.
2. Set repository permissions to **Contents: read** and **Pull requests: read** for previews. **Metadata: read** is provided by GitHub. To publish statuses, add **Commit statuses: write**. Subscribe to **Push** and **Pull request** events. GitHub also sends app installation lifecycle events.
3. Install the app on the specific repositories CloudScale should deploy. Copy the app ID, installation ID, and private key into the instance's secret store. The GitHub installation ID appears in its settings URL.
4. Grant the installation to the corresponding verified CloudScale account using its immutable `User.id`. The instance administrator supplies a JSON mapping in `GITHUB_INSTALLATION_GRANTS`, for example `{"cloudscale-user-id":["123456"]}`. Only administrators manage this mapping.
5. Apply the forward migration for the existing database lineage, then restart web and worker with the configuration below. Open the project's **Settings → GitHub**, select a granted installation and repository, choose the production branch, and enable pushes, previews, or both.

| Setting | Process | Purpose |
| --- | --- | --- |
| `GITHUB_APP_ID` | Web and worker | App ID used to sign GitHub JWTs |
| `GITHUB_APP_PRIVATE_KEY` | Web and worker | PEM signing key. Literal `\n` escapes are accepted |
| `GITHUB_INSTALLATION_GRANTS` | Web and worker | JSON mapping from CloudScale user IDs to string installation IDs |
| `GITHUB_WEBHOOK_SECRET` | Web | Shared webhook signing secret |
| `GITHUB_REPORT_STATUSES` | Worker | Set to `true` to publish commit statuses |
| `NEXTAUTH_URL` | Web and worker | Public CloudScale URL. The worker requires HTTPS for GitHub status links |

GitHub's [installation token documentation](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app) and [webhook validation guide](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries) describe the provider contracts.

## Deployment behavior

- Pushes are accepted for the configured production branch. The worker confirms that GitHub still reports the signed commit as the live branch tip, then fetches and verifies that specific SHA.
- Preview builds use the current head of a same-repository PR. Fork previews are disabled. PR close or merge retires workloads for only that project and PR. Reopening can create a new preview.
- A newer candidate supersedes active older GitHub builds in the same deployment scope. A healthy GitHub workload stays up until its replacement passes health checks. A failed or superseded build cannot replace it. Production and individual pull requests have separate scopes.
- The preview receives only variables explicitly configured for **Preview**. Production builds receive only **Production** variables. GitHub credentials are generated on demand and stay out of repository URLs, Docker build inputs, workload environments, and user-facing logs.
- GitHub builds accept a Dockerfile inside the configured repository-relative build context, a container port, an HTTP health path, and resource ceilings. The health path must return a successful HTTP status. The build context excludes symbolic links, Git metadata, dependencies, and local environment files. It is capped at 128 MiB and 50,000 files.
- The worker uses dynamically assigned host ports. The dashboard opens GitHub workloads using an authenticated, deployment-specific route. The Compose setup publishes the Docker workload ports on host loopback and uses a separate bridge for workload traffic.
- Disconnect or installation access loss cancels in-flight GitHub builds and retires previews. Healthy production workloads remain available for explicit lifecycle management. Docker removal is retried and verifies container ownership labels.
- With status reporting enabled, GitHub receives pending, success, failure, cancellation, and supersession states as applicable. CloudScale links to the authenticated deployment page, where owners can open the workload and logs. Status API retries run independently from deployment success.

## Delivery troubleshooting

- HTTP 401 indicates a missing or invalid GitHub signature. HTTP 413 indicates a body over 1 MiB. HTTP 503 indicates a missing webhook secret or failed persistence. Correct the problem and redeliver in GitHub.
- HTTP 202 means CloudScale persisted the signed event. Authorization and branch or PR eligibility are evaluated asynchronously. Unsupported events and tag or branch-deletion pushes receive 204. The worker reuses deployment IDs as BullMQ job IDs.
- Failed processing is retried with bounded backoff. Operators can check `GitHubDelivery.lastError`, `attempts`, and `processedAt` using a privileged database connection. Investigate the cause before resetting an exhausted row's attempts and retry time.
- App permissions, installation grants, and repository access must agree. After changing installation access, reconnect if CloudScale retired the old connection. A repository rename can also require reconnecting to refresh its canonical name.

## Verification

Run `.\scripts\Test-Phase4.ps1 -Suite Phase5` on Windows with Docker Desktop. The suite signs real HTTP requests and exercises disposable PostgreSQL, Redis, local Git, Linux Docker builds, and preview teardown. Its GitHub API is simulated using a test-only loader. Use `-Suite Phase5Browser` to also verify repository selection, settings persistence, and disconnect in Chromium.

To verify the live provider, use a disposable repository covered by the configured installation. Push two distinct commits to the configured production branch. Open, update, close, and reopen a same-repository PR. Confirm GitHub delivery responses and commit statuses, then match the SHAs and workload responses in the dashboard. Remove access to the fixture repository to verify revocation handling.

## Host boundaries

Use a dedicated Docker host or VM for CloudScale. The platform processes have Docker socket access, and Dockerfiles can execute repository code during the build. The workload bridge separates traffic from the database network. Workloads on the same bridge can still reach one another. Treat the host as a shared trust domain, use trusted repositories and contributors, and apply network and egress controls at the infrastructure boundary.
