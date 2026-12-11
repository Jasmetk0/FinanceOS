param([switch]$RequireDesktop)
$ErrorActionPreference = "Stop"
if ($RequireDesktop -and ($PSVersionTable.PSEdition -ne "Desktop" -or $PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1)) {
    throw "Expected Windows PowerShell 5.1."
}
Write-Output ("Testing launcher scripts with PowerShell " + $PSVersionTable.PSVersion.ToString())
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$failed = $false
Get-ChildItem -LiteralPath (Join-Path $repoRoot "scripts") -Filter *.ps1 -File -Recurse | ForEach-Object {
    $tokens = $null
    $errors = $null
    [System.Management.Automation.Language.Parser]::ParseFile($_.FullName, [ref]$tokens, [ref]$errors) | Out-Null
    if ($errors.Count -gt 0) {
        $failed = $true
        Write-Host ("::error file=" + $_.FullName + "::" + ($errors -join "; "))
    }
}
if ($failed) { throw "PowerShell script validation failed." }
& (Join-Path $PSScriptRoot "atomic-backups.test.ps1")
& (Join-Path $PSScriptRoot "managed-process-policy.test.ps1")
& (Join-Path $PSScriptRoot "managed-process-live.test.ps1")
& (Join-Path $PSScriptRoot "desktop-shortcuts.test.ps1")
& (Join-Path $PSScriptRoot "desktop-bootstrap-local.test.ps1")
& (Join-Path $PSScriptRoot "launcher-executable-selection.test.ps1")
& (Join-Path $PSScriptRoot "launcher-git-process.test.ps1")
& (Join-Path $PSScriptRoot "launcher-offline-build.test.ps1")
& (Join-Path $PSScriptRoot "launcher-dependency-recovery.test.ps1")
Write-Output "Windows runtime checks passed."
