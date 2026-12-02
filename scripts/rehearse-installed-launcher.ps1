# Hosted Windows disposable launcher lifecycle. Never run on a real profile.
param([Parameter(Mandatory=$true)][string]$Baseline,[Parameter(Mandatory=$true)][string]$Candidate)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:CI -ne 'true' -or $env:RUNNER_OS -ne 'Windows') { throw 'Hosted Windows CI required' }
if ($Baseline -notmatch '^[a-f0-9]{40}$' -or $Candidate -notmatch '^[a-f0-9]{40}$') { throw 'Invalid revision' }
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$root = Join-Path $env:RUNNER_TEMP ('financeos installed rehearsal ' + [Guid]::NewGuid().ToString('N'))
$origin = Join-Path $root 'local origin.git'
$client = Join-Path $root 'installed checkout'
$desktop = Join-Path $root 'disposable desktop'
$oldAppData = $env:LOCALAPPDATA
$env:LOCALAPPDATA = Join-Path $root 'disposable appdata'
$data = Join-Path $env:LOCALAPPDATA 'FinanceOS'
$launcher = Join-Path $data 'launcher'
$reportPath = Join-Path $repo 'installed-launcher-report.json'
$oracle = Join-Path $root 'oracle.json'
$database = Join-Path $data 'financeos.sqlite'
$report = [ordered]@{ schema='financeos-installed-launcher-v1'; baseline=$Baseline; candidate=$Candidate; checks=@(); success=$false }
$shortcut = $null
$sentinel = $null
function Invoke-FixtureGit([string[]]$Arguments) {
    $previous = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $out = & git @Arguments 2>&1
        $code = $LASTEXITCODE
    } finally { $ErrorActionPreference = $previous }
    if ($code -ne 0) { throw ('Local Git command failed: ' + ($out -join ' ')) }
    return ($out -join "`n").Trim()
}
function Invoke-InstalledShortcut([string]$Path) {
    $link = (New-Object -ComObject WScript.Shell).CreateShortcut($Path)
    $expected = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    if ($link.TargetPath -ne $expected -or $link.WorkingDirectory -ne $launcher -or -not $link.Arguments.Contains($client)) { throw 'Unexpected installed shortcut target' }
    $process = Start-Process -FilePath $link.TargetPath -ArgumentList $link.Arguments -WorkingDirectory $link.WorkingDirectory -WindowStyle Hidden -PassThru
    try {
        if (-not $process.WaitForExit(360000)) { throw 'Installed shortcut target timed out' }
        if ($process.ExitCode -ne 0) { throw ('Installed shortcut target failed: ' + $process.ExitCode) }
    } finally {
        if (-not $process.HasExited) { & taskkill.exe /PID $process.Id /T /F *> $null; [void]$process.WaitForExit(5000) }
        $process.Dispose()
    }
}
function Assert-Running([string]$Revision) {
    $health = Invoke-RestMethod -Uri 'http://127.0.0.1:3000/api/health' -TimeoutSec 10
    if (-not $health.ok -or $health.app -ne 'FinanceOS' -or $health.preview) { throw 'Unexpected Stable health' }
    if ((Get-Content -LiteralPath (Join-Path $data 'built.sha') -Raw).Trim() -ne $Revision) { throw 'Built revision mismatch' }
    if ((Invoke-FixtureGit @('-C',$client,'rev-parse','HEAD')) -ne $Revision) { throw 'Checkout revision mismatch' }
    if ((Invoke-FixtureGit @('-C',$client,'status','--porcelain'))) { throw 'Dirty installed checkout' }
    foreach ($name in @('server.pid','background-sync.pid')) {
        $managedId = [int](Get-Content -LiteralPath (Join-Path $data $name) -Raw).Trim()
        if (-not (Get-Process -Id $managedId -ErrorAction SilentlyContinue)) { throw ('Missing owned process: '+$name) }
    }
    $export = Invoke-RestMethod -Uri 'http://127.0.0.1:3000/api/export' -TimeoutSec 30
    if (@($export.connections).Count -ne 0) { throw 'Unexpected connections in disposable profile' }
}
function Stop-Installed {
    Invoke-InstalledShortcut $shortcut.Stop
    Start-Sleep -Milliseconds 750
    if ((Test-Path (Join-Path $data 'server.pid')) -or (Test-Path (Join-Path $data 'background-sync.pid')) -or (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue)) { throw 'Stop did not release owned processes/port' }
    if ($sentinel.HasExited) { throw 'Unrelated sentinel process was terminated' }
}
function Invoke-Fixture([string]$Mode,[string]$File=$database) {
    & node (Join-Path $PSScriptRoot 'rehearse-launcher-fixture.mjs') $Mode $client $File $oracle
    if ($LASTEXITCODE -ne 0) { throw ('Synthetic fixture check failed: '+$Mode) }
}
try {
    if (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue) { throw 'Port 3000 already occupied; never terminate its owner' }
    if ($env:FINANCEOS_DATA_DIR -or $env:FINANCEOS_PREVIEW -eq '1') { throw 'Conflicting profile environment' }
    $env:FINANCEOS_EXTERNAL_PRICE_FETCH='off'
    $env:FINANCEOS_LOCAL_MODEL_ENABLED='0'
    $env:FINANCEOS_LOCAL_MODEL_FINANCIAL_DATA='0'
    $env:NEXT_TELEMETRY_DISABLED='1'
    New-Item -ItemType Directory -Path $root,$desktop,$env:LOCALAPPDATA -Force | Out-Null
    if (Test-Path -LiteralPath $data) { throw 'Disposable profile already exists' }
    [void](Invoke-FixtureGit @('-C',$repo,'merge-base','--is-ancestor',$Baseline,$Candidate))
    [void](Invoke-FixtureGit @('init','--bare','--initial-branch=buuk',$origin))
    [void](Invoke-FixtureGit @('-C',$repo,'push',$origin,("${Baseline}:refs/heads/buuk")))
    [void](Invoke-FixtureGit @('clone','-c','core.autocrlf=false','--branch','buuk',$origin,$client))
    if ((Invoke-FixtureGit @('-C',$client,'rev-parse','HEAD')) -ne $Baseline) { throw 'Baseline clone mismatch' }
    if ([IO.Path]::GetFullPath((Invoke-FixtureGit @('-C',$client,'remote','get-url','origin'))) -ne [IO.Path]::GetFullPath($origin)) { throw 'Origin not disposable' }
    # Real shared installer function, with a temporary Desktop, not the runner's desktop.
    . (Join-Path $client 'scripts\desktop-shortcuts.ps1')
    $shortcut = Install-FinanceOsDesktopShortcuts -RepoRoot $client -DesktopDirectory $desktop -LauncherDirectory $launcher
    # Explicit owned unrelated PowerShell process; never use an arbitrary PID.
    $sentinel = Start-Process -FilePath 'powershell.exe' -ArgumentList '-NoProfile','-Command','Start-Sleep -Seconds 1800' -WindowStyle Hidden -PassThru
    Invoke-InstalledShortcut $shortcut.Start
    Assert-Running $Baseline
    Stop-Installed
    $report.checks += 'baseline installed shortcut target launch and stop'
    Invoke-Fixture 'seed'
    Invoke-InstalledShortcut $shortcut.Start
    Assert-Running $Baseline
    Stop-Installed
    Invoke-Fixture 'record'
    $report.checks += 'baseline synthetic financial oracle'
    [void](Invoke-FixtureGit @('-C',$repo,'push',$origin,("${Candidate}:refs/heads/buuk")))
    # Same installed shortcuts; remote update downloads current bootstrap/launcher.
    Invoke-InstalledShortcut $shortcut.Start
    Assert-Running $Candidate
    Stop-Installed
    Invoke-Fixture 'verify'
    $checkpoints = @(Get-ChildItem -LiteralPath (Join-Path $data 'recovery') -Directory -Filter 'pre-upgrade-*')
    $matched = @($checkpoints | Where-Object {
        $manifestPath = Join-Path $_.FullName 'checkpoint.json'
        if (Test-Path -LiteralPath $manifestPath) {
            $m = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
            $m.previousBuiltRevision -eq $Baseline -and $m.requestedRevision -eq $Candidate
        }
    })
    if ($matched.Count -ne 1) { throw 'Expected exactly one revision-bound upgrade checkpoint' }
    $checkpoint = Join-Path $matched[0].FullName 'financeos.sqlite'
    & node (Join-Path $client 'scripts\inspect-checkpoint.mjs') $checkpoint
    if ($LASTEXITCODE -ne 0) { throw 'Checkpoint inspection failed' }
    Invoke-Fixture 'verify' $checkpoint
    $report.checks += 'actual local-origin fast-forward, build, revision-bound checkpoint and financial projection parity'
    Invoke-InstalledShortcut $shortcut.Start
    Assert-Running $Candidate
    Stop-Installed
    Invoke-Fixture 'verify'
    $report.checks += 'candidate restart, stop and financial projection parity'
    $report.success=$true
    Write-Output ($report | ConvertTo-Json -Depth 6)
} catch {
    $report.error = $_.Exception.Message
    throw
} finally {
    try {
        if ($shortcut -and ((Test-Path (Join-Path $data 'server.pid')) -or (Test-Path (Join-Path $data 'background-sync.pid')))) { Invoke-InstalledShortcut $shortcut.Stop }
    } finally {
        if ($sentinel) {
            if (-not $sentinel.HasExited) { $sentinel.Kill(); [void]$sentinel.WaitForExit(5000) }
            $sentinel.Dispose()
        }
        $env:LOCALAPPDATA=$oldAppData
        $report | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $reportPath -Encoding UTF8
        if (Test-Path -LiteralPath $root) { Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue }
    }
}
