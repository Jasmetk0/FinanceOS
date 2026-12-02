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
$originalPath = $env:PATH
$oldNoBrowser = $env:FINANCEOS_NO_BROWSER
$baselineProcess = $null
$legacyWrapper = $null
$env:LOCALAPPDATA = Join-Path $root 'disposable appdata'
$data = Join-Path $env:LOCALAPPDATA 'FinanceOS'
$launcher = Join-Path $data 'launcher'
$reportPath = Join-Path $repo 'installed-launcher-report.json'
$oracle = Join-Path $root 'oracle.json'
$database = Join-Path $data 'financeos.sqlite'
$report = [ordered]@{ schema='financeos-installed-launcher-v1'; baseline=$Baseline; candidate=$Candidate; checks=@(); success=$false }
$shortcut = $null
$sentinel = $null
$stage = 'initialization'
$logNames = @('bootstrap.log','launcher.log','build.log','server.log','background-sync.log')
$lastLogState = @{}
function Set-RehearsalStage([string]$Name) {
    $script:stage = $Name
    $report.stage = $Name
    Write-Host ('REHEARSAL STAGE: ' + $Name)
}
function Write-RehearsalProgress {
    foreach ($name in $logNames) {
        $file = Join-Path $data $name
        if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { continue }
        $item = Get-Item -LiteralPath $file
        $state = [string]$item.Length + ':' + $item.LastWriteTimeUtc.Ticks
        if ($lastLogState[$name] -eq $state) { continue }
        $lastLogState[$name] = $state
        $tail = @(Get-Content -LiteralPath $file -Tail 4 -ErrorAction SilentlyContinue)
        foreach ($line in $tail) {
            # This profile contains only synthetic data, but do not print paths,
            # environment values, server output or dependency logs verbatim.
            if ($name -in @('launcher.log','bootstrap.log','background-sync.log')) {
                $safe = ([string]$line).Replace($root,'<fixture>').Replace($repo,'<repo>')
                Write-Host ('['+$name+'] '+$safe.Substring(0,[Math]::Min(500,$safe.Length)))
            }
        }
        Write-Host ('LOG STATE '+$name+' bytes='+$item.Length)
    }
}
function Save-RehearsalDiagnostics {
    $dir = Join-Path $repo 'installed-launcher-diagnostics'
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
    foreach ($name in $logNames) {
        $file = Join-Path $data $name
        if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { continue }
        $tail = @(Get-Content -LiteralPath $file -Tail 100 -ErrorAction SilentlyContinue | ForEach-Object { ([string]$_).Replace($root,'<fixture>').Replace($repo,'<repo>') })
        $tail | Set-Content -LiteralPath (Join-Path $dir $name) -Encoding UTF8
    }
}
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
function Invoke-InstalledShortcut([string]$Path,[switch]$AllowLegacyWrapperWait) {
    $link = (New-Object -ComObject WScript.Shell).CreateShortcut($Path)
    $expected = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    if ($link.TargetPath -ne $expected -or $link.WorkingDirectory -ne $launcher -or -not $link.Arguments.Contains($client)) { throw 'Unexpected installed shortcut target' }
    $process = Start-Process -FilePath $link.TargetPath -ArgumentList $link.Arguments -WorkingDirectory $link.WorkingDirectory -WindowStyle Hidden -PassThru
    $retain = $false
    try {
        $deadline = (Get-Date).AddSeconds(180)
        while (-not $process.WaitForExit(5000)) {
            Write-RehearsalProgress
            foreach ($name in @('launcher.log','bootstrap.log')) {
                $log = Join-Path $data $name
                if ((Test-Path -LiteralPath $log) -and @(Get-Content -LiteralPath $log -Tail 3 | Where-Object { $_ -match ' ERROR: ' }).Count -gt 0) {
                    throw ('Launcher reported an error during '+$stage+'; inspect bounded synthetic logs.')
                }
            }
            if ($AllowLegacyWrapperWait -and (Test-Path -LiteralPath (Join-Path $data 'launcher.log')) -and (Select-String -LiteralPath (Join-Path $data 'launcher.log') -Pattern 'FinanceOS ready; browser launch disabled explicitly.' -SimpleMatch -Quiet)) {
                # Old installed bootstrap waits on its process tree. Verify the
                # real upgraded app, stop its owned workers, then require exit.
                Assert-Running $Candidate
                $script:legacyWrapper = $process
                $retain = $true
                $report.legacyWrapperWait = $true
                Write-Host 'Legacy installed wrapper still waiting after verified candidate readiness.'
                return
            }
            if ((Get-Date) -ge $deadline) { throw ('Installed shortcut target timed out during '+$stage) }
        }
        Write-RehearsalProgress
        if ($process.ExitCode -ne 0) { throw ('Installed shortcut target failed: ' + $process.ExitCode) }
    } finally {
        if (-not $retain) {
            if (-not $process.HasExited) { & taskkill.exe /PID $process.Id /T /F *> $null; [void]$process.WaitForExit(5000) }
            $process.Dispose()
        }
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
    if ($script:legacyWrapper) {
        if (-not $script:legacyWrapper.WaitForExit(30000) -or $script:legacyWrapper.ExitCode -ne 0) { throw 'Legacy wrapper did not exit cleanly after verified shutdown' }
        $script:legacyWrapper.Dispose(); $script:legacyWrapper=$null
        $report.legacyWrapperExitAfterStop=$true
    }
}
function Initialize-BaselineProfile {
    $script:baselineProcess = Start-Process -FilePath $primaryNode.Source -ArgumentList @('node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port','3000') -WorkingDirectory $client -WindowStyle Hidden -PassThru
    $deadline = (Get-Date).AddSeconds(75)
    $ready = $false
    while ((Get-Date) -lt $deadline) {
        if ($script:baselineProcess.HasExited) { throw 'Baseline server exited' }
        try {
            $health = Invoke-RestMethod -Uri 'http://127.0.0.1:3000/api/health' -TimeoutSec 2
            if ($health.ok -and $health.app -eq 'FinanceOS') { $ready=$true; break }
        } catch {}
        Start-Sleep -Milliseconds 500
    }
    if (-not $ready) { throw 'Baseline server not ready' }
    $export = Invoke-RestMethod -Uri 'http://127.0.0.1:3000/api/export' -TimeoutSec 30
    if (@($export.connections).Count -ne 0) { throw 'Unexpected baseline connections' }
    # Terminate only the owned baseline process tree in the disposable profile.
    & taskkill.exe /PID $script:baselineProcess.Id /T /F *> $null
    [void]$script:baselineProcess.WaitForExit(5000)
    if (-not $script:baselineProcess.HasExited) { throw 'Baseline process did not stop' }
    $script:baselineProcess.Dispose(); $script:baselineProcess=$null
    if (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue) { throw 'Baseline port did not close' }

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
    # V121 has a confirmed multi-node lookup defect. Give only the old
    # version a single Node directory; the candidate must handle duplicates.
    $primaryNode = Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1
    $primaryDir = Split-Path -Parent $primaryNode.Source
    $singleNodePath = @($primaryDir) + @($originalPath -split ';' | Where-Object {
        $_ -and $_ -ne $primaryDir -and -not (Test-Path -LiteralPath (Join-Path $_ 'node.exe') -PathType Leaf)
    })
    $env:PATH = $singleNodePath -join ';'
    if (@(Get-Command node.exe -CommandType Application -All).Count -ne 1) { throw 'Baseline single-Node PATH setup failed' }
    # The old launcher reached healthy server + scheduled backup but blocked
    # at shell URL opening on hosted Windows. Establish an exact old build
    # and synthetic profile directly, without modifying baseline source.
    Set-RehearsalStage 'prepare exact baseline build without desktop shell'
    New-Item -ItemType Directory -Path $data -Force | Out-Null
    Push-Location $client
    try {
        $previous = $ErrorActionPreference
        try {
            $ErrorActionPreference = 'Continue'
            & npm.cmd ci --no-audit --no-fund
            if ($LASTEXITCODE -ne 0) { throw 'Baseline npm ci failed' }
            & npm.cmd run build
            if ($LASTEXITCODE -ne 0) { throw 'Baseline build failed' }
        } finally { $ErrorActionPreference = $previous }
        Initialize-BaselineProfile
        Set-Content -LiteralPath (Join-Path $data 'built.sha') -Value $Baseline -Encoding ASCII
        Set-Content -LiteralPath (Join-Path $data 'installed-package-lock.sha256') -Value (Get-FileHash -Algorithm SHA256 -Path 'package-lock.json').Hash -Encoding ASCII
    } finally { Pop-Location }
    Set-RehearsalStage 'seed synthetic database'
    Invoke-Fixture 'seed'
    # Let the original version apply its normal startup repairs before recording the oracle.
    Initialize-BaselineProfile
    Invoke-Fixture 'record'
    $report.baselineMode = 'exact production build initialized directly; installed V121 shortcut retained'
    $report.checks += 'baseline exact build and isolated synthetic database'
    $report.checks += 'baseline synthetic financial oracle'
    [void](Invoke-FixtureGit @('-C',$repo,'push',$origin,("${Candidate}:refs/heads/buuk")))
    # Same installed shortcuts; remote update downloads current bootstrap/launcher.
    # Preserve the selected Node runtime, but expose a second concrete binary.
    # The extra directory is synthetic; it is not used as the primary runtime.
    $duplicateNode = Join-Path $root 'second node installation'
    New-Item -ItemType Directory -Path $duplicateNode -Force | Out-Null
    Copy-Item -LiteralPath $primaryNode.Source -Destination (Join-Path $duplicateNode 'node.exe')
    $env:PATH = "$primaryDir;$duplicateNode;$originalPath"
    $report.candidateNodeMatches = @(Get-Command node.exe -CommandType Application -All).Count
    if ($report.candidateNodeMatches -lt 2) { throw 'Candidate multi-Node fixture missing' }
    $env:FINANCEOS_NO_BROWSER='1'
    Set-RehearsalStage 'candidate update via installed shortcut'
    Invoke-InstalledShortcut $shortcut.Start -AllowLegacyWrapperWait
    Assert-Running $Candidate
    Stop-Installed
    Invoke-Fixture 'verify'
    Set-RehearsalStage 'inspect revision-bound checkpoint'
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
    Set-RehearsalStage 'reinstall corrected bootstrap in disposable shortcuts'
    . (Join-Path $client 'scripts\desktop-shortcuts.ps1')
    $shortcut = Install-FinanceOsDesktopShortcuts -RepoRoot $client -DesktopDirectory $desktop -LauncherDirectory $launcher
    Set-RehearsalStage 'candidate restart with corrected installed bootstrap'
    Invoke-InstalledShortcut $shortcut.Start
    Assert-Running $Candidate
    Stop-Installed
    Invoke-Fixture 'verify'
    $report.checks += 'candidate restart, stop and financial projection parity'
    Set-RehearsalStage 'completed'
    $report.success=$true
    Write-Output ($report | ConvertTo-Json -Depth 6)
} catch {
    $report.error = $_.Exception.Message
    Write-RehearsalProgress
    Save-RehearsalDiagnostics
    throw
} finally {
    try {
        if ($shortcut -and ((Test-Path (Join-Path $data 'server.pid')) -or (Test-Path (Join-Path $data 'background-sync.pid')))) { Invoke-InstalledShortcut $shortcut.Stop }
    } finally {
        if ($script:legacyWrapper) {
            if (-not $script:legacyWrapper.HasExited) { & taskkill.exe /PID $script:legacyWrapper.Id /T /F *> $null; [void]$script:legacyWrapper.WaitForExit(5000) }
            $script:legacyWrapper.Dispose(); $script:legacyWrapper=$null
        }
        if ($baselineProcess) {
            if (-not $baselineProcess.HasExited) { $baselineProcess.Kill(); [void]$baselineProcess.WaitForExit(5000) }
            $baselineProcess.Dispose()
        }
        if ($sentinel) {
            if (-not $sentinel.HasExited) { $sentinel.Kill(); [void]$sentinel.WaitForExit(5000) }
            $sentinel.Dispose()
        }
        Save-RehearsalDiagnostics
        $env:FINANCEOS_NO_BROWSER=$oldNoBrowser
        $env:PATH=$originalPath
        $env:LOCALAPPDATA=$oldAppData
        $report | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $reportPath -Encoding UTF8
        if (Test-Path -LiteralPath $root) { Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue }
    }
}
