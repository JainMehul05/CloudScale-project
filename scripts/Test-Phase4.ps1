param(
    [ValidatePattern('^https://github\.com/[\w.-]+/[\w.-]+/?$')][string]$Repository,
    [ValidatePattern('^[a-zA-Z0-9_./-]+$')][string]$Branch = 'main',
    [ValidateSet('Full', 'Core', 'BrowserAuth', 'Browser', 'BrowserStartup', 'Phase5', 'Phase5Browser')][string]$Suite = 'Full'
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$run = 'cloudscale-phase4-' + [Guid]::NewGuid().ToString('N').Substring(0, 12)
$temp = Join-Path ([IO.Path]::GetTempPath()) $run
$compose = Join-Path $temp 'compose.json'
$envFile = Join-Path $temp 'empty.env'
$network = "$run-workloads"
$useBundledFixture = !$Repository
$runCoreChecks = $Suite -in @('Core', 'Full')
$runPhase5 = $Suite -in @('Phase5', 'Phase5Browser')
if ($runPhase5 -and (!$useBundledFixture -or $Branch -ne 'main')) {
    throw 'The Phase5 suite uses its own bundled fixture on main.'
}
if ($useBundledFixture) { $Repository = 'https://github.com/JainMehul05/cloudscale-phase4-fixture' }
$fixturePath = Join-Path $temp 'fixture'
$dockerArgs = @('--context', 'desktop-linux')
$composeArgs = $dockerArgs + @('compose', '--env-file', $envFile, '--project-name', $run, '--file', $compose)

function Invoke-CheckedDocker {
    & docker @args
    if ($LASTEXITCODE -ne 0) { throw "Docker command failed with exit code $LASTEXITCODE during $stage" }
}

function Bind-File($name, $target) {
    @{ type = 'bind'; source = (Join-Path $PSScriptRoot $name); target = $target; read_only = $true }
}

$browserScript = Join-Path $PSScriptRoot 'phase4-browser.cjs'
if ($Suite -notin @('Core', 'Phase5')) {
    $browserExe = $null
    $installRoots = @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA) | Where-Object { $_ }
    $candidates = foreach ($browserPath in @('Google\Chrome\Application\chrome.exe', 'Microsoft\Edge\Application\msedge.exe')) {
        foreach ($installRoot in $installRoots) {
            Join-Path $installRoot $browserPath
        }
    }
    foreach ($candidate in ($candidates | Select-Object -Unique)) {
        if (!(Test-Path -LiteralPath $candidate -PathType Leaf)) { continue }
        $version = (Get-Item -LiteralPath $candidate).VersionInfo.ProductVersion
        Write-Host "Checking browser $candidate (version $version)"
        & node $browserScript --smoke $candidate
        if ($LASTEXITCODE -eq 0) { $browserExe = $candidate; break }
        Write-Warning 'Browser preflight failed. Trying the next installed browser.'
    }
    if (!$browserExe) { throw 'Browser startup preflight failed. Check the browser diagnostics above.' }
    if ($Suite -eq 'BrowserStartup') { return }
}

