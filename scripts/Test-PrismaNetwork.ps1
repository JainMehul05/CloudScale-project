param([ValidateSet('linux-musl-openssl-3.0.x', 'linux-musl-arm64-openssl-3.0.x')][string]$Target = 'linux-musl-openssl-3.0.x')

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$commit = & node -p "require(process.argv[1]).packages['node_modules/@prisma/engines-version'].version.split('.').pop()" (Join-Path $root 'package-lock.json')
if ($LASTEXITCODE -ne 0 -or $commit -notmatch '^[a-f0-9]{40}$') { throw 'Unable to determine the pinned Prisma engine commit' }

$probe = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'prisma-network-probe.cjs') -Raw
$previous = $env:NODE_USE_ENV_PROXY
try {
    $env:NODE_USE_ENV_PROXY = '1'
    Write-Host "Windows host ($commit / $Target)"
    $probe | & node - $commit $Target
    $hostResult = $LASTEXITCODE
} finally {
    $env:NODE_USE_ENV_PROXY = $previous
}

& docker --context desktop-linux version --format '{{.Server.Version}}'
if ($LASTEXITCODE -ne 0) { throw 'Docker is unavailable from this session' }

Write-Host 'Alpine runtime container'
$probe | & docker --context desktop-linux run --pull=never --rm -i --env NODE_USE_ENV_PROXY=1 node:24-alpine node - $commit $Target
$containerResult = $LASTEXITCODE

Write-Host 'Alpine BuildKit build'
$dockerfile = @"
FROM node:24-alpine
RUN <<'PROBE'
NODE_USE_ENV_PROXY=1 node - $commit $Target <<'JS'
$probe
JS
PROBE
"@
$dockerfile | & docker --context desktop-linux buildx build --no-cache --progress plain --output type=cacheonly -
$buildResult = $LASTEXITCODE
Write-Host "Exit codes (0 = passed) - Windows: $hostResult, container: $containerResult, build: $buildResult"
if ($hostResult -or $containerResult -or $buildResult) { exit 1 }
