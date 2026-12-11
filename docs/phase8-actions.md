# Reviewing deployment actions

The Copilot offers a rebuild of the selected GitHub production revision and a rollback to an eligible earlier successful revision. Both create a new production deployment. A rollback checks out the full Git commit and builds it again. The prior Docker image can already have been removed. Mutable dependencies or base image tags may change the bytes of a rebuilt image.

Review the source deployment, full SHA, project, operation and consequences before approving. A rebuild uses the original GitHub build settings and the production environment available when the worker starts the container. Code rollback leaves databases, migrations, environment variable history and external services untouched. Verify application compatibility with current data before approval. Avoid editing configuration while a replacement is building.

## Eligibility and approval

- Only the owner of the latest active GitHub production deployment can propose an action. Its state must be RUNNING, STOPPED or FAILED. The current installation grant, connection, repository identity and production ref must match. Manual deployments and pull request previews are excluded.
- A rollback source must belong to the same project, connection, ref and environment, have a different immutable SHA, and have completed successfully. A superseded deployment can qualify after resource cleanup. A failed source cannot qualify.
- The authenticated options endpoint accepts only a deployment ID. The proposal endpoint takes the deployment ID, action and source deployment ID. The server resolves the revision and settings. A model answer or chat message cannot authorize, queue or run a deployment.
- Proposals expire in five minutes. A signed confirmation binds the user, project, exact target, source, operation, revision, state fingerprint and expiration. The fingerprint covers the session version, connection, deployment state, source settings and production variable versions. Never log a confirmation token.
- Approval checks the source commit through the current GitHub installation. A missing revision or revoked grant prevents execution. The server reacquires the project lock used by GitHub reconciliation and worker promotion, revalidates the state, and atomically claims the proposal, saves the audit event and creates one QUEUED deployment. Either approval or rejection consumes the proposal. Concurrent approvals for a superseded target fail.
- The worker's recovery scan picks up queued deployments after approximately 15–20 seconds. The prior running production workload stays active while the replacement builds and passes its health check. A failing replacement stays FAILED. Its logs are available on the deployment page. A subsequent authorized push may supersede a queued replacement.
- The status endpoint checks the saved result deployment, ownership, project and revision. RUNNING requires completed startup and a recorded container. This is the worker's persisted result. Check the workload and monitoring when investigating subsequent service degradation.

Proposal metadata older than seven days past expiry is removed on the user's next proposal. Deleting its owner, target deployment or project cascades to the proposal. The audit trail contains identifiers and operation decisions separately from conversations.

## Local verification

Run from the repository root with Docker Desktop available. The first command exercises the policy and route boundary. The second runs the isolated GitHub simulator, real worker, PostgreSQL, Redis and Docker workloads.

```powershell
npm test --workspace=web -- src/lib/copilot/actions.test.ts
.\scripts\Test-Phase4.ps1 -Suite Phase5
```

The fixture checks rejection, altered approvals, another user's requests, unsupported targets, missing revisions, concurrent approvals, single-use semantics, SHA-pinned rebuild after image removal, the HTTP result, stale configuration and audit records. It sets a temporary variable in its own project to make a replacement return HTTP 503 on its health endpoint. It verifies the prior workload still answers and removes that variable in a finally block. The runner owns teardown of its isolated project. No live GitHub App is needed for this fixture.
