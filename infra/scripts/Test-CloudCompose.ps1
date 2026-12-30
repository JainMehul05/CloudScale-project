param([string]$Workspace = 'D:/CloudScale-workspace')

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$project = 'cloudscale-6a-test-' + [Guid]::NewGuid().ToString('N').Substring(0, 12)
$fixture = Join-Path (Join-Path $Workspace 'test-artifacts') $project
New-Item -ItemType Directory -Path $fixture -Force | Out-Null
$envFile = Join-Path $fixture 'fixture.env'
$tlsConfig = (Join-Path $fixture 'Caddyfile').Replace('\', '/')
$override = Join-Path $fixture 'compose.fixture.yml'
$generateKey = { [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N') }
$redisSecret = Join-Path $fixture 'redis.secret'
[IO.File]::WriteAllText($redisSecret, (& $generateKey))
$socketGroup = if ($env:CLOUDSCALE_DOCKER_SOCKET_GID) { $env:CLOUDSCALE_DOCKER_SOCKET_GID } else { '0' }
[IO.File]::WriteAllLines($envFile, @(
    'NEXTAUTH_URL=https://cloudscale.example.test',
    'CLOUDSCALE_DOMAIN=cloudscale.example.test',
    'CLOUDSCALE_OPERATOR_CIDRS=127.0.0.1/32',
    'CLOUDSCALE_RELEASE_ID=fixture',
    "GITHUB_WEBHOOK_SECRET=$(& $generateKey)",
    "CLOUDSCALE_DB_PASSWORD=$(& $generateKey)",
    "CLOUDSCALE_REDIS_SECRET_FILE=$($redisSecret.Replace('\', '/'))",
    "NEXTAUTH_SECRET=$(& $generateKey)",
    "ENV_ENCRYPTION_KEY=$(& $generateKey)"
))
$proxyFile = Join-Path $root 'infra/compose/Caddyfile'
$site = '{$CLOUDSCALE_DOMAIN} {' + [char]10 + '    tls internal'
[IO.File]::WriteAllText($tlsConfig, ([IO.File]::ReadAllText($proxyFile) -replace '(?m)^\{\$CLOUDSCALE_DOMAIN\} \{', $site))
[IO.File]::WriteAllText($override, @"
services:
  worker:
    group_add: !override
      - "$socketGroup"
    environment:
      CLOUDSCALE_EXECUTION_MODE: trusted-local
      DOCKER_HOST: unix:///var/run/docker.sock
    volumes: !override
      - /var/run/docker.sock:/var/run/docker.sock
  proxy:
    extra_hosts:
      - "cloudscale.example.test:127.0.0.1"
    ports: !override
      - target: 80
        host_ip: 127.0.0.1
      - target: 443
        host_ip: 127.0.0.1
    volumes:
      - type: bind
        source: "$tlsConfig"
        target: /etc/caddy/Caddyfile
        read_only: true
"@)

$compose = @('--context', 'desktop-linux', 'compose', '--project-name', $project, '--project-directory', $root,
    '--env-file', $envFile, '-f', (Join-Path $root 'docker-compose.yml'), '-f', (Join-Path $root 'infra/compose/compose.aws.yml'), '-f', $override)
function Invoke-Compose {
    & docker @compose @args
    if ($LASTEXITCODE -ne 0) { throw "Isolated Compose failed: $($args[0])" }
}

function Expect-HttpStatus($Port, $Method, $Path, $Expected) {
    $curl = @('-sS', '-k', '--max-time', '10', '--resolve', "cloudscale.example.test:${Port}:127.0.0.1",
        '--output', 'NUL', '--write-out', '%{http_code}', '-X', $Method, "https://cloudscale.example.test:${Port}$Path")
    $status = & curl.exe @curl
    if ($LASTEXITCODE -ne 0 -or $status -ne "$Expected") { throw "Expected $Expected from $Method $Path; received $status." }
}

try {
    Invoke-Compose config --quiet
    $rendered = ((Invoke-Compose config --format json) -join [Environment]::NewLine) | ConvertFrom-Json
    if ($rendered.services.worker.environment.CLOUDSCALE_EXECUTION_MODE -ne 'trusted-local' -or
        @($rendered.services.worker.volumes | Where-Object { $_.target -in @('/run/cloudscale-builder-tls', '/run/cloudscale-runtime-tls') }).Count -ne 0) {
        throw 'The disposable cloud Compose fixture must explicitly select trusted-local mode without builder credentials.'
    }
    Invoke-Compose pull postgres redis proxy
    Invoke-Compose build web worker
    Invoke-Compose up -d --wait --wait-timeout 120 postgres redis
    Invoke-Compose run --rm --no-deps migrate
    Invoke-Compose up -d --wait --wait-timeout 180 web worker proxy
    Invoke-Compose exec -T proxy caddy validate --config /etc/caddy/Caddyfile
    $published = Invoke-Compose port proxy 443
    if ($published -notmatch '^127\.0\.0\.1:([0-9]+)$') { throw 'Expected a disposable loopback proxy port.' }
    $port = $Matches[1]
    $health = Invoke-Compose exec -T proxy wget -q --no-check-certificate -O - https://cloudscale.example.test/api/health
    if (($health | ConvertFrom-Json).checks.database -ne 'ok') { throw 'Database health check failed through HTTPS.' }
    Expect-HttpStatus $port GET '/api/health' 403
    Expect-HttpStatus $port POST '/api/github/webhook' 401
    Invoke-Compose exec -T redis sh /usr/local/bin/cloudscale-redis-auth --ping
    Invoke-Compose restart worker
    Invoke-Compose up -d --wait --wait-timeout 120 worker
    Invoke-Compose logs --tail 10 worker
    Invoke-Compose stop proxy web worker postgres redis
    Write-Host 'PASS cloud Compose migrations, startup, HTTPS, operator restriction, webhook routing, worker restart and shutdown'
} finally {
    & docker @compose down
    if ($LASTEXITCODE -ne 0) { throw 'Isolated stack teardown failed; fixture files are retained.' }
    $volumes = @(& docker --context desktop-linux volume ls --format '{{.Name}}' --filter "label=com.docker.compose.project=$project")
    if ($LASTEXITCODE -ne 0) { throw 'Could not audit the fixture volumes.' }
    foreach ($volume in $volumes) {
        if ($volume -cnotmatch "^${project}_(postgres_data|redis_data|caddy_data|caddy_config)$") { throw 'Unexpected test volume.' }
        & docker --context desktop-linux volume rm $volume
        if ($LASTEXITCODE -ne 0) { throw "Test volume removal failed: $volume" }
    }
    foreach ($name in @('web', 'worker')) {
        $tag = "$project-${name}:fixture"
        $image = & docker --context desktop-linux image ls -q $tag
        if ($LASTEXITCODE -ne 0) { throw 'Could not audit the fixture images.' }
        if ($image) {
            & docker --context desktop-linux image rm $tag
            if ($LASTEXITCODE -ne 0) { throw "Test image removal failed: $tag" }
        }
    }
    Remove-Item -LiteralPath $envFile, $tlsConfig, $override, $redisSecret
    Remove-Item -LiteralPath $fixture
}
Write-Host 'PASS Phase 6A Compose and isolated teardown'
