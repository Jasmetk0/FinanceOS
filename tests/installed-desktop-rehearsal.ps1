param(
    [Parameter(Mandatory=$true)][string]$EvidenceDirectory,
    [switch]$EnvironmentProbeOnly
)
$ErrorActionPreference = "Stop"
if ($env:GITHUB_ACTIONS -ne "true" -or $env:OS -ne "Windows_NT") {
    throw "Run this complete desktop rehearsal only on an isolated Windows Actions runner."
}
$sourceRepo = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$baseRevision = "e3e54a4c3f367812a5773d55c2816396b745e32f"
$candidateRevision = "944a9640064e2cdcc3af79510f38a58b4d04411f"
$evidence = [System.IO.Path]::GetFullPath($EvidenceDirectory)
New-Item -ItemType Directory -Force -Path $evidence | Out-Null
$root = Join-Path $env:RUNNER_TEMP ("financeos installed desktop rehearsal " + [Guid]::NewGuid().ToString("N"))
$origin = Join-Path $root "private origin.git"
$client = Join-Path $root "installed checkout"
$primaryLocalAppData = Join-Path $root "primary local appdata"
$primaryData = Join-Path $primaryLocalAppData "FinanceOS"
$recoveryLocalAppData = Join-Path $root "recovered local appdata"
$recoveredData = Join-Path $recoveryLocalAppData "FinanceOS"
$gitConfig = Join-Path $root "private-git-config"
$helper = Join-Path $PSScriptRoot "fixtures\desktop-rehearsal-evidence.mjs"
$gitExe = (Get-Command git.exe -CommandType Application | Select-Object -First 1).Source
$nodeExe = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$cmdExe = Join-Path $env:SystemRoot "System32\cmd.exe"
$powerShellExe = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
$desktop = [Environment]::GetFolderPath("Desktop")
$startShortcut = Join-Path $desktop "FinanceOS.lnk"
$stopShortcut = Join-Path $desktop "FinanceOS Stop.lnk"
$legacyShortcut = Join-Path $desktop "FinanceOS.cmd"
$installedBootstrap = Join-Path $primaryData "launcher\desktop-bootstrap.ps1"
$installedStop = Join-Path $primaryData "launcher\stop-financeos.ps1"
$ownedProcesses = @{}
$stageEvidence = [System.Collections.Generic.List[object]]::new()
$createdLinks = $false
$installerVerified = $false
$script:shortcutExecutions = 0
$createdDesktop = $false
$success = $false
$failure = $null
$environmentNames = @("LOCALAPPDATA","FINANCEOS_DATA_DIR","FINANCEOS_PREVIEW","FINANCEOS_NO_BROWSER",
    "FINANCEOS_EXTERNAL_PRICE_FETCH","NEXT_TELEMETRY_DISABLED","PORT","NPM_CONFIG_CACHE",
    "GIT_CONFIG_GLOBAL","GIT_CONFIG_NOSYSTEM","GIT_TERMINAL_PROMPT","GCM_INTERACTIVE")
$savedEnvironment = @{}
foreach ($name in $environmentNames) { $savedEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, "Process") }

