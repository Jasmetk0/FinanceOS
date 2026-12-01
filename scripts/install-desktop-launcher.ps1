param(
    [string]$RepoRootOverride = ""
)

$ErrorActionPreference = "Stop"

$repoRoot = if ([string]::IsNullOrWhiteSpace($RepoRootOverride)) {
    (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
} else {
    (Resolve-Path $RepoRootOverride).Path
}
$gitDir = Join-Path $repoRoot ".git"

if (-not (Test-Path $gitDir)) {
    throw "FinanceOS repository was not found at: $repoRoot"
}

$desktop = [Environment]::GetFolderPath("Desktop")
if ([string]::IsNullOrWhiteSpace($desktop) -or -not (Test-Path $desktop)) {
    throw "Windows Desktop folder could not be resolved."
}

$dataDir = if ($env:LOCALAPPDATA) {
    Join-Path $env:LOCALAPPDATA "FinanceOS"
} else {
    Join-Path $env:USERPROFILE ".financeos\FinanceOS"
}
. (Join-Path $repoRoot "scripts\desktop-shortcuts.ps1")
$result = Install-FinanceOsDesktopShortcuts -RepoRoot $repoRoot -DesktopDirectory $desktop -LauncherDirectory (Join-Path $dataDir "launcher")

Write-Host ""
Write-Host "Created desktop shortcuts:"
Write-Host ("  " + $result.Start)
Write-Host ("  " + $result.Stop)
Write-Host ""
Write-Host ("Launcher bootstrap: " + $result.Bootstrap)
Write-Host "The desktop shortcut now downloads the current launcher from origin/buuk before starting FinanceOS."
