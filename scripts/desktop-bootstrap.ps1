param(
    [Parameter(Mandatory = $true)]
    [string]$RepoRoot,

    [switch]$RemoteStage
)

$ErrorActionPreference = "Stop"

$resolvedRepoRoot = (Resolve-Path $RepoRoot).Path
$dataDir = if ($env:LOCALAPPDATA) {
    Join-Path $env:LOCALAPPDATA "FinanceOS"
} else {
    Join-Path $env:USERPROFILE ".financeos\FinanceOS"
}
$launcherDir = Join-Path $dataDir "launcher"
$cachedBootstrap = Join-Path $launcherDir "desktop-bootstrap.latest.ps1"
$cachedLauncher = Join-Path $launcherDir "start-financeos.latest.ps1"
$bootstrapLog = Join-Path $dataDir "bootstrap.log"

New-Item -ItemType Directory -Force -Path $launcherDir | Out-Null

function Write-BootstrapLog([string]$Message) {
    $line = "{0:u} {1}" -f (Get-Date), $Message
    Add-Content -Path $bootstrapLog -Value $line -Encoding UTF8
}

function Show-BootstrapError([string]$Message) {
    try {
        Add-Type -AssemblyName PresentationFramework
        [System.Windows.MessageBox]::Show(
            $Message,
            "FinanceOS Launcher",
            [System.Windows.MessageBoxButton]::OK,
            [System.Windows.MessageBoxImage]::Error
        ) | Out-Null
    } catch {
    }
}

function Invoke-GitProcess(
    [string[]]$Arguments,
    [ValidateRange(1,600)][int]$TimeoutSeconds = 120
) {
    $gitCommand = Get-Command git.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $gitCommand) {
        throw "Git was not found in PATH."
    }

    $startInfo = New-Object System.Diagnostics.ProcessStartInfo
    $startInfo.FileName = $gitCommand.Source
    $startInfo.UseShellExecute = $false
    $startInfo.CreateNoWindow = $true
    $startInfo.RedirectStandardOutput = $true
    $startInfo.RedirectStandardError = $true
    $startInfo.RedirectStandardInput = $true
    $startInfo.EnvironmentVariables["GIT_TERMINAL_PROMPT"] = "0"
    $startInfo.EnvironmentVariables["GCM_INTERACTIVE"] = "Never"
    $startInfo.Arguments = (
        $Arguments |
            ForEach-Object { '"' + ([string]$_).Replace('"', '\"') + '"' }
    ) -join " "

    $process = New-Object System.Diagnostics.Process
    $process.StartInfo = $startInfo
    $started = $false
    $clock = [System.Diagnostics.Stopwatch]::StartNew()
    try {
        $started = $process.Start()
        if (-not $started) { throw "Git process could not be started." }
        $process.StandardInput.Close()

        # Drain both pipes concurrently. Git writes fetch progress and ref updates
        # to stderr; sequential ReadToEnd calls can deadlock on a full pipe.
        $stdoutTask = $process.StandardOutput.ReadToEndAsync()
        $stderrTask = $process.StandardError.ReadToEndAsync()
        $remaining = [int][Math]::Max(0, $TimeoutSeconds * 1000 - $clock.ElapsedMilliseconds)
        if (-not $process.WaitForExit($remaining)) {
            throw "Git command timed out after $TimeoutSeconds seconds."
        }
        $remaining = [int][Math]::Max(0, $TimeoutSeconds * 1000 - $clock.ElapsedMilliseconds)
        if (-not [System.Threading.Tasks.Task]::WaitAll(
            [System.Threading.Tasks.Task[]]@($stdoutTask, $stderrTask), $remaining
        )) {
            throw "Git output did not close within $TimeoutSeconds seconds."
        }

        return [PSCustomObject]@{
            ExitCode = $process.ExitCode
            StdOut = $stdoutTask.Result
            StdErr = $stderrTask.Result
        }
    } finally {
        if ($started -and -not $process.HasExited) {
            # Terminate only this Git invocation and its descendants, not other
            # Git processes or the FinanceOS server.
            try {
                $killer = Start-Process -FilePath (Join-Path $env:SystemRoot "System32\taskkill.exe") -ArgumentList @("/PID", [string]$process.Id, "/T", "/F") -WindowStyle Hidden -PassThru
                try {
                    if (-not $killer.WaitForExit(5000)) { $killer.Kill() }
                } finally { $killer.Dispose() }
            } catch {
                # Fall back to the direct child if tree termination is unavailable.
            }
            if (-not $process.HasExited) {
                try { $process.Kill() } catch {}
                [void]$process.WaitForExit(5000)
            }
        }
        $process.Dispose()
    }
}