function Save-Json([string]$Path, [object]$Value) {
    ConvertTo-Json -InputObject $Value -Depth 100 | Set-Content -LiteralPath $Path -Encoding utf8
}
function Quote-Argument([string]$Value) {
    return '"' + $Value.Replace('"','\"') + '"'
}
function Join-Arguments([string[]]$Values) {
    return (($Values | ForEach-Object { Quote-Argument $_ }) -join " ")
}
function Stop-OwnProcessTree([System.Diagnostics.Process]$Process) {
    if ($null -eq $Process -or $Process.HasExited) { return }
    $killer = Start-Process -FilePath (Join-Path $env:SystemRoot "System32\taskkill.exe") -ArgumentList @("/PID",[string]$Process.Id,"/T","/F") -WindowStyle Hidden -PassThru
    try {
        if (-not $killer.WaitForExit(10000)) { $killer.Kill(); [void]$killer.WaitForExit(3000) }
    } finally { $killer.Dispose() }
    if (-not $Process.WaitForExit(10000)) { $Process.Kill(); [void]$Process.WaitForExit(3000) }
}
function Invoke-CheckedCommand {
    param([string]$Executable, [string]$Arguments, [string]$WorkingDirectory = $sourceRepo, [int]$TimeoutSeconds = 120)
    $info = [System.Diagnostics.ProcessStartInfo]::new()
    $info.FileName = $Executable
    $info.Arguments = $Arguments
    $info.WorkingDirectory = $WorkingDirectory
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardInput = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.StandardOutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $info.StandardErrorEncoding = [System.Text.UTF8Encoding]::new($false)
    $process = [System.Diagnostics.Process]::new()
    $process.StartInfo = $info
    $started = $false
    try {
        $started = $process.Start()
        if (-not $started) { throw "Could not start owned rehearsal command." }
        $process.StandardInput.Close()
        $stdout = $process.StandardOutput.ReadToEndAsync()
        $stderr = $process.StandardError.ReadToEndAsync()
        if (-not $process.WaitForExit($TimeoutSeconds * 1000)) { throw "Owned command exceeded its deadline: $Executable" }
        if (-not [System.Threading.Tasks.Task]::WaitAll([System.Threading.Tasks.Task[]]@($stdout,$stderr),10000)) { throw "Owned command output did not close." }
        $result = [PSCustomObject]@{ ExitCode=$process.ExitCode; StdOut=$stdout.Result; StdErr=$stderr.Result }
        if ($result.ExitCode -ne 0) {
            throw ("Owned command failed ({0}): {1} {2}" -f $result.ExitCode,$Executable,($result.StdErr + $result.StdOut))
        }
        return $result
    } finally {
        if ($started -and -not $process.HasExited) { Stop-OwnProcessTree $process }
        $process.Dispose()
    }
}
function Write-ChildEnvironmentEvidence([string]$Label) {
    $probePath = Join-Path $root "windows-powershell-environment-probe.ps1"
    $probeSource = @'
$ErrorActionPreference = "Continue"
[Console]::WriteLine("CHILD_PS_VERSION=" + $PSVersionTable.PSVersion.ToString())
[Console]::WriteLine("CHILD_PS_EDITION=" + $PSVersionTable.PSEdition)
[Console]::WriteLine("CHILD_PS_MODULE_PATH=" + $env:PSModulePath)
foreach ($module in @(Get-Module -ListAvailable Microsoft.PowerShell.Utility)) {
    [Console]::WriteLine("AVAILABLE_UTILITY_MODULE=" + $module.Version.ToString() + " | " + $module.Path)
}
$hashAvailable = $false
foreach ($name in @("Get-FileHash","Get-NetTCPConnection","Get-CimInstance","git.exe","npm.cmd","node.exe")) {
    try {
        $command = Get-Command $name -ErrorAction Stop | Select-Object -First 1
        [Console]::WriteLine("COMMAND=" + $name + " | " + $command.CommandType + " | " + $command.Source + " | " + $command.Module.Path + " | " + $command.Path)
        if ($name -eq "Get-FileHash") { $hashAvailable = $true }
    } catch {
        [Console]::WriteLine("COMMAND_UNAVAILABLE=" + $name + " | " + $_.Exception.Message)
    }
}
[Console]::WriteLine("GET_FILE_HASH_AVAILABLE=" + $hashAvailable.ToString().ToLowerInvariant())
exit 0
'@
    Set-Content -LiteralPath $probePath -Value $probeSource -Encoding UTF8
    $result = Invoke-CheckedCommand $powerShellExe (Join-Arguments @("-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File",$probePath)) -TimeoutSeconds 30
    $text = "PARENT_PS_VERSION=" + $PSVersionTable.PSVersion.ToString() + [Environment]::NewLine +
        "PARENT_PS_EDITION=" + $PSVersionTable.PSEdition + [Environment]::NewLine +
        "PARENT_PS_MODULE_PATH=" + $env:PSModulePath + [Environment]::NewLine + $result.StdOut + $result.StdErr
    Set-Content -LiteralPath (Join-Path $evidence ("module-environment-" + $Label + ".log")) -Value $text -Encoding UTF8
    Write-Output $text
    return $result.StdOut
}

