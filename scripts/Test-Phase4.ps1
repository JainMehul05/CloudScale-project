param(
    [ValidatePattern('^https://github\.com/[\w.-]+/[\w.-]+/?$')][string]$Repository,
    [ValidatePattern('^[a-zA-Z0-9_./-]+$')][string]$Branch = 'main',
    [ValidateSet('Full', 'Core', 'BrowserAuth', 'Browser', 'BrowserStartup', 'Phase5', 'Phase5Browser', 'Phase7', 'Phase7Baseline', 'Phase7Minimal', 'Phase7Browser', 'Phase8')][string]$Suite = 'Full',
    [ValidateSet('smoke', 'baseline', 'moderate')][string]$BenchmarkProfile,
    [switch]$CopilotBrowserOnly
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
$runPhase8 = $Suite -eq 'Phase8'
if ($CopilotBrowserOnly -and !$runPhase8) { throw 'Select Phase8 for the focused browser run.' }
$runPhase5 = $Suite -in @('Phase5', 'Phase5Browser', 'Phase8')
$runPhase7 = $Suite -eq 'Phase7'
$phase7Suites = @('Phase7', 'Phase7Baseline', 'Phase7Minimal')
$runMonitoring = $runPhase7 -or $Suite -eq 'Phase7Minimal'
$runBrowser = $Suite -notin @('Core', 'Phase5', 'Phase7Baseline', 'Phase7Minimal')
if (($Suite -in $phase7Suites -or $Suite -eq 'Phase7Browser') -and !$useBundledFixture) { throw 'Phase 7 checks require the local Git fixture.' }
if ($BenchmarkProfile -and $Suite -notin $phase7Suites) { throw 'Select a Phase 7 suite for benchmarks.' }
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
if ($runBrowser) {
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
$redisSecretFile = Join-Path $temp 'redis.secret'
[IO.File]::WriteAllText($redisSecretFile, [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N'))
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
        redis = @{
            image = 'redis:7'
            entrypoint = @('sh', '/usr/local/bin/cloudscale-redis-auth')
            command = @('--save', '', '--appendonly', 'yes')
            environment = @{ REDIS_PASSWORD_FILE = '/run/secrets/cloudscale_redis' }
            secrets = @('cloudscale_redis')
            volumes = @(@{ type = 'bind'; source = (Join-Path $root 'infra/compose/redis-auth.sh'); target = '/usr/local/bin/cloudscale-redis-auth'; read_only = $true })
            healthcheck = @{ test = @('CMD', 'sh', '/usr/local/bin/cloudscale-redis-auth', '--ping'); interval = '2s'; retries = 30 }
        }
        mail = @{ image = 'node:24-alpine'; command = @('node', '/fixtures/mail.cjs'); volumes = @((Bind-File 'phase4-mail.cjs' '/fixtures/mail.cjs')) }
        web = @{
            image = "${run}-web"
            build = @{ context = $root; dockerfile = 'apps/web/Dockerfile' }
            environment = @{
                DATABASE_URL = $dbUrl; REDIS_HOST = 'redis'; NEXTAUTH_SECRET = $secret
                REDIS_PASSWORD_FILE = '/run/secrets/cloudscale_redis'; CLOUDSCALE_REDIS_AUTH_REQUIRED = '1'
                NEXTAUTH_URL = 'http://localhost:3000'; ENV_ENCRYPTION_KEY = $encryptionKey
                VERIFICATION_MAIL_ENDPOINT = 'http://mail:8025/send'; VERIFICATION_MAIL_FROM = 'fixture@example.test'
                CLOUDSCALE_WORKLOAD_NETWORK = $network
                # Legacy credential/CSRF disposable test suites run under explicit rollback flags only.
                CLOUDSCALE_AUTH_PROVIDER = 'legacy-authjs'
                CLOUDSCALE_ALLOW_LEGACY_AUTH_ROLLBACK = '1'
            }
            ports = @(@{ target = 3000; host_ip = '127.0.0.1' })
            networks = @('default', 'workloads')
            secrets = @('cloudscale_redis')
            volumes = @((Bind-File 'phase4-api.cjs' '/fixtures/api.cjs'))
        }
        dockerprobe = @{
            image = "${run}-worker"
            group_add = @($(if ($env:CLOUDSCALE_DOCKER_SOCKET_GID) { $env:CLOUDSCALE_DOCKER_SOCKET_GID } else { '0' }))
            command = @('node', '/fixtures/docker-probe.cjs')
            environment = @{
                DOCKER_HOST = 'unix:///var/run/docker.sock'
                CLOUDSCALE_TEST_RUN = $run
            }
            networks = @('default')
            volumes = @($socket, (Bind-File 'phase4-docker-probe.cjs' '/fixtures/docker-probe.cjs'))
            healthcheck = @{
                test = @('CMD', 'node', '-e', "fetch('http://127.0.0.1:8026/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))")
                interval = '2s'
                retries = 15
            }
        }
        worker = @{
            image = "${run}-worker"
            group_add = @($(if ($env:CLOUDSCALE_DOCKER_SOCKET_GID) { $env:CLOUDSCALE_DOCKER_SOCKET_GID } else { '0' }))
            build = @{ context = $root; dockerfile = 'apps/worker/Dockerfile' }
            environment = @{
                DATABASE_URL = $dbUrl; REDIS_HOST = 'redis'; ENV_ENCRYPTION_KEY = $encryptionKey
                REDIS_PASSWORD_FILE = '/run/secrets/cloudscale_redis'; CLOUDSCALE_REDIS_AUTH_REQUIRED = '1'
                DOCKER_HOST = 'unix:///var/run/docker.sock'; CLOUDSCALE_WORKLOAD_NETWORK = $network
                CLOUDSCALE_EXECUTION_MODE = 'trusted-local'
                CLOUDSCALE_TEST_RUN = $run
            }
            networks = @('default', 'workloads')
            secrets = @('cloudscale_redis')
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
    secrets = @{ cloudscale_redis = @{ file = $redisSecretFile } }
}
[IO.File]::WriteAllText($compose, ($settings | ConvertTo-Json -Depth 15))
$runFailed = $false

try {
    Write-Host "Running isolated Compose project $run"
    if ($runMonitoring) {
        $metricsFile = Join-Path $temp 'metrics.secret'
        $grafanaFile = Join-Path $temp 'grafana.secret'
        [IO.File]::WriteAllText($metricsFile, [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N'))
        [IO.File]::WriteAllText($grafanaFile, [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N'))
        $env:CLOUDSCALE_METRICS_SECRET_FILE = $metricsFile
        $env:CLOUDSCALE_GRAFANA_SECRET_FILE = $grafanaFile
        $env:CLOUDSCALE_GRAFANA_PORT = '0'
        $composeArgs += @('--project-directory', $root,
            '-f', (Join-Path $root 'infra/observability/compose.yml'))
        if ($runPhase7) {
            $env:CLOUDSCALE_TRACE_SAMPLE = '1'
            $env:CLOUDSCALE_ALERTMANAGER_CONFIG = Join-Path $PSScriptRoot 'phase7-alertmanager-fixture.yml'
            $composeArgs += @('-f', (Join-Path $root 'infra/observability/compose.diagnostics.yml'))
            $settings.services.web.volumes += (Bind-File 'phase7-check.cjs' '/fixtures/phase7.cjs')
            $settings.services.web.volumes += @{ type = 'bind'; source = $grafanaFile; target = '/run/secrets/cloudscale_grafana_admin'; read_only = $true }
            $settings.services.mail.networks = @('default', 'observability')
        }
    }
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
        if ($runCoreChecks -or $runPhase8) {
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
        $worker.environment.GIT_ALLOW_PROTOCOL = 'https:file'
        $worker.environment.CLOUDSCALE_ALLOW_FILE_GIT_FIXTURE = '1'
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
            $worker.environment.VERIFICATION_MAIL_ENDPOINT = 'http://mail:8025/send'
            $worker.environment.VERIFICATION_MAIL_FROM = 'fixture@example.test'
            $web.volumes += (Bind-File 'phase5-api.cjs' '/fixtures/phase5-api.cjs')
            $web.environment.GITHUB_WEBHOOK_SECRET = $secret
            $web.environment.CLOUDSCALE_COPILOT_ENABLED = '1'
            if ($runPhase8) {
                $vector = Get-Content -LiteralPath (Join-Path $root 'infra/copilot/compose.vector.yml') | Where-Object { $_ -match '^\s+image:' }
                $settings.services.postgres.image = ($vector -split '\s+image:\s+')[1]
                $web.environment.CLOUDSCALE_OLLAMA_DESKTOP = '1'
                $web.environment.CLOUDSCALE_OLLAMA_URL = 'http://host.docker.internal:11434'
                $web.environment.CLOUDSCALE_WORKLOAD_SAMPLES = '1'
                $worker.environment.CLOUDSCALE_WORKLOAD_SAMPLES = '1'
                $web.environment.CLOUDSCALE_PHASE8_FIXTURE = '1'
                if ($CopilotBrowserOnly) { $web.environment.CLOUDSCALE_PHASE8_FIXTURE = 'browser' }
            }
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
    if ($runPhase8) {
        Get-Content -Raw -LiteralPath (Join-Path $root 'infra/copilot/enable-vector.sql') |
            & docker @composeArgs exec -T postgres psql -v ON_ERROR_STOP=1 -U fixture -d cloudscale_fixture
        if ($LASTEXITCODE -ne 0) { throw 'Phase 8 vector bootstrap failed' }
    }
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
    $startup = [System.Diagnostics.Stopwatch]::StartNew()
    Invoke-CheckedDocker @composeArgs up -d --no-build web worker
    Invoke-CheckedDocker @composeArgs up -d --no-build --wait --wait-timeout 45 dockerprobe
    if ($runMonitoring) {
        $stage = 'isolated observability stack startup'
        $monitoringServices = @('prometheus', 'alertmanager', 'grafana')
        if ($runPhase7) { $monitoringServices += @('collector', 'loki', 'tempo') }
        Invoke-CheckedDocker @composeArgs up -d --wait --wait-timeout 100 @monitoringServices
        $grafanaPort = Invoke-CheckedDocker @composeArgs port grafana 3000
        if ($grafanaPort -notmatch '^127\.0\.0\.1:\d+$') { throw "Unexpected Grafana host binding $grafanaPort" }
        $grafanaHealth = Invoke-RestMethod -Uri "http://$grafanaPort/api/health" -TimeoutSec 5
        if ($grafanaHealth.database -ne 'ok') { throw 'Grafana was unavailable from the loopback host binding' }
    }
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
    $startup.Stop()
    if ($Suite -in $phase7Suites) { Write-Host "STARTUP_SECONDS=$($startup.Elapsed.TotalSeconds.ToString('F2', [Globalization.CultureInfo]::InvariantCulture))" }
    if ($runCoreChecks) {
        $stage = 'Redis outage and reconnection'
        # Wait for BullMQ to be listening before interrupting this run's Redis.
        $listening = $false
        for ($attempt = 0; $attempt -lt 30; $attempt++) {
            $clients = Invoke-CheckedDocker @composeArgs exec -T redis sh /usr/local/bin/cloudscale-redis-auth --info-clients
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
            $clients = & docker @composeArgs exec -T redis sh /usr/local/bin/cloudscale-redis-auth --info-clients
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
        if ($runPhase7) { $fixtureArgs += '--phase7' }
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
    if ($BenchmarkProfile) {
        $stage = 'bounded localhost k6 benchmark'
        $benchmarkDir = 'D:/CloudScale-workspace/benchmarks'
        New-Item -ItemType Directory -Force -Path $benchmarkDir | Out-Null
        $targetContainer = (Invoke-CheckedDocker @composeArgs ps -q web).Trim()
        if ($targetContainer -cnotmatch '^[a-f0-9]{12,64}$') { throw 'Unexpected benchmark target container ID' }
        $targetLabels = Invoke-CheckedDocker @dockerArgs inspect --format '{{json .Config.Labels}}' $targetContainer | ConvertFrom-Json
        if ($targetLabels.'com.docker.compose.project' -cne $run -or $targetLabels.'com.docker.compose.service' -cne 'web') {
            throw 'Benchmark target was outside the disposable project'
        }
        $line = $output | Where-Object { $_ -match '^DEPLOYMENT_ID=[a-f0-9-]{36}$' } | Select-Object -Last 1
        if (!$line) { throw 'Fixture deployment ID missing' }
        $fixtureProject = $output | Where-Object { $_ -match '^PROJECT_ID=[a-f0-9-]{36}$' } | Select-Object -Last 1
        if (!$fixtureProject) { throw 'Fixture project ID missing for the single benchmark deployment' }
        $benchmarkScript = Join-Path $root 'infra/observability/benchmark.js'
        $reportName = "${Suite}-${BenchmarkProfile}-$run.json"
        $containerIds = @(Invoke-CheckedDocker @composeArgs ps -q)
        $resourceFile = Join-Path $benchmarkDir ($reportName.Replace('.json', '-resources.ndjson'))
        Invoke-CheckedDocker @dockerArgs stats --no-stream --format '{{json .}}' @containerIds | Set-Content -LiteralPath $resourceFile -Encoding utf8
        Write-Host "RESOURCE_SAMPLE=$resourceFile"
        $benchmarkCommit = (& git -C $root rev-parse HEAD).Trim()
        if ($LASTEXITCODE -ne 0 -or $benchmarkCommit -cnotmatch '^[a-f0-9]{40,64}$') { throw 'Benchmark checkout identity was unavailable' }
        # Use the tested localhost credential flow and keep its secure cookie out of Docker arguments and logs.
        $benchmarkSession = Invoke-CheckedDocker @composeArgs exec -T web node /fixtures/api.cjs $Repository $Branch $run --benchmark-session
        if ($benchmarkSession -cnotmatch '^[A-Za-z0-9._-]{80,2000}$') { throw 'Benchmark fixture login failed' }
        $benchmarkSessionPath = Join-Path $temp 'benchmark-session.secret'
        [IO.File]::WriteAllText($benchmarkSessionPath, $benchmarkSession)
        $benchmarkArguments = @('run', '--rm', '--label', "cloudscale.testRun=$run", '--network', "container:$targetContainer",
            '-v', "${benchmarkDir}:/results", '-v', "${benchmarkScript}:/fixture.js:ro",
            '-v', "${benchmarkSessionPath}:/run/secrets/cloudscale_benchmark_session:ro",
            '-e', "CLOUDSCALE_PROFILE=$BenchmarkProfile", '-e', "CLOUDSCALE_SUMMARY=/results/$reportName",
            '-e', 'CLOUDSCALE_FIXTURE_AUTH=1', '-e', "CLOUDSCALE_DEPLOYMENT_ID=$($line.Substring(14))",
            '-e', "CLOUDSCALE_PROJECT_ID=$($fixtureProject.Substring(11))",
            '-e', "CLOUDSCALE_BENCHMARK_SUITE=$Suite", '-e', "CLOUDSCALE_BENCHMARK_BASE_COMMIT=$benchmarkCommit",
            'grafana/k6:1.6.0', 'run', '/fixture.js')
        Invoke-CheckedDocker @dockerArgs @benchmarkArguments
        Write-Host "BENCHMARK=$benchmarkDir/$reportName"
        if ($runMonitoring) {
            $storageReport = Join-Path $benchmarkDir ($reportName.Replace('.json', '-monitoring-storage.txt'))
            Invoke-CheckedDocker @dockerArgs system df -v | Where-Object { $_ -match "^${run}_phase7_" } |
                Set-Content -LiteralPath $storageReport -Encoding utf8
            Write-Host "MONITORING_STORAGE=$storageReport"
        }
    }
    if ($runBrowser) {
        $stage = 'authenticated Chromium dashboard'
        $projectLine = $output | Where-Object { $_ -match '^PROJECT_ID=[a-f0-9-]{36}$' } | Select-Object -Last 1
        if (!$projectLine) { throw 'Fixture project ID missing' }
        if ($runPhase8) {
            $copilotLine = $output | Where-Object { $_ -match '^PHASE8_BUILD_ID=[a-f0-9-]{36}$' } | Select-Object -Last 1
            if (!$copilotLine) { throw 'Phase 8 build fixture missing' }
            $recoveryLine = $output | Where-Object { $_ -match '^PHASE8_RECOVERY_ID=[a-f0-9-]{36}$' } | Select-Object -Last 1
            $sourceLine = $output | Where-Object { $_ -match '^PHASE8_RECOVERY_SOURCE_ID=[a-f0-9-]{36}$' } | Select-Object -Last 1
            if (!$recoveryLine -or !$sourceLine) { throw 'Phase 8 live rollback fixture missing' }
            $stage = 'Clerk-only browser cutover of disposable fixture'
            $keys = @{}
            foreach ($key in @('NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY', 'CLERK_SECRET_KEY')) {
                $value = [Environment]::GetEnvironmentVariable($key)
                if (!$value) {
                    $line = Get-Content -LiteralPath (Join-Path $root '.env') | Where-Object { $_ -match "^$key=" } | Select-Object -Last 1
                    if ($line) { $value = ($line.Substring($key.Length + 1)).Trim().Trim('"').Trim("'") }
                }
                $keys[$key] = $value
            }
            if ($keys.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY -cnotmatch '^pk_test_' -or $keys.CLERK_SECRET_KEY -cnotmatch '^sk_test_') {
                throw 'Clerk-native Phase 8 requires configured Clerk development test keys.'
            }
            $previousPk = $env:CLOUDSCALE_PHASE8_CLERK_PK
            $previousSk = $env:CLOUDSCALE_PHASE8_CLERK_SK
            try {
                $env:CLOUDSCALE_PHASE8_CLERK_PK = $keys.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
                $env:CLOUDSCALE_PHASE8_CLERK_SK = $keys.CLERK_SECRET_KEY
                # Keep secrets outside the temporary Compose definition.
                $settings.services.web.environment.CLOUDSCALE_AUTH_PROVIDER = 'clerk'
                $settings.services.web.environment.CLOUDSCALE_ALLOW_LEGACY_AUTH_ROLLBACK = '0'
                $settings.services.web.environment.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = '${CLOUDSCALE_PHASE8_CLERK_PK}'
                $settings.services.web.environment.CLERK_SECRET_KEY = '${CLOUDSCALE_PHASE8_CLERK_SK}'
                $settings.services.web.environment.NEXTAUTH_URL = $base
                $settings.services.web.ports = @(@{ target = 3000; host_ip = '127.0.0.1'; published = ([uri]$base).Port })
                [IO.File]::WriteAllText($compose, ($settings | ConvertTo-Json -Depth 15))
                Invoke-CheckedDocker @composeArgs up -d --no-deps --force-recreate --wait --wait-timeout 60 web
                $postgresContainer = (Invoke-CheckedDocker @composeArgs ps -q postgres).Trim()
                $provider = $null
                for ($attempt = 0; $attempt -lt 30; $attempt++) {
                    try {
                        $provider = Invoke-RestMethod -Uri "$base/api/auth/providers-config" -TimeoutSec 5
                        break
                    } catch { Start-Sleep -Seconds 1 }
                }
                if ($provider.provider -cne 'clerk' -or !$provider.clerkConfigured) { throw 'Clerk-only browser configuration failed' }
                Write-Host 'PASS disposable API fixture setup via legacy rollback mode; browser stage uses Clerk exclusively'
                & node (Join-Path $PSScriptRoot 'phase8-browser.cjs') $browserExe $base $copilotLine.Substring(16) $postgresContainer $run $recoveryLine.Substring(19) $sourceLine.Substring(26) $mockState
                if ($LASTEXITCODE -ne 0) { throw 'Clerk-native Phase 8 browser verification failed' }
            } finally {
                $env:CLOUDSCALE_PHASE8_CLERK_PK = $previousPk
                $env:CLOUDSCALE_PHASE8_CLERK_SK = $previousSk
                # Restore the non-secret fixture definition so Compose teardown
                # does not depend on the caller's temporary credential variables.
                $settings.services.web.environment.Remove('NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY')
                $settings.services.web.environment.Remove('CLERK_SECRET_KEY')
                [IO.File]::WriteAllText($compose, ($settings | ConvertTo-Json -Depth 15))
            }
        } else {
            & node $browserScript $browserExe $base $run $Repository $Branch $useBundledFixture $projectLine.Substring(11) $Suite
        }
        if ($LASTEXITCODE -ne 0) { throw 'Authenticated browser verification failed' }
    }
    if ($runPhase7) {
        $stage = 'Phase 7 PostgreSQL readiness and recovery'
        Invoke-CheckedDocker @composeArgs stop postgres
        Invoke-CheckedDocker @composeArgs exec -T web node /fixtures/phase7.cjs database-off
        Invoke-CheckedDocker @composeArgs up -d --wait --wait-timeout 35 postgres
        Invoke-CheckedDocker @composeArgs exec -T web node /fixtures/phase7.cjs database-restored
        $stage = 'Phase 7 end-to-end telemetry and alert recovery'
        Invoke-CheckedDocker @composeArgs exec -T web node /fixtures/phase7.cjs verify
        Invoke-CheckedDocker @composeArgs stop worker
        Invoke-CheckedDocker @composeArgs exec -T web node /fixtures/phase7.cjs alert-fire
        Invoke-CheckedDocker @composeArgs start worker
        Invoke-CheckedDocker @composeArgs exec -T web node /fixtures/phase7.cjs alert-clear
        Invoke-CheckedDocker @composeArgs stop collector
        Invoke-CheckedDocker @composeArgs exec -T web node /fixtures/phase7.cjs collector-off
        Invoke-CheckedDocker @composeArgs exec -T web node /fixtures/api.cjs $Repository $Branch $run --collector-off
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
    if ($benchmarkSessionPath -and (Test-Path -LiteralPath $benchmarkSessionPath -PathType Leaf)) {
        Remove-Item -LiteralPath $benchmarkSessionPath
    }
    if ($cleanupFailed) {
        $message = "Cleanup failed for $run. The run definition remains at $compose."
        if (!$runFailed) { throw $message }
        Write-Warning $message
    } else {
        Remove-Item -LiteralPath $compose, $envFile, $redisSecretFile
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
        if ($runMonitoring) {
            foreach ($secretFile in @($metricsFile, $grafanaFile)) {
                if ($secretFile -and (Test-Path -LiteralPath $secretFile -PathType Leaf)) {
                    Remove-Item -LiteralPath $secretFile
                }
            }
        }
        Remove-Item -LiteralPath $temp
    }
}
if ($Suite -eq 'Full') { Write-Host 'PASS Phase 4 integration and isolated teardown' }
else { Write-Host "PASS $Suite and isolated teardown" }