function Invoke-PowerShellScript(
    [string]$Script,
    [string[]]$ExtraArguments
) {
    $powerShell = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
    $arguments = @(
        "-NoProfile",
        "-ExecutionPolicy", "Bypass",
        "-WindowStyle", "Hidden",
        "-File", ('"' + $Script + '"')
    ) + $ExtraArguments

    # Start-Process -Wait waits for the entire process tree on Windows.
    # The launcher intentionally leaves the server and sync worker running.
    # Wait only for this direct child and propagate its exit code.
    $process = Start-Process -FilePath $powerShell -ArgumentList $arguments -WindowStyle Hidden -PassThru
    try {
        $process.WaitForExit()
        return [PSCustomObject]@{ ExitCode = $process.ExitCode }
    } finally {
        $process.Dispose()
    }
}

function Read-RemoteScript([string]$Path) {
    $result = Invoke-GitProcess @(
        "-C", $resolvedRepoRoot,
        "show", ("origin/buuk:" + $Path)
    )
    if ($result.ExitCode -ne 0 -or [string]::IsNullOrWhiteSpace($result.StdOut)) {
        if (-not [string]::IsNullOrWhiteSpace($result.StdErr)) {
            Write-BootstrapLog ("git show failed: " + $result.StdErr.Trim())
        }
        return $null
    }
    return $result.StdOut.TrimEnd()
}

try {
    Write-BootstrapLog (
        "Bootstrap started" +
        $(if ($RemoteStage) { " (remote stage)." } else { "." })
    )

    if (-not (Test-Path (Join-Path $resolvedRepoRoot ".git"))) {
        throw "FinanceOS Git repository was not found at $resolvedRepoRoot."
    }

    $remoteAvailable = $false
    try {
        $fetchResult = Invoke-GitProcess @(
            "-C", $resolvedRepoRoot,
            "fetch", "--no-tags", "--no-recurse-submodules", "origin", "+refs/heads/buuk:refs/remotes/origin/buuk"
        )
    } catch {
        $fetchResult = [PSCustomObject]@{ ExitCode = 1; StdOut = ""; StdErr = $_.Exception.Message }
    }
    if ($fetchResult.ExitCode -eq 0) {
        $remoteAvailable = $true
        Write-BootstrapLog "Fetched origin/buuk."
        if (-not [string]::IsNullOrWhiteSpace($fetchResult.StdErr)) {
            Write-BootstrapLog ("git fetch: " + $fetchResult.StdErr.Trim())
        }
    } else {
        Write-BootstrapLog (
            "git fetch failed (exit " +
            $fetchResult.ExitCode +
            "): " +
            $fetchResult.StdErr.Trim()
        )
        Write-BootstrapLog "Cached/local fallback will be used where possible."
    }

    # The installed bootstrap is only a stable loader. Whenever GitHub is
    # reachable, run the current bootstrap from origin/buuk so future launcher
    # protocol changes can repair themselves without reinstalling the shortcut.
    if (-not $RemoteStage -and $remoteAvailable) {
        $bootstrapText = Read-RemoteScript "scripts/desktop-bootstrap.ps1"
        if ($bootstrapText) {
            Set-Content -Path $cachedBootstrap -Value $bootstrapText -Encoding UTF8
            Write-BootstrapLog "Downloaded current bootstrap from origin/buuk."

            $remoteProcess = Invoke-PowerShellScript $cachedBootstrap @(
                "-RepoRoot", ('"' + $resolvedRepoRoot + '"'),
                "-RemoteStage"
            )
            exit $remoteProcess.ExitCode
        }

        Write-BootstrapLog "Could not read current bootstrap from origin/buuk; continuing with installed bootstrap."
    }

    $remoteLauncherUpdated = $false
    if ($remoteAvailable) {
        $launcherText = Read-RemoteScript "scripts/start-financeos.ps1"
        if ($launcherText) {
            Set-Content -Path $cachedLauncher -Value $launcherText -Encoding UTF8
            $remoteLauncherUpdated = $true
            Write-BootstrapLog "Downloaded current launcher from origin/buuk."
        } else {
            Write-BootstrapLog "Could not read remote launcher from origin/buuk."
        }
    }

    $launcherToRun = if (Test-Path $cachedLauncher) {
        $cachedLauncher
    } else {
        Join-Path $resolvedRepoRoot "scripts\start-financeos.ps1"
    }

    if (-not (Test-Path $launcherToRun)) {
        throw "No usable FinanceOS launcher is available. Re-run INSTALL_DESKTOP_LAUNCHER.cmd after updating the repository."
    }

    if (-not $remoteLauncherUpdated) {
        Write-BootstrapLog ("Using fallback launcher: " + $launcherToRun)
    }

    $launcherProcess = Invoke-PowerShellScript $launcherToRun @(
        "-RepoRootOverride", ('"' + $resolvedRepoRoot + '"')
    )

    exit $launcherProcess.ExitCode
} catch {
    $message = $_.Exception.Message
    Write-BootstrapLog ("ERROR: " + $message)
    Show-BootstrapError(
        $message +
        [Environment]::NewLine +
        [Environment]::NewLine +
        "Details: " +
        $bootstrapLog
    )
    exit 1
}