function Invoke-FixtureGit([string[]]$GitArguments) {
    return (Invoke-CheckedCommand $gitExe (Join-Arguments $GitArguments)).StdOut.Trim()
}
function Invoke-Evidence([string[]]$Arguments) {
    $result = Invoke-CheckedCommand $nodeExe (Join-Arguments (@($helper) + $Arguments)) -TimeoutSeconds 120
    return ($result.StdOut | ConvertFrom-Json)
}
function Normalize-Script([string]$Text) {
    return $Text.TrimStart([char]0xFEFF).Replace([string][char]13,"").TrimEnd()
}
function Assert-CopiedSource([string]$Path, [string]$Revision, [string]$RepositoryPath) {
    $expected = Invoke-FixtureGit @("-C",$client,"show",($Revision + ":" + $RepositoryPath))
    if ((Normalize-Script (Get-Content -LiteralPath $Path -Raw)) -cne (Normalize-Script $expected)) {
        throw "Installed/downloaded script differs from the exact production source: $RepositoryPath"
    }
}
function Assert-InstalledShortcuts {
    $shell = New-Object -ComObject WScript.Shell
    foreach ($item in @(
        @{ Path=$startShortcut; Script=$installedBootstrap; Argument=(' -RepoRoot "' + $client + '"') },
        @{ Path=$stopShortcut; Script=$installedStop; Argument=(' -RepoRootOverride "' + $client + '"') }
    )) {
        if (-not (Test-Path -LiteralPath $item.Path -PathType Leaf)) { throw "The real installer did not create its shortcut." }
        $link = $shell.CreateShortcut($item.Path)
        $expected = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $item.Script + '"' + $item.Argument
        if ($link.TargetPath -ne $powerShellExe -or $link.Arguments -cne $expected -or
            $link.WorkingDirectory -ne (Split-Path $installedBootstrap) -or $link.WindowStyle -ne 7) {
            throw "Actual installed shortcut properties differ from the production contract."
        }
    }
    Assert-CopiedSource $installedBootstrap $baseRevision "scripts/desktop-bootstrap.ps1"
    Assert-CopiedSource $installedStop $baseRevision "scripts/stop-financeos.ps1"
}
function Get-Identity([int]$ProcessId) {
    $process = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
    if (-not $process) { return $null }
    try { return [PSCustomObject]@{ Id=$process.Id; StartTicks=[string]$process.StartTime.ToUniversalTime().Ticks; Name=$process.ProcessName } }
    finally { $process.Dispose() }
}
function Test-IdentityAlive([object]$Identity) {
    $current = Get-Identity ([int]$Identity.Id)
    return ($null -ne $current -and $current.StartTicks -eq $Identity.StartTicks)
}
function Record-OwnedProcesses([string]$DataDirectory, [switch]$AllowPartial) {
    . (Join-Path $client "scripts\managed-process-policy.ps1")
    $all = @(Get-CimInstance Win32_Process -OperationTimeoutSec 20)
    $roots = @()
    foreach ($role in @("server","sync")) {
        $pidPath = Join-Path $DataDirectory $(if ($role -eq "server") { "server.pid" } else { "background-sync.pid" })
        if (-not (Test-Path -LiteralPath $pidPath)) {
            if ($AllowPartial) { continue }
            throw "Missing production PID file: $role"
        }
        $number = 0
        if (-not [int]::TryParse((Get-Content -LiteralPath $pidPath -Raw).Trim(),[ref]$number)) { throw "Invalid production PID file." }
        $info = $all | Where-Object ProcessId -eq $number | Select-Object -First 1
        if (-not (Test-FinanceOsManagedProcess $info $role $client (Join-Path $DataDirectory "server.log"))) {
            if ($AllowPartial) { continue }
            throw "Actual managed process ownership did not verify: $role"
        }
        $roots += [PSCustomObject]@{ Id=$number; Role=$role }
    }
    $serverTree = [System.Collections.Generic.HashSet[int]]::new()
    $every = [System.Collections.Generic.HashSet[int]]::new()
    foreach ($entry in $roots) {
        $ids = [System.Collections.Generic.HashSet[int]]::new()
        [void]$ids.Add([int]$entry.Id)
        do {
            $changed = $false
            foreach ($info in $all) {
                if ($ids.Contains([int]$info.ParentProcessId) -and $ids.Add([int]$info.ProcessId)) { $changed = $true }
            }
        } while ($changed)
        foreach ($number in $ids) {
            [void]$every.Add($number)
            if ($entry.Role -eq "server") { [void]$serverTree.Add($number) }
        }
    }
    $identities = @()
    foreach ($number in $every) {
        $identity = Get-Identity $number
        if ($null -eq $identity) { continue }
        $info = $all | Where-Object ProcessId -eq $number | Select-Object -First 1
        $identity | Add-Member -NotePropertyName CommandLine -NotePropertyValue ([string]$info.CommandLine)
        $identity | Add-Member -NotePropertyName ParentId -NotePropertyValue ([int]$info.ParentProcessId)
        $ownedProcesses[[string]$identity.Id + ":" + $identity.StartTicks] = $identity
        $identities += $identity
    }
    if ($AllowPartial) { return $identities }
    $listeners = @(Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue)
    if ($listeners.Count -eq 0) { throw "No actual FinanceOS listener exists." }
    foreach ($listener in $listeners) {
        if ($listener.LocalAddress -ne "127.0.0.1" -or -not $serverTree.Contains([int]$listener.OwningProcess)) {
            throw "The live HTTP listener is not the loopback descendant of the recorded FinanceOS server."
        }
    }
    return $identities
}
function Assert-OldProcessesGone([object[]]$Identities) {
    foreach ($identity in $Identities) {
        if (Test-IdentityAlive $identity) { throw "A previous owned FinanceOS process survived stop/update: $($identity.Id)" }
    }
}
function Assert-Stopped([object[]]$Identities) {
    $deadline = [DateTime]::UtcNow.AddSeconds(25)
    do {
        $alive = @($Identities | Where-Object { Test-IdentityAlive $_ })
        $listening = @(Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue)
        if ($alive.Count -eq 0 -and $listening.Count -eq 0) { break }
        Start-Sleep -Milliseconds 250
    } while ([DateTime]::UtcNow -lt $deadline)
    Assert-OldProcessesGone $Identities
    if (@(Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue).Count -ne 0) { throw "Port 3000 remained occupied after the actual Stop shortcut." }
    $reachable = $false
    try { Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:3000/api/health" -TimeoutSec 2 | Out-Null; $reachable = $true } catch {}
    if ($reachable) { throw "HTTP remained reachable after the actual Stop shortcut." }
}
function Invoke-ActualShortcut([string]$Path, [int]$TimeoutSeconds = 360) {
    $process = Start-Process -FilePath $Path -PassThru
    if ($null -eq $process) { throw "Windows ShellExecute returned no actual shortcut process." }
    try {
        if (-not $process.WaitForExit($TimeoutSeconds * 1000)) { throw "Actual installed shortcut exceeded its deadline: $Path" }
        if ($process.ExitCode -ne 0) { throw "Actual installed shortcut failed with exit code $($process.ExitCode)." }
        $script:shortcutExecutions++
    } finally {
        if (-not $process.HasExited) { Stop-OwnProcessTree $process }
        $process.Dispose()
    }
}
function Save-PhaseLogs([string]$Stage, [string]$DataDirectory) {
    foreach ($name in @("bootstrap.log","launcher.log","build.log","server.log","background-sync.log")) {
        $path = Join-Path $DataDirectory $name
        if (Test-Path -LiteralPath $path -PathType Leaf) { Copy-Item -LiteralPath $path -Destination (Join-Path $evidence ($Stage + "-" + $name)) -Force }
    }
}
function Assert-Revision([string]$Revision, [string]$DataDirectory, [string]$Stage) {
    $actual = Invoke-FixtureGit @("-C",$client,"rev-parse","HEAD")
    if ($actual -ne $Revision) { throw "The actual updater did not reach the pinned production revision." }
    if ((Invoke-FixtureGit @("-C",$client,"status","--porcelain"))) { throw "The production checkout is not clean." }
    if ((Get-Content -LiteralPath (Join-Path $DataDirectory "built.sha") -Raw).Trim() -ne $Revision) { throw "Launcher build evidence does not match the actual production revision." }
    $lockHash = (Get-FileHash -LiteralPath (Join-Path $client "package-lock.json") -Algorithm SHA256).Hash
    if ((Get-Content -LiteralPath (Join-Path $DataDirectory "installed-package-lock.sha256") -Raw).Trim() -ne $lockHash) { throw "Locked dependency evidence does not match." }
    $buildId = (Get-Content -LiteralPath (Join-Path $client ".next\BUILD_ID") -Raw).Trim()
    if ([string]::IsNullOrWhiteSpace($buildId)) { throw "Actual Next production BUILD_ID is empty." }
    Assert-CopiedSource (Join-Path $DataDirectory "launcher\desktop-bootstrap.latest.ps1") $Revision "scripts/desktop-bootstrap.ps1"
    Assert-CopiedSource (Join-Path $DataDirectory "launcher\start-financeos.latest.ps1") $Revision "scripts/start-financeos.ps1"
    $blobs = @{}
    foreach ($path in @("INSTALL_DESKTOP_LAUNCHER.cmd","scripts/install-desktop-launcher.ps1","scripts/desktop-shortcuts.ps1",
        "scripts/desktop-bootstrap.ps1","scripts/start-financeos.ps1","scripts/stop-financeos.ps1",
        "scripts/managed-process-policy.ps1","scripts/background-sync.ps1","scripts/upgrade-checkpoint.mjs",
        "scripts/runtime-preflight.mjs","package.json","package-lock.json")) {
        $blobs[$path] = Invoke-FixtureGit @("-C",$client,"rev-parse",("HEAD:" + $path))
        $expected = Invoke-FixtureGit @("-C",$sourceRepo,"rev-parse",($Revision + ":" + $path))
        if ($blobs[$path] -ne $expected) { throw "A production source blob changed in the rehearsal." }
    }
    $record = [PSCustomObject]@{
        stage=$Stage; revision=$Revision; tree=(Invoke-FixtureGit @("-C",$client,"rev-parse","HEAD^{tree}"))
        clean=$true; buildId=$buildId; lockSha256=$lockHash; productionBlobs=$blobs
        cachedScriptsMatchProductionText=$true
    }
    $stageEvidence.Add($record)
    Save-Json (Join-Path $evidence "production-source-parity.json") ($stageEvidence.ToArray())
    Save-PhaseLogs $Stage $DataDirectory
}
function Stop-ActualApplication([object[]]$Identities) {
    Invoke-ActualShortcut $stopShortcut 45
    Assert-Stopped $Identities
}
function Cleanup-RecordedProcesses {
    foreach ($identity in @($ownedProcesses.Values)) {
        if (-not (Test-IdentityAlive $identity)) { continue }
        $process = Get-Process -Id ([int]$identity.Id) -ErrorAction Stop
        try {
            if ([string]$process.StartTime.ToUniversalTime().Ticks -eq $identity.StartTicks) { Stop-OwnProcessTree $process }
        } finally { $process.Dispose() }
    }
}

if ($EnvironmentProbeOnly) {
    try {
        New-Item -ItemType Directory -Path $root -Force | Out-Null
        $env:LOCALAPPDATA = $primaryLocalAppData
        # Evidence only: this intentionally records whether the original pwsh7
        # parent can resolve Windows PowerShell modules, without launching app code.
        [void](Write-ChildEnvironmentEvidence "from-pwsh7")
    } finally {
        $env:LOCALAPPDATA = $savedEnvironment["LOCALAPPDATA"]
        if (Test-Path -LiteralPath $root) { Remove-Item -LiteralPath $root -Recurse -Force }
    }
    exit 0
}

try {
    if ([string]::IsNullOrWhiteSpace($desktop)) { throw "The Windows Desktop special folder is unavailable." }
    foreach ($path in @($startShortcut,$stopShortcut,$legacyShortcut)) {
        if (Test-Path -LiteralPath $path) { throw "Refusing to overwrite an existing desktop launcher on this runner: $path" }
    }
    if (@(Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue).Count -ne 0) { throw "The isolated rehearsal requires unused port 3000." }
    if (-not (Test-Path -LiteralPath $desktop -PathType Container)) {
        New-Item -ItemType Directory -Path $desktop | Out-Null
        $createdDesktop = $true
    }
    New-Item -ItemType Directory -Path $root -Force | Out-Null
    Set-Content -LiteralPath $gitConfig -Value "" -Encoding ASCII
    $env:GIT_CONFIG_GLOBAL = $gitConfig
    $env:GIT_CONFIG_NOSYSTEM = "1"
    $env:GIT_TERMINAL_PROMPT = "0"
    $env:GCM_INTERACTIVE = "Never"
    $env:LOCALAPPDATA = $primaryLocalAppData
    Remove-Item Env:FINANCEOS_DATA_DIR -ErrorAction SilentlyContinue
    $env:FINANCEOS_PREVIEW = "0"
    $env:FINANCEOS_NO_BROWSER = "1"
    $env:FINANCEOS_EXTERNAL_PRICE_FETCH = "off"
    $env:NEXT_TELEMETRY_DISABLED = "1"
    $env:PORT = "3000"
    $env:NPM_CONFIG_CACHE = Join-Path $root "private npm cache"
    if ($PSVersionTable.PSEdition -ne "Desktop" -or $PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1) { throw "The lifecycle driver must use real Windows PowerShell 5.1." }
    $environmentEvidence = Write-ChildEnvironmentEvidence "from-windowsps5"
    if (-not (($environmentEvidence -join [Environment]::NewLine).Contains("GET_FILE_HASH_AVAILABLE=true"))) { throw "Windows PowerShell child cannot resolve its standard Get-FileHash function." }
    [void](Invoke-FixtureGit @("-C",$sourceRepo,"cat-file","-e",($baseRevision + "^{commit}")))
    [void](Invoke-FixtureGit @("-C",$sourceRepo,"cat-file","-e",($candidateRevision + "^{commit}")))
    [void](Invoke-FixtureGit @("init","--bare","--initial-branch=buuk",$origin))
    [void](Invoke-FixtureGit @("-C",$origin,"fetch","--no-tags",$sourceRepo,($baseRevision + ":refs/heads/buuk"),($candidateRevision + ":refs/heads/rehearsal-candidate")))
    [void](Invoke-FixtureGit @("clone","--no-hardlinks","--branch","buuk",$origin,$client))
    if (Test-Path -LiteralPath (Join-Path $client "node_modules")) { throw "Cold installation already has dependencies." }
    if (Test-Path -LiteralPath (Join-Path $client ".next")) { throw "Cold installation already has a build." }
    $createdLinks = $true
    $installer = Join-Path $client "INSTALL_DESKTOP_LAUNCHER.cmd"
    $install = Invoke-CheckedCommand $cmdExe ('/d /s /c ""' + $installer + '""') $client 90
    Set-Content -LiteralPath (Join-Path $evidence "actual-installer.log") -Value ($install.StdOut + $install.StdErr) -Encoding utf8
    Assert-InstalledShortcuts
    $installerVerified = $true
    Write-Output "PHASE installed: the real .cmd installer created the actual production .lnk shortcuts."

    Invoke-ActualShortcut $startShortcut
    $baseProcesses = @(Record-OwnedProcesses $primaryData)
    Assert-Revision $baseRevision $primaryData "base-cold"
    $baseBuildId = $stageEvidence[0].buildId
    $seedBackup = Join-Path $evidence "base-seeded-export.json"
    $seed = Invoke-Evidence @("seed",$seedBackup)
    Save-Json (Join-Path $evidence "base-application.json") $seed
    $docs = Invoke-Evidence @("docs",$client,$evidence)
    Write-Output ("Installed Next.js " + $docs.version + " CLI documentation read from the actual fixture package:")
    Write-Output $docs.excerpt
    Write-Output "PHASE cold-start: actual shortcut -> installed bootstrap -> npm ci -> production build -> live server -> real API seed passed."

    # The first worker may have backed up an empty database during a slow seed.
    # Preserve that synthetic file as evidence, then start a deterministic daily
    # backup observation with seeded data and no pre-existing daily destination.
    Stop-ActualApplication $baseProcesses
    $backupDirectory = Join-Path $primaryData "backups"
    foreach ($file in @(Get-ChildItem -LiteralPath $backupDirectory -Filter "financeos-*.json" -File -ErrorAction SilentlyContinue)) {
        if ($file.Name -notmatch '^financeos-\d{4}-\d{2}-\d{2}\.json$') { throw "Unexpected backup filename in disposable fixture." }
        Move-Item -LiteralPath $file.FullName -Destination (Join-Path $evidence ("before-backup-observation-" + $file.Name))
    }
    Invoke-ActualShortcut $startShortcut
    $baseWarmProcesses = @(Record-OwnedProcesses $primaryData)
    Assert-Revision $baseRevision $primaryData "base-seeded-relaunch"
    if ($stageEvidence[1].buildId -cne $baseBuildId) { throw "A same-revision base restart unexpectedly rebuilt the production bundle." }
    $beforeUpgrade = Join-Path $evidence "before-upgrade-export.json"
    $baseWarm = Invoke-Evidence @("verify",$seedBackup,$beforeUpgrade,"startup")
    Save-Json (Join-Path $evidence "base-relaunch-application.json") $baseWarm
    $backupDeadline = [DateTime]::UtcNow.AddSeconds(90)
    $dailyBackup = $null
    do {
        $dailyBackup = Get-ChildItem -LiteralPath $backupDirectory -Filter "financeos-*.json" -File -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($dailyBackup) { break }
        Start-Sleep -Milliseconds 500
    } while ([DateTime]::UtcNow -lt $backupDeadline)
    if (-not $dailyBackup) { throw "The actual background worker did not publish its daily backup." }
    . (Join-Path $client "scripts\backup-utils.ps1")
    if (-not (Test-FinanceOsBackup $dailyBackup.FullName)) { throw "The real daily backup failed the production validator." }
    $backupResult = Invoke-Evidence @("backup",$dailyBackup.FullName,$beforeUpgrade)
    Save-Json (Join-Path $evidence "daily-backup-verification.json") $backupResult
    Copy-Item -LiteralPath $dailyBackup.FullName -Destination (Join-Path $evidence "actual-daily-backup.json")
    Save-PhaseLogs "base-daily-backup" $primaryData
    Write-Output "PHASE backup: real Stop.lnk/base relaunch and the real delayed worker preserved and backed up all seeded financial rows."

    [void](Invoke-FixtureGit @("-C",$origin,"update-ref","refs/heads/buuk",$candidateRevision,$baseRevision))
    Invoke-ActualShortcut $startShortcut
    Assert-OldProcessesGone $baseWarmProcesses
    $candidateProcesses = @(Record-OwnedProcesses $primaryData)
    Assert-Revision $candidateRevision $primaryData "candidate-upgrade"
    $candidateBuildId = $stageEvidence[2].buildId
    if ($candidateBuildId -ceq $baseBuildId) { throw "The real code update did not replace the old production bundle." }
    $candidateBackup = Join-Path $evidence "candidate-export.json"
    $upgrade = Invoke-Evidence @("verify",$beforeUpgrade,$candidateBackup,"exact")
    Save-Json (Join-Path $evidence "candidate-application.json") $upgrade
    $checkpoints = @(Get-ChildItem -LiteralPath (Join-Path $primaryData "recovery") -Filter "pre-upgrade-*" -Directory |
        Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName "checkpoint.json") })
    if ($checkpoints.Count -ne 1) { throw "Expected exactly one actual base-to-candidate upgrade checkpoint." }
    $checkpoint = Join-Path $checkpoints[0].FullName "financeos.sqlite"
    $checkpointResult = Invoke-Evidence @("checkpoint",$client,$checkpoint,$beforeUpgrade,(Join-Path $evidence "upgrade-checkpoint.json"))
    Write-Output "PHASE update: the original installed shortcut fetched the exact candidate, stopped old owned processes, checkpointed the base data, rebuilt and served identical financial rows."

    Stop-ActualApplication $candidateProcesses
    Invoke-ActualShortcut $startShortcut
    $relaunchProcesses = @(Record-OwnedProcesses $primaryData)
    Assert-Revision $candidateRevision $primaryData "candidate-relaunch"
    if ($stageEvidence[3].buildId -cne $candidateBuildId) { throw "The same candidate restart did not reuse its production bundle." }
    $relaunch = Invoke-Evidence @("verify",$candidateBackup,(Join-Path $evidence "candidate-relaunch-export.json"),"exact")
    Save-Json (Join-Path $evidence "candidate-relaunch-application.json") $relaunch
    Stop-ActualApplication $relaunchProcesses
    Save-PhaseLogs "candidate-final-stop" $primaryData
    Write-Output "PHASE relaunch: actual Stop.lnk removed server/sync trees and HTTP listener; the installed start shortcut reused and served the exact candidate build and data."

    $rehearsal = Invoke-Evidence @("recovery-copy",$client,$checkpoint,(Join-Path $evidence "recovery-copy.json"))
    if ($rehearsal.sha256 -ne $checkpointResult.sha256) { throw "The recovery copy hash differs from the original upgrade checkpoint." }
    New-Item -ItemType Directory -Path $recoveredData -Force | Out-Null
    Copy-Item -LiteralPath $rehearsal.file -Destination (Join-Path $recoveredData "financeos.sqlite")
    $env:LOCALAPPDATA = $recoveryLocalAppData
    # No build, dependency markers, master keys or credentials are transplanted.
    # The real launcher must establish its own state for this private profile.
    Invoke-ActualShortcut $startShortcut
    $recoveredProcesses = @(Record-OwnedProcesses $recoveredData)
    Assert-Revision $candidateRevision $recoveredData "recovered-candidate"
    $recovery = Invoke-Evidence @("verify",$beforeUpgrade,(Join-Path $evidence "recovered-export.json"),"exact")
    Save-Json (Join-Path $evidence "recovered-application.json") $recovery
    Stop-ActualApplication $recoveredProcesses
    Save-PhaseLogs "recovered-final-stop" $recoveredData
    $checkpointAfter = Invoke-Evidence @("checkpoint",$client,$checkpoint,$beforeUpgrade,(Join-Path $evidence "upgrade-checkpoint-after-recovery.json"))
    if ($checkpointAfter.sha256 -ne $checkpointResult.sha256) { throw "Booting the recovery copy changed the original checkpoint." }
    Assert-InstalledShortcuts
    $success = $true
    Write-Output "PHASE recovery: original checkpoint unchanged; a separate Stable profile booted the candidate via the same real installed shortcut with exact financial row parity."
} catch {
    $failure = $_
    Write-Output ("REHEARSAL FAILED: " + $_.Exception.Message)
} finally {
    # Capture only whitelisted synthetic logs/evidence, never the profile's keys.
    foreach ($pair in @(@("primary-final",$primaryData),@("recovery-final",$recoveredData))) {
        try { Save-PhaseLogs $pair[0] $pair[1] } catch { Write-Output ("Evidence copy failed: " + $_.Exception.Message) }
    }
    try {
        # Pick up a managed child that was created immediately before a failure.
        foreach ($profileDirectory in @($primaryData,$recoveredData)) {
            if (Test-Path -LiteralPath $profileDirectory -PathType Container) {
                try { [void](Record-OwnedProcesses $profileDirectory -AllowPartial) } catch {}
            }
        }
        Cleanup-RecordedProcesses
        foreach ($identity in @($ownedProcesses.Values)) {
            if (Test-IdentityAlive $identity) { throw "An owned rehearsal process remains alive after cleanup." }
        }
        if (@(Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue).Count -ne 0) { throw "A listener remained after rehearsal cleanup." }
        if ($createdLinks) {
            foreach ($path in @($startShortcut,$stopShortcut)) {
                if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force }
            }
        }
        if ($createdDesktop -and (Test-Path -LiteralPath $desktop) -and @(Get-ChildItem -LiteralPath $desktop -Force).Count -eq 0) { Remove-Item -LiteralPath $desktop }
        for ($attempt=0; $attempt -lt 10; $attempt++) {
            if (-not (Test-Path -LiteralPath $root)) { break }
            try { Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction Stop; break }
            catch {
                if ($attempt -eq 9) { throw }
                Start-Sleep -Milliseconds 250
            }
        }
    } catch {
        if ($null -eq $failure) { $failure = $_ }
        $success = $false
        Write-Output ("REHEARSAL CLEANUP FAILED: " + $_.Exception.Message)
    }
    foreach ($name in $environmentNames) { [Environment]::SetEnvironmentVariable($name,$savedEnvironment[$name],"Process") }
    Save-Json (Join-Path $evidence "result.json") @{
        ok=$success; baseRevision=$baseRevision; candidateRevision=$candidateRevision
        actualInstaller=$installerVerified; actualInstalledShortcuts=($script:shortcutExecutions -gt 0)
        actualShortcutExecutions=$script:shortcutExecutions; localBareOrigin=$true
        productionScriptsPatched=$false; brokerCredentialsUsed=$false
        defaultBrowserAssociationTested=$false; dpapiCredentialPreservationTested=$false
        downgradeTested=$false; userComputerTested=$false
        processes=@($ownedProcesses.Values); phases=$stageEvidence.ToArray()
        error=$(if ($failure) { $failure.Exception.Message } else { $null })
    }
}
if ($failure) { throw $failure }
if (-not $success) { throw "Complete installed desktop rehearsal did not finish." }
Write-Output "INSTALLED DESKTOP LIFECYCLE PASSED: real installer, .lnk, bootstrap, npm, base-to-candidate update, stop/relaunch, scheduled backup and isolated checkpoint recovery."
