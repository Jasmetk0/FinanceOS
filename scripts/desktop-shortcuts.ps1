# Shared by the real installer and the isolated Windows shortcut rehearsal.
function Install-FinanceOsDesktopShortcuts {
    param(
        [Parameter(Mandatory=$true)][string]$RepoRoot,
        [Parameter(Mandatory=$true)][string]$DesktopDirectory,
        [Parameter(Mandatory=$true)][string]$LauncherDirectory
    )
    $powerShell = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
    $bootstrapSource = Join-Path $RepoRoot "scripts\desktop-bootstrap.ps1"
    $stopSource = Join-Path $RepoRoot "scripts\stop-financeos.ps1"
    foreach ($source in @($powerShell, $bootstrapSource, $stopSource)) {
        if (-not (Test-Path -LiteralPath $source -PathType Leaf)) {
            throw "Required FinanceOS launcher or Windows PowerShell executable is missing."
        }
    }
    if (-not (Test-Path -LiteralPath $DesktopDirectory -PathType Container)) {
        throw "Windows Desktop directory does not exist."
    }
    New-Item -ItemType Directory -Force -Path $LauncherDirectory | Out-Null
    $localBootstrap = Join-Path $LauncherDirectory "desktop-bootstrap.ps1"
    $localStop = Join-Path $LauncherDirectory "stop-financeos.ps1"
    Copy-Item -LiteralPath $bootstrapSource -Destination $localBootstrap -Force
    Copy-Item -LiteralPath $stopSource -Destination $localStop -Force
    $shell = New-Object -ComObject WScript.Shell
    function New-FinanceShortcut(
        [string]$Path, [string]$Script, [string]$ExtraArguments,
        [string]$Description, [string]$Icon
    ) {
        $shortcut = $shell.CreateShortcut($Path)
        $shortcut.TargetPath = $powerShell
        $shortcut.Arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $Script + '"' + $ExtraArguments
        $shortcut.WorkingDirectory = $LauncherDirectory
        $shortcut.Description = $Description
        $shortcut.IconLocation = $Icon
        $shortcut.WindowStyle = 7
        $shortcut.Save()
    }
    $startShortcut = Join-Path $DesktopDirectory "FinanceOS.lnk"
    $stopShortcut = Join-Path $DesktopDirectory "FinanceOS Stop.lnk"
    New-FinanceShortcut $startShortcut $localBootstrap (' -RepoRoot "' + $RepoRoot + '"') "Download latest launcher, update and open FinanceOS" "$env:SystemRoot\System32\shell32.dll,167"
    New-FinanceShortcut $stopShortcut $localStop (' -RepoRootOverride "' + $RepoRoot + '"') "Stop the local FinanceOS server" "$env:SystemRoot\System32\shell32.dll,131"
    $legacyLauncher = Join-Path $DesktopDirectory "FinanceOS.cmd"
    if (Test-Path -LiteralPath $legacyLauncher -PathType Leaf) {
        Remove-Item -LiteralPath $legacyLauncher -Force
    }
    return [PSCustomObject]@{ Start = $startShortcut; Stop = $stopShortcut; Bootstrap = $localBootstrap; StopScript = $localStop }
}
