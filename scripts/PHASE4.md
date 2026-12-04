# Phase 4 integration run

For the Phases 1–3 gate run `.\scripts\Test-Phase4.ps1 -Suite Core` from the repository root. Core runs fresh and historical migrations, a deliberately broken fixture build, worker interruption and stalled-job recovery, Redis restart, queue reconciliation, ownership, SSE, and Docker lifecycle checks. It finishes after the host workload response and isolated teardown. Full also runs browser acceptance.

Use Windows PowerShell 5.1 from the CloudScale repository root. The default run creates and commits a temporary Git repository from the two bundled fixture files. The test worker maps the fixture URL to that read-only repository using a process-local Git configuration. GitHub access is only needed when an explicit repository is supplied.

```powershell
.\scripts\Test-Phase4.ps1
```

To verify an actual GitHub clone, pass `-Repository` with the HTTPS URL of a trusted public fixture and optionally `-Branch`. The fixture must serve HTTP 200 at both `/` and `/health`, with `{"status":"healthy"}` at `/health`.

Each run generates a new Compose project, database volume, private service network, workload network, local mail sink, and disposable credentials. PostgreSQL, Redis, and mail have no published ports. Docker allocates localhost ports for web and workloads. Lifecycle actions are checked through the API. The final workload is fetched from Windows before cleanup. The worker and web use the existing Docker socket, so use a controlled fixture.

The script applies and lists the web migration lineage against a fresh PostgreSQL database. It registers and verifies two accounts, checks API sign-in and a cross-tenant status denial, checks Redis, builds and probes the fixture through the worker, and checks both proxy and host URLs. It opens SSE twice to check persisted history and new Redis events after reconnect. It checks stop, start, restart, and delete. It reports an error at the first failed assertion.

The runner applies the pre-Phase-4 migrations for the web and worker lineages in separate disposable databases. It seeds a user, injects a failing statement into a temporary copy of the transactional Phase 4 migration, and checks that PostgreSQL rolled back the new enum. It then resolves the failed migration, applies the original migration twice, checks status, and verifies that the user and account defaults survive.

## Release evidence

Use `-Suite BrowserAuth` to check fresh guest access, cookie removal, and the Sign Out button. Use `-Suite Browser` to add browser-based project creation, validation, persisted logs and deployment lifecycle checks. The bundled fixture also verifies workload credential and origin isolation. Both modes seed a fresh isolated stack and omit historical migration replay and the Redis outage exercise. The default suite runs those checks as well.

The runner starts installed Microsoft Edge headlessly with a fresh temporary profile after the API checks. It opens a protected page as a guest, signs in with the verified fixture account, finds that run's project in the dashboard, and checks access again after clearing the session.

| Phase | Implementation and evidence | Final revision gate |
| --- | --- | --- |
| 1 Foundation | Compose and Prisma. Core and Full exercise Linux builds, fresh migrations and historical rollback for both migration lineages. | Rerun Full on Windows Docker Desktop. |
| 2 Deployment | Worker, BullMQ and bundled Git fixture. Core and Full exercise builds, failure recovery, worker redelivery and workload routing. | Rerun Full. |
| 3 Lifecycle | Deployment API and Docker ownership checks. Core and Full exercise stop, start, restart, delete and isolated teardown. | Rerun Full. |
| 4 SaaS | NextAuth, dashboard, project APIs, SSE and Chromium tests. The previous Windows log ended with PASS Phase 4 integration and isolated teardown. | Rerun Full on the release candidate. |

The Redis check interrupts Redis before a new deployment while leaving the worker running. The reconciliation check inserts a deployment without submitting a queue job, then checks that it runs with one validation entry. The bundled fixture checks that the dashboard proxy strips credential headers, blocks the workload's cookie, and sends a sandbox policy.

Cleanup targets the generated Compose project and its workload label. A successful run ends with `PASS Phase 4 integration and isolated teardown`. If execution is forcibly interrupted, find the printed project name and probe only that run before cleanup.

```powershell
$run = 'PASTE-THE-PRINTED-cloudscale-phase4-PROJECT-NAME'
if ($run -notmatch '^cloudscale-phase4-[a-f0-9]{12}$') { throw 'Invalid test project name' }
$folder = Join-Path ([IO.Path]::GetTempPath()) $run
$compose = Join-Path $folder 'compose.json'
$envFile = Join-Path $folder 'empty.env'
if (!(Test-Path -LiteralPath $compose)) { throw 'Run definition missing' }
docker --context desktop-linux compose --env-file $envFile -p $run -f $compose stop worker
$containers = @(docker --context desktop-linux ps -aq --no-trunc --filter "label=cloudscale.testRun=$run")
if ($LASTEXITCODE -ne 0 -or @($containers | Where-Object { $_ -cnotmatch '^[a-f0-9]{64}$' }).Count -gt 0) { throw 'Container listing failed validation' }
foreach ($containerId in $containers) { docker --context desktop-linux rm -f $containerId }
docker --context desktop-linux compose --env-file $envFile -p $run -f $compose down --volumes
docker --context desktop-linux image rm "${run}-web:latest" "${run}-worker:latest"
$images = @(docker --context desktop-linux image ls -q --no-trunc --filter "label=cloudscale.testRun=$run")
if ($LASTEXITCODE -ne 0 -or @($images | Where-Object { $_ -cnotmatch '^sha256:[a-f0-9]{64}$' }).Count -gt 0) { throw 'Image listing failed validation' }
foreach ($imageId in ($images | Sort-Object -Unique)) {
    $raw = docker --context desktop-linux image inspect --format '{{json .}}' $imageId
    if ($LASTEXITCODE -ne 0) { throw "Image inspection failed for $imageId" }
    $image = $raw | ConvertFrom-Json
    $labels = $image.Config.Labels
    $projectId = $labels.'cloudscale.projectId'
    $deploymentId = $labels.'cloudscale.deploymentId'
    if ($labels.'cloudscale.testRun' -cne $run -or
        $projectId -cnotmatch '^[a-f0-9-]{36}$' -or $deploymentId -cnotmatch '^[a-f0-9-]{36}$') {
        Write-Warning "Leaving image $imageId in place because the workload tag cannot be verified."
        continue
    }
    $tag = "cloudscale/${projectId}:${deploymentId}"
    if ($image.RepoTags -ccontains $tag) {
        docker --context desktop-linux image rm $tag
        if ($LASTEXITCODE -ne 0) { throw "Image tag removal failed for $tag" }
    }
}
```
