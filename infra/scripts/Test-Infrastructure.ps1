param(
    [string]$Terraform = 'terraform',
    [string]$Workspace = 'D:/CloudScale-workspace'
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$configuration = Join-Path $root 'terraform'
$dirs = @{
    TEMP = 'temp'
    TMP = 'temp'
    TF_DATA_DIR = 'terraform-phase6a'
    TF_PLUGIN_CACHE_DIR = 'terraform-cache'
}
$previous = @{}

try {
    foreach ($key in $dirs.Keys) {
        $path = Join-Path $Workspace $dirs[$key]
        New-Item -Path $path -ItemType Directory -Force | Out-Null
        $previous[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
        [Environment]::SetEnvironmentVariable($key, $path, 'Process')
    }
    $previous['CHECKPOINT_DISABLE'] = $env:CHECKPOINT_DISABLE
    $env:CHECKPOINT_DISABLE = '1'
    $checks = @(
        @('fmt', '-check', '-recursive'),
        @('init', '-backend=false', '-input=false', '-lockfile=readonly'),
        @('validate'),
        @('test')
    )
    foreach ($check in $checks) {
        & $Terraform "-chdir=$configuration" @check
        if ($LASTEXITCODE -ne 0) { throw "Terraform $($check[0]) failed with exit code $LASTEXITCODE." }
    }
} finally {
    foreach ($key in $previous.Keys) {
        [Environment]::SetEnvironmentVariable($key, $previous[$key], 'Process')
    }
}
