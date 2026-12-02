param([string]$RepoRootOverride = "")
$ErrorActionPreference = "Stop"
$repoRoot = if ([string]::IsNullOrWhiteSpace($RepoRootOverride)) {
    (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
} else { (Resolve-Path $RepoRootOverride).Path }
$dataDir = if ($env:LOCALAPPDATA) {
    Join-Path $env:LOCALAPPDATA "FinanceOS"
} else {
    Join-Path $env:USERPROFILE ".financeos\FinanceOS"
}
. (Join-Path $repoRoot "scripts\managed-process-policy.ps1")
Stop-FinanceOsManagedProcess (Join-Path $dataDir "background-sync.pid") "sync" $repoRoot (Join-Path $dataDir "server.log")
Stop-FinanceOsManagedProcess (Join-Path $dataDir "server.pid") "server" $repoRoot (Join-Path $dataDir "server.log")
# A port alone is not proof of process ownership. Leave other listeners alone.