$stage = 'Docker connectivity check'
Invoke-CheckedDocker @dockerArgs version --format '{{.Server.Version}}'
New-Item -ItemType Directory -Path $temp | Out-Null
[IO.File]::WriteAllText($envFile, '')
$dbPassword = [Guid]::NewGuid().ToString('N')
$dbUrl = "postgresql://fixture:${dbPassword}@postgres:5432/cloudscale_fixture?schema=public"
$secret = [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
$encryptionKey = [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
$socket = '/var/run/docker.sock:/var/run/docker.sock'
$settings = @{
    services = @{
        postgres = @{
            image = 'postgres:16'
            environment = @{ POSTGRES_USER = 'fixture'; POSTGRES_PASSWORD = $dbPassword; POSTGRES_DB = 'cloudscale_fixture' }
            volumes = @('database:/var/lib/postgresql/data')
            healthcheck = @{ test = @('CMD', 'pg_isready', '-U', 'fixture', '-d', 'cloudscale_fixture'); interval = '2s'; retries = 30 }
        }
        redis = @{ image = 'redis:7'; command = @('redis-server', '--save', '', '--appendonly', 'no') }
        mail = @{ image = 'node:24-alpine'; command = @('node', '/fixtures/mail.cjs'); volumes = @((Bind-File 'phase4-mail.cjs' '/fixtures/mail.cjs')) }
        web = @{
            image = "${run}-web"
            build = @{ context = $root; dockerfile = 'apps/web/Dockerfile' }
            environment = @{
                DATABASE_URL = $dbUrl; REDIS_HOST = 'redis'; NEXTAUTH_SECRET = $secret
                NEXTAUTH_URL = 'http://localhost:3000'; ENV_ENCRYPTION_KEY = $encryptionKey
                VERIFICATION_MAIL_ENDPOINT = 'http://mail:8025/send'; VERIFICATION_MAIL_FROM = 'fixture@example.test'
                DOCKER_HOST = 'unix:///var/run/docker.sock'; CLOUDSCALE_WORKLOAD_NETWORK = $network
            }
            ports = @(@{ target = 3000; host_ip = '127.0.0.1' })
            networks = @('default', 'workloads')
            volumes = @($socket, (Bind-File 'phase4-api.cjs' '/fixtures/api.cjs'))
        }
        worker = @{
            image = "${run}-worker"
            build = @{ context = $root; dockerfile = 'apps/worker/Dockerfile' }
            environment = @{
                DATABASE_URL = $dbUrl; REDIS_HOST = 'redis'; ENV_ENCRYPTION_KEY = $encryptionKey
                DOCKER_HOST = 'unix:///var/run/docker.sock'; CLOUDSCALE_WORKLOAD_NETWORK = $network
                CLOUDSCALE_TEST_RUN = $run
            }
            networks = @('default', 'workloads')
            volumes = @(
                $socket,
                @{ type = 'bind'; source = (Join-Path $root 'apps/web/prisma'); target = '/fixtures/prisma'; read_only = $true },
                @{ type = 'bind'; source = (Join-Path $root 'apps/worker/prisma'); target = '/fixtures/worker-prisma'; read_only = $true },
                (Bind-File 'phase4-migration-baseline.cjs' '/fixtures/migration-baseline.cjs')
            )
        }
    }
    networks = @{ workloads = @{ name = $network } }
    volumes = @{ database = @{} }
}
[IO.File]::WriteAllText($compose, ($settings | ConvertTo-Json -Depth 15))
$runFailed = $false

try {
    Write-Host "Running isolated Compose project $run"
    if ($useBundledFixture) {
        New-Item -ItemType Directory -Path $fixturePath | Out-Null
        foreach ($name in @('Dockerfile', 'server.cjs')) {
            Copy-Item -LiteralPath (Join-Path (Join-Path $PSScriptRoot 'phase4-fixture') $name) -Destination $fixturePath
        }
        & git -C $fixturePath init --initial-branch $Branch
        if ($LASTEXITCODE -ne 0) { throw 'Fixture Git initialization failed' }
        & git -C $fixturePath add -- Dockerfile server.cjs
        if ($LASTEXITCODE -ne 0) { throw 'Fixture Git staging failed' }
        & git -C $fixturePath -c user.name=CloudScale -c user.email=fixture@example.test -c commit.gpgsign=false -c core.hooksPath=.git/disabled-hooks commit -m 'Add Phase 4 fixture'
        if ($LASTEXITCODE -ne 0) { throw 'Fixture Git commit failed' }
        if ($runCoreChecks) {
            & git -C $fixturePath checkout -b "$run-failure"
            if ($LASTEXITCODE -ne 0) { throw 'Failure fixture branch creation failed' }
            [IO.File]::WriteAllText((Join-Path $fixturePath 'Dockerfile'), "FROM scratch`nINVALID_FIXTURE_INSTRUCTION expected`n")
            & git -C $fixturePath -c user.name=CloudScale -c user.email=fixture@example.test -c commit.gpgsign=false -c core.hooksPath=.git/disabled-hooks commit -am 'Exercise a controlled Docker build failure'
            if ($LASTEXITCODE -ne 0) { throw 'Failure fixture commit failed' }
            & git -C $fixturePath checkout $Branch
            if ($LASTEXITCODE -ne 0) { throw 'Could not restore the healthy fixture branch' }
        }
        $worker = $settings.services.worker
        $worker.volumes += @{ type = 'bind'; source = $fixturePath; target = '/fixtures/repository'; read_only = $true }
        $worker.environment.GIT_CONFIG_COUNT = '3'
        $worker.environment.GIT_CONFIG_KEY_0 = 'url.file:///fixtures/repository.insteadOf'
        $worker.environment.GIT_CONFIG_VALUE_0 = $Repository
        $worker.environment.GIT_CONFIG_KEY_1 = 'protocol.file.allow'
        $worker.environment.GIT_CONFIG_VALUE_1 = 'always'
        $worker.environment.GIT_CONFIG_KEY_2 = 'safe.directory'
        $worker.environment.GIT_CONFIG_VALUE_2 = '/fixtures/repository'
        if ($runPhase5) {
            $firstSha = (& git -C $fixturePath rev-parse HEAD).Trim()
            $fixtureServer = Join-Path $fixturePath 'server.cjs'
            [IO.File]::WriteAllText($fixtureServer, ([IO.File]::ReadAllText($fixtureServer).Replace('CloudScale Phase 4 fixture', 'CloudScale Phase 5 second revision')))
            & git -C $fixturePath -c user.name=CloudScale -c user.email=fixture@example.test -c commit.gpgsign=false -c core.hooksPath=.git/disabled-hooks commit -am 'Advance fixture commit'
            if ($LASTEXITCODE -ne 0) { throw 'Second Phase 5 fixture commit failed' }
            $secondSha = (& git -C $fixturePath rev-parse HEAD).Trim()
            if ($firstSha -cnotmatch '^[a-f0-9]{40}$' -or $secondSha -cnotmatch '^[a-f0-9]{40}$') {
                throw 'Unexpected fixture commit identity'
            }
            $gitConfig = Join-Path $temp 'github.gitconfig'
            [IO.File]::WriteAllText($gitConfig, @"
[url "file:///fixtures/repository"]
    insteadOf = $Repository.git
[protocol "file"]
    allow = always
[safe]
    directory = /fixtures/repository
"@)
            $mockState = Join-Path $temp 'github-state.json'
            $mockStatus = Join-Path $temp 'github-status.log'
            [IO.File]::WriteAllText($mockState, '{}')
            [IO.File]::WriteAllText($mockStatus, '')
            $web = $settings.services.web
            foreach ($service in @($web, $worker)) {
                $service.volumes += (Bind-File 'phase5-github-fixture.cjs' '/fixtures/github.cjs')
                $service.volumes += @{ type = 'bind'; source = $mockState; target = '/fixtures/github-state.json' }
                $service.volumes += @{ type = 'bind'; source = $mockStatus; target = '/fixtures/github-status.log' }
                $service.environment.NODE_OPTIONS = '--require=/fixtures/github.cjs'
            }
            $worker.volumes += @{ type = 'bind'; source = $gitConfig; target = '/fixtures/github.gitconfig'; read_only = $true }
            $worker.environment.GIT_CONFIG_GLOBAL = '/fixtures/github.gitconfig'
            $worker.environment.NEXTAUTH_URL = 'https://cloudscale.example.test'
            $worker.environment.GITHUB_REPORT_STATUSES = 'true'
            $web.volumes += (Bind-File 'phase5-api.cjs' '/fixtures/phase5-api.cjs')
            $web.environment.GITHUB_WEBHOOK_SECRET = $secret
        }
        [IO.File]::WriteAllText($compose, ($settings | ConvertTo-Json -Depth 15))
    }
    $stage = 'isolated stack setup and image build'
    Invoke-CheckedDocker @composeArgs config --quiet
    Invoke-CheckedDocker @composeArgs up -d --wait --wait-timeout 90 postgres redis mail
    Invoke-CheckedDocker @composeArgs --progress plain build worker
    Invoke-CheckedDocker @composeArgs --progress plain build web
    $stage = 'fresh database migration'
    Invoke-CheckedDocker @composeArgs run --rm --no-deps worker node /app/node_modules/prisma/build/index.js migrate deploy --schema /fixtures/prisma/schema.prisma
    Invoke-CheckedDocker @composeArgs run --rm --no-deps worker node /app/node_modules/prisma/build/index.js migrate status --schema /fixtures/prisma/schema.prisma
    $lineages = @()
    if ($runCoreChecks) { $lineages = @('web', 'worker') }
    foreach ($lineage in $lineages) {
        $stage = "$lineage historical migration and rollback"
        $historyDb = "cloudscale_history_$lineage"
        $historyUrl = "postgresql://fixture:${dbPassword}@postgres:5432/${historyDb}?schema=public"
        $source = if ($lineage -eq 'web') { '/fixtures/prisma' } else { '/fixtures/worker-prisma' }
        Invoke-CheckedDocker @composeArgs exec -T postgres createdb -U fixture $historyDb
        Invoke-CheckedDocker @composeArgs run --rm --no-deps -e "DATABASE_URL=$historyUrl" worker node /fixtures/migration-baseline.cjs $source
        $seed = @'
CREATE SEQUENCE phase4_fault_probe;
INSERT INTO "User" ("id", "email", "updatedAt")
VALUES ('historical-fixture', 'migration@example.test', CURRENT_TIMESTAMP);
'@
        $seed | & docker @composeArgs exec -T postgres psql -X -v ON_ERROR_STOP=1 -U fixture -d $historyDb
        if ($LASTEXITCODE -ne 0) { throw "Failed to seed $lineage migration fixture" }
        Invoke-CheckedDocker @composeArgs run --rm --no-deps -e "DATABASE_URL=$historyUrl" worker node /fixtures/migration-baseline.cjs $source --inject-failure
        $rollbackCheck = @'
SELECT is_called AND NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'Environment')
FROM phase4_fault_probe;
'@
        $rollbackVerified = $rollbackCheck | & docker @composeArgs exec -T postgres psql -X -At -v ON_ERROR_STOP=1 -U fixture -d $historyDb
        if ($LASTEXITCODE -ne 0 -or "$rollbackVerified".Trim() -ne 't') {
            throw "$lineage failed before reaching the injected fault or left a database type behind"
        }
        Invoke-CheckedDocker @composeArgs run --rm --no-deps -e "DATABASE_URL=$historyUrl" worker node /app/node_modules/prisma/build/index.js migrate resolve --rolled-back 20261121090000_phase4_foundation --schema "$source/schema.prisma"
        Invoke-CheckedDocker @composeArgs run --rm --no-deps -e "DATABASE_URL=$historyUrl" worker node /app/node_modules/prisma/build/index.js migrate deploy --schema "$source/schema.prisma"
        Invoke-CheckedDocker @composeArgs run --rm --no-deps -e "DATABASE_URL=$historyUrl" worker node /app/node_modules/prisma/build/index.js migrate deploy --schema "$source/schema.prisma"
        Invoke-CheckedDocker @composeArgs run --rm --no-deps -e "DATABASE_URL=$historyUrl" worker node /app/node_modules/prisma/build/index.js migrate status --schema "$source/schema.prisma"
        $verify = @'
SELECT count(*) FROM "User"
WHERE "id" = 'historical-fixture' AND "email" = 'migration@example.test'
AND "sessionVersion" = 0 AND "failedLoginAttempts" = 0;
'@
        $preserved = $verify | & docker @composeArgs exec -T postgres psql -X -At -v ON_ERROR_STOP=1 -U fixture -d $historyDb
        if ($LASTEXITCODE -ne 0 -or "$preserved".Trim() -ne '1') {
            throw "$lineage migration replay did not preserve the fixture user"
        }
        Write-Host "PASS $lineage historical migration replay and user preservation"
        Write-Host "PASS $lineage transactional migration rollback, recovery and rerun"
    }
    $stage = 'web and worker startup'
    Invoke-CheckedDocker @composeArgs up -d --no-build web worker
    $published = Invoke-CheckedDocker @composeArgs port web 3000
    $base = "http://$published"
    $ready = $false
    for ($attempt = 0; $attempt -lt 45; $attempt++) {
        try {
            $health = Invoke-RestMethod -Uri "$base/api/health" -TimeoutSec 3
            if ($health.checks.database -eq 'ok') { $ready = $true; break }
        } catch { }
        Start-Sleep -Seconds 2
    }
    if (!$ready) { throw 'CloudScale web or PostgreSQL did not become ready' }
    if ($runCoreChecks) {
        $stage = 'Redis outage and reconnection'
        # Wait for BullMQ to be listening before interrupting this run's Redis.
        $listening = $false
        for ($attempt = 0; $attempt -lt 30; $attempt++) {
            $clients = Invoke-CheckedDocker @composeArgs exec -T redis redis-cli INFO clients
            if ($clients -match '^blocked_clients:[1-9]') { $listening = $true; break }
            Start-Sleep -Seconds 1
        }
        if (!$listening) { throw 'Worker did not establish a blocking Redis connection' }
        Invoke-CheckedDocker @composeArgs stop redis
        $health = Invoke-RestMethod -Uri "$base/api/health" -TimeoutSec 5
        if ($health.checks.database -ne 'ok') { throw 'Database health failed during Redis outage' }
        Invoke-CheckedDocker @composeArgs start redis
        $listening = $false
        for ($attempt = 0; $attempt -lt 30; $attempt++) {
            $clients = & docker @composeArgs exec -T redis redis-cli INFO clients
            if ($LASTEXITCODE -eq 0 -and ($clients -match '^blocked_clients:[1-9]')) {
                $listening = $true
                break
            }
            Start-Sleep -Seconds 1
        }
        if (!$listening) { throw 'Worker did not reconnect to Redis after restart' }
    }
    if ($runPhase5) {
        $stage = 'GitHub event simulation and Docker deployment'
        $output = Invoke-CheckedDocker @composeArgs exec -T web node /fixtures/phase5-api.cjs $Repository $run $firstSha $secondSha |
            ForEach-Object { Write-Host $_; $_ }
    } else {
        $stage = 'API integration and deployment lifecycle'
        $fixtureArgs = @()
        if ($useBundledFixture) { $fixtureArgs += '--bundled-fixture' }
        if (!$runCoreChecks) { $fixtureArgs += '--seed-browser' }
        $output = Invoke-CheckedDocker @composeArgs exec -T web node /fixtures/api.cjs $Repository $Branch $run @fixtureArgs |
            ForEach-Object { Write-Host $_; $_ }
    }
    if ($runCoreChecks) {
        $urlLine = $output | Where-Object { $_ -match '^WORKLOAD_URL=http://[a-f0-9-]+\.localhost:[0-9]+$' } | Select-Object -Last 1
        if (!$urlLine) { throw 'No workload URL returned' }
        $workload = Invoke-WebRequest -UseBasicParsing -TimeoutSec 10 -Uri ("http://127.0.0.1:" + ([uri]$urlLine.Substring(13)).Port)
        if ($workload.StatusCode -ne 200) { throw 'Host workload URL did not return HTTP 200' }
        if ($useBundledFixture -and $workload.Content -ne 'CloudScale Phase 4 fixture') { throw 'Unexpected workload response body' }
        Write-Host 'PASS Docker-assigned host workload URL'
        Write-Host 'PASS deployment processing after isolated Redis restart'
    }
    if ($Suite -notin @('Core', 'Phase5')) {
        $stage = 'authenticated Chromium dashboard'
        $projectLine = $output | Where-Object { $_ -match '^PROJECT_ID=[a-f0-9-]{36}$' } | Select-Object -Last 1
        if (!$projectLine) { throw 'Fixture project ID missing' }
        & node $browserScript $browserExe $base $run $Repository $Branch $useBundledFixture $projectLine.Substring(11) $Suite
        if ($LASTEXITCODE -ne 0) { throw 'Authenticated browser verification failed' }
    }
} catch {
    $runFailed = $true
    Write-Warning "Phase 4 stopped during $stage."
    throw
} finally {
    & docker @composeArgs stop worker
    $cleanupFailed = $LASTEXITCODE -ne 0
    $containers = @(& docker @dockerArgs ps -aq --no-trunc --filter "label=cloudscale.testRun=$run")
    $cleanupFailed = $cleanupFailed -or ($LASTEXITCODE -ne 0)
    if ($LASTEXITCODE -eq 0 -and $containers.Count -gt 0) {
        if (@($containers | Where-Object { $_ -cnotmatch '^[a-f0-9]{64}$' }).Count -gt 0) {
            $cleanupFailed = $true
            Write-Warning 'Unexpected Docker container ID. Skipping workload removal.'
        } else {
            foreach ($containerId in $containers) {
                & docker @dockerArgs rm -f $containerId
                if ($LASTEXITCODE -ne 0) { $cleanupFailed = $true }
            }
        }
    }
    $cleanupFailed = $cleanupFailed -or ($LASTEXITCODE -ne 0)
    & docker @composeArgs down --volumes
    $cleanupFailed = $cleanupFailed -or ($LASTEXITCODE -ne 0)
    foreach ($tag in @("${run}-web:latest", "${run}-worker:latest")) {
        $tagIds = & docker @dockerArgs image ls -q $tag
        $cleanupFailed = $cleanupFailed -or ($LASTEXITCODE -ne 0)
        if ($LASTEXITCODE -eq 0 -and $tagIds) { & docker @dockerArgs image rm $tag }
        $cleanupFailed = $cleanupFailed -or ($LASTEXITCODE -ne 0)
    }
    $images = @(& docker @dockerArgs image ls -q --no-trunc --filter "label=cloudscale.testRun=$run")
    $cleanupFailed = $cleanupFailed -or ($LASTEXITCODE -ne 0)
    if ($LASTEXITCODE -eq 0 -and $images.Count -gt 0) {
        if (@($images | Where-Object { $_ -cnotmatch '^sha256:[a-f0-9]{64}$' }).Count -gt 0) {
            $cleanupFailed = $true
            Write-Warning 'Unexpected Docker image ID. Skipping workload image removal.'
        } else {
            foreach ($imageId in ($images | Sort-Object -Unique)) {
                $refs = & docker @dockerArgs image inspect --format '{{json .}}' $imageId
                if ($LASTEXITCODE -ne 0) { $cleanupFailed = $true; continue }
                $image = ConvertFrom-Json -InputObject $refs
                $labels = $image.Config.Labels
                $projectId = $labels.'cloudscale.projectId'
                $deploymentId = $labels.'cloudscale.deploymentId'
                if ($labels.'cloudscale.testRun' -cne $run -or
                    $projectId -cnotmatch '^[a-f0-9-]{36}$' -or $deploymentId -cnotmatch '^[a-f0-9-]{36}$') {
                    $cleanupFailed = $true
                    Write-Warning "Cannot prove ownership of a workload tag for $imageId. Leaving it in place."
                    continue
                }
                $tags = @($image.RepoTags | Where-Object { $_ })
                if ($tags.Count -eq 0) {
                    & docker @dockerArgs image rm $imageId
                    if ($LASTEXITCODE -ne 0) { $cleanupFailed = $true }
                    continue
                }
                foreach ($tag in $tags) {
                    if ($tag -cne "cloudscale/${projectId}:${deploymentId}") { continue }
                    & docker @dockerArgs image rm $tag
                    if ($LASTEXITCODE -ne 0) { $cleanupFailed = $true }
                }
            }
        }
    }
    $cleanupFailed = $cleanupFailed -or ($LASTEXITCODE -ne 0)
    if ($cleanupFailed) {
        $message = "Cleanup failed for $run. The run definition remains at $compose."
        if (!$runFailed) { throw $message }
        Write-Warning $message
    } else {
        Remove-Item -LiteralPath $compose, $envFile
        if ($useBundledFixture -and (Test-Path -LiteralPath $fixturePath)) {
            $resolved = (Resolve-Path -LiteralPath $fixturePath).Path
            if ($resolved -ne (Join-Path ([IO.Path]::GetFullPath($temp)) 'fixture') -or
                ((Get-Item -LiteralPath $resolved).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
                throw 'Unexpected fixture directory during cleanup'
            }
            Remove-Item -LiteralPath $resolved -Recurse -Force
        }
        if ($runPhase5) {
            foreach ($fixtureFile in @($gitConfig, $mockState, $mockStatus)) {
                if ($fixtureFile -and (Test-Path -LiteralPath $fixtureFile -PathType Leaf)) {
                    Remove-Item -LiteralPath $fixtureFile
                }
            }
        }
        Remove-Item -LiteralPath $temp
    }
}
if ($Suite -eq 'Full') { Write-Host 'PASS Phase 4 integration and isolated teardown' }
else { Write-Host "PASS $Suite and isolated teardown" }
