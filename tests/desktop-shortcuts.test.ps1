$ErrorActionPreference = "Stop"
$repo = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
. (Join-Path $repo "scripts\desktop-shortcuts.ps1")
$root = Join-Path ([System.IO.Path]::GetTempPath()) ("financeos shortcut rehearsal " + [Guid]::NewGuid().ToString("N"))
try {
    $fixture = Join-Path $root "fake repo with spaces"
    $desktop = Join-Path $root "fake desktop"
    $launcher = Join-Path $root "private launcher"
    $scripts = Join-Path $fixture "scripts"
    New-Item -ItemType Directory -Path $scripts,$desktop -Force | Out-Null
    $sourceStart = Join-Path $scripts "desktop-bootstrap.ps1"
    $sourceStop = Join-Path $scripts "stop-financeos.ps1"
    # These are inert fixtures, not the actual updater or stop script.
    $startFixture = @'
param([Parameter(Mandatory=$true)][string]$RepoRoot)
$ErrorActionPreference = "Stop"
[PSCustomObject]@{ RepoRoot=$RepoRoot; WorkingDirectory=(Get-Location).Path; Kind="start"; Revision=1 } |
    ConvertTo-Json -Compress | Set-Content -LiteralPath (Join-Path $PSScriptRoot "start.marker.json") -Encoding ASCII
'@
    $stopFixture = @'
param([Parameter(Mandatory=$true)][string]$RepoRootOverride)
$ErrorActionPreference = "Stop"
[PSCustomObject]@{ RepoRoot=$RepoRootOverride; WorkingDirectory=(Get-Location).Path; Kind="stop"; Revision=1 } |
    ConvertTo-Json -Compress | Set-Content -LiteralPath (Join-Path $PSScriptRoot "stop.marker.json") -Encoding ASCII
'@
    Set-Content -LiteralPath $sourceStart -Value $startFixture -Encoding ASCII
    Set-Content -LiteralPath $sourceStop -Value $stopFixture -Encoding ASCII
    $legacy = Join-Path $desktop "FinanceOS.cmd"
    $sentinel = Join-Path $desktop "other.cmd"
    Set-Content -LiteralPath $legacy -Value 'synthetic legacy'
    Set-Content -LiteralPath $sentinel -Value 'keep me'
    $result = Install-FinanceOsDesktopShortcuts -RepoRoot $fixture -DesktopDirectory $desktop -LauncherDirectory $launcher
    $shell = New-Object -ComObject WScript.Shell
    $exe = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
    foreach ($item in @(
        @{ Path=$result.Start; Script=$result.Bootstrap; Argument=' -RepoRoot "'+$fixture+'"' },
        @{ Path=$result.Stop; Script=$result.StopScript; Argument=' -RepoRootOverride "'+$fixture+'"' }
    )) {
        if (-not (Test-Path -LiteralPath $item.Path -PathType Leaf)) { throw "Shortcut missing." }
        $link = $shell.CreateShortcut($item.Path)
        $expected = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "'+$item.Script+'"'+$item.Argument
        if ($link.TargetPath -ne $exe -or $link.Arguments -cne $expected -or $link.WorkingDirectory -ne $launcher -or $link.WindowStyle -ne 7) {
            throw "Shortcut properties do not match the installer contract."
        }
    }
    if ((Get-FileHash -LiteralPath $sourceStart).Hash -ne (Get-FileHash -LiteralPath $result.Bootstrap).Hash -or (Get-FileHash -LiteralPath $sourceStop).Hash -ne (Get-FileHash -LiteralPath $result.StopScript).Hash) { throw "Copied launcher differs." }
    if ((Test-Path -LiteralPath $legacy) -or -not (Test-Path -LiteralPath $sentinel)) { throw "Legacy cleanup affected unexpected files." }
    function Assert-ShortcutExecution([string]$ShortcutPath, [string]$Kind, [int]$Revision) {
        $marker = Join-Path $launcher ($Kind + ".marker.json")
        if (Test-Path -LiteralPath $marker) { Remove-Item -LiteralPath $marker -Force }
        # Execute the .lnk itself through Windows ShellExecute, not a reconstructed
        # PowerShell command. A unique marker proves the target received its args.
        $process = Start-Process -FilePath $ShortcutPath -PassThru
        if ($null -eq $process) { throw "Windows did not return a process handle for the shortcut." }
        try {
            # A marker proves the script ran, not that its process has exited.
            # Wait for the actual child before reinstalling or removing its cwd.
            if (-not $process.WaitForExit(20000)) { throw "Shortcut execution timed out: $Kind" }
            if ($process.ExitCode -ne 0) { throw "Shortcut execution failed: $Kind (exit $($process.ExitCode))" }
            if (-not (Test-Path -LiteralPath $marker -PathType Leaf)) { throw "Missing shortcut evidence: $Kind" }
            $evidence = Get-Content -LiteralPath $marker -Raw | ConvertFrom-Json
            if ($null -eq $evidence -or $evidence.RepoRoot -ne $fixture -or $evidence.WorkingDirectory -ne $launcher -or $evidence.Kind -ne $Kind -or $evidence.Revision -ne $Revision) {
                throw "Executing the desktop shortcut did not produce the expected isolated evidence: $Kind"
            }
        } finally {
            try {
                # Only the process created by this invocation may be stopped.
                if (-not $process.HasExited) {
                    $process.Kill()
                    if (-not $process.WaitForExit(5000)) { throw "Test shortcut process did not exit." }
                }
            } finally { $process.Dispose() }
        }
    }
    Assert-ShortcutExecution $result.Start "start" 1
    Assert-ShortcutExecution $result.Stop "stop" 1
    Set-Content -LiteralPath $sourceStop -Value ($stopFixture.Replace("Revision=1", "Revision=2")) -Encoding ASCII
    $again = Install-FinanceOsDesktopShortcuts -RepoRoot $fixture -DesktopDirectory $desktop -LauncherDirectory $launcher
    if ($again.Start -ne $result.Start -or $again.Stop -ne $result.Stop -or (Get-FileHash -LiteralPath $sourceStop).Hash -ne (Get-FileHash -LiteralPath $again.StopScript).Hash) { throw "Reinstall did not update existing launcher." }
    if (@(Get-ChildItem -LiteralPath $desktop -Filter *.lnk).Count -ne 2) { throw "Unexpected shortcut count after reinstall." }
    Assert-ShortcutExecution $again.Start "start" 1
    Assert-ShortcutExecution $again.Stop "stop" 2
    Write-Output "Isolated Windows desktop shortcut creation, execution and reinstall passed."
} finally {
    # Allow a short, bounded grace period for Windows filesystem handles.
    # A persistent lock remains a failure, never silently skipped.
    for ($attempt=0; $attempt -lt 10; $attempt++) {
        if (-not (Test-Path -LiteralPath $root)) { break }
        try { Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction Stop; break }
        catch {
            if ($attempt -eq 9) { throw }
            Start-Sleep -Milliseconds 250
        }
    }
    if (Test-Path -LiteralPath $root) { throw "Isolated shortcut fixture was not removed." }
}
