param(
    [string]$RepoRootOverride = ""
)

$ErrorActionPreference = "Stop"

$repoRoot = if ([string]::IsNullOrWhiteSpace($RepoRootOverride)) {
    (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
} else {
    (Resolve-Path $RepoRootOverride).Path
}
$dataDir = if ($env:LOCALAPPDATA) {
    Join-Path $env:LOCALAPPDATA "FinanceOS"
} else {
    Join-Path $env:USERPROFILE ".financeos\FinanceOS"
}
New-Item -ItemType Directory -Force -Path $dataDir | Out-Null

$launcherLog = Join-Path $dataDir "launcher.log"
$serverLog = Join-Path $dataDir "server.log"
$buildLog = Join-Path $dataDir "build.log"
$buildShaFile = Join-Path $dataDir "built.sha"
$installedLockHashFile = Join-Path $dataDir "installed-package-lock.sha256"
$pidFile = Join-Path $dataDir "server.pid"
$syncPidFile = Join-Path $dataDir "background-sync.pid"
$healthUrl = "http://127.0.0.1:3000/api/health"
$appUrl = "http://127.0.0.1:3000"

function Write-LauncherLog([string]$Message) {
    $line = "{0:u} {1}" -f (Get-Date), $Message
    Add-Content -Path $launcherLog -Value $line -Encoding UTF8
}

function Show-ErrorMessage([string]$Message) {
    try {
        Add-Type -AssemblyName PresentationFramework
        [System.Windows.MessageBox]::Show(
            $Message,
            "FinanceOS",
            [System.Windows.MessageBoxButton]::OK,
            [System.Windows.MessageBoxImage]::Error
        ) | Out-Null
    } catch {
    }
}

function Test-ProcessId([string]$Path) {
    if (-not (Test-Path $Path)) { return $false }
    try {
        $processId = [int](Get-Content $Path -Raw)
        if ($processId -le 0) { return $false }
        return $null -ne (Get-Process -Id $processId -ErrorAction SilentlyContinue)
    } catch {
        return $false
    }
}

function Test-FinanceOs {
    try {
        $health = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 2
        return ($health.ok -eq $true -and $health.app -eq "FinanceOS")
    } catch {
        return $false
    }
}

function Invoke-GitProcess([string[]]$Arguments) {
    $gitCommand = Get-Command git -ErrorAction SilentlyContinue
    if (-not $gitCommand) {
        throw "Git was not found in PATH."
    }

    $startInfo = New-Object System.Diagnostics.ProcessStartInfo
    $startInfo.FileName = $gitCommand.Source
    $startInfo.UseShellExecute = $false
    $startInfo.CreateNoWindow = $true
    $startInfo.RedirectStandardOutput = $true
    $startInfo.RedirectStandardError = $true
    $startInfo.Arguments = (
        $Arguments |
            ForEach-Object { '"' + ([string]$_).Replace('"', '\"') + '"' }
    ) -join " "

    $process = New-Object System.Diagnostics.Process
    $process.StartInfo = $startInfo
    [void]$process.Start()

    $stdout = $process.StandardOutput.ReadToEnd()
    $stderr = $process.StandardError.ReadToEnd()
    $process.WaitForExit()

    return [PSCustomObject]@{
        ExitCode = $process.ExitCode
        StdOut = $stdout
        StdErr = $stderr
    }
}

function Invoke-RepoGit([string[]]$Arguments) {
    return Invoke-GitProcess (@("-C", $repoRoot) + $Arguments)
}


function Invoke-NpmProcess(
    [string[]]$Arguments,
    [string]$LogPath = ""
) {
    $npmCommand = Get-Command npm -ErrorAction SilentlyContinue
    if (-not $npmCommand) {
        throw "npm was not found in PATH."
    }

    $tempLog = if ([string]::IsNullOrWhiteSpace($LogPath)) {
        Join-Path $dataDir ("npm-" + [Guid]::NewGuid().ToString("N") + ".log")
    } else {
        $LogPath
    }

    Remove-Item $tempLog -Force -ErrorAction SilentlyContinue

    # Windows PowerShell 5.1 turns native stderr into PowerShell error records.
    # npm routinely writes non-fatal WARN messages to stderr, so temporarily
    # keep them non-terminating and decide success strictly from $LASTEXITCODE.
    $previousErrorActionPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = "Continue"
        & $npmCommand.Source @Arguments *> $tempLog
        $exitCode = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previousErrorActionPreference
    }

    $output = if (Test-Path $tempLog) {
        (Get-Content $tempLog -Raw -ErrorAction SilentlyContinue)
    } else {
        ""
    }

    if ([string]::IsNullOrWhiteSpace($LogPath)) {
        Remove-Item $tempLog -Force -ErrorAction SilentlyContinue
    }

    return [PSCustomObject]@{
        ExitCode = $exitCode
        Output = $output
    }
}

function Stop-ManagedProcesses {
    Write-LauncherLog "Stopping verified FinanceOS processes before dependency/build work."
    . (Join-Path $repoRoot "scripts\managed-process-policy.ps1")
    Stop-FinanceOsManagedProcess $syncPidFile "sync" $repoRoot $serverLog
    Stop-FinanceOsManagedProcess $pidFile "server" $repoRoot $serverLog
    # Never infer ownership from a listening port or a generic Next.js command.
    Start-Sleep -Milliseconds 500
    if (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue) {
        throw "Port 3000 is still occupied. Close the owning application manually; FinanceOS will not terminate an unverified process."
    }
}

$launcherMutex = New-Object System.Threading.Mutex -ArgumentList @(
    $false,
    "Local\FinanceOS-Launcher-SingleInstance"
)
$hasLauncherMutex = $false
try {
    try {
        $hasLauncherMutex = $launcherMutex.WaitOne(0)
    } catch [System.Threading.AbandonedMutexException] {
        $hasLauncherMutex = $true
    }

    if (-not $hasLauncherMutex) {
        Write-LauncherLog "Another FinanceOS launcher instance is already running; exiting duplicate launch."
        exit 0
    }

    Write-LauncherLog "Launcher started."
    if (-not [string]::IsNullOrWhiteSpace($env:FINANCEOS_DATA_DIR) -or $env:FINANCEOS_PREVIEW -eq "1") {
        throw "The desktop launcher requires the standard Stable profile. Use the manual CLI for custom data directories or Preview."
    }

    if (-not (Test-Path (Join-Path $repoRoot ".git"))) {
        throw "FinanceOS Git repository was not found at $repoRoot."
    }

    $git = Get-Command git -ErrorAction SilentlyContinue
    $npm = Get-Command npm -ErrorAction SilentlyContinue
    $node = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue
    if (-not $git) { throw "Git was not found in PATH." }
    if (-not $npm) { throw "npm was not found in PATH." }
    if (-not $node) { throw "Node.js 24 or newer is required. Install Node.js and restart the launcher." }

    Push-Location $repoRoot
    try {
        $statusResult = Invoke-RepoGit @("status", "--porcelain")
        if ($statusResult.ExitCode -ne 0) {
            throw ("Could not read Git status: " + $statusResult.StdErr.Trim())
        }
        $dirty = @(
            $statusResult.StdOut -split "\r?\n" |
                Where-Object { -not [string]::IsNullOrWhiteSpace($_) }
        )
        if ($dirty.Count -gt 0) {
            $dirtyPaths = @(
                $dirty |
                    ForEach-Object {
                        if ($_.Length -gt 3) { $_.Substring(3).Trim() } else { "" }
                    } |
                    Where-Object { -not [string]::IsNullOrWhiteSpace($_) }
            )

            if (
                $dirtyPaths.Count -eq 1 -and
                $dirtyPaths[0].Replace("\\", "/") -eq "package-lock.json"
            ) {
                $recoveryDir = Join-Path $dataDir "recovery"
                New-Item -ItemType Directory -Force -Path $recoveryDir | Out-Null
                $timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
                $lockBackup = Join-Path $recoveryDir ("package-lock." + $timestamp + ".json")
                Copy-Item (Join-Path $repoRoot "package-lock.json") $lockBackup -Force

                Write-LauncherLog (
                    "Only package-lock.json is dirty. Backed it up to " +
                    $lockBackup +
                    " and restoring the tracked version. Older launchers could create this change automatically."
                )
                $restoreResult = Invoke-RepoGit @(
                    "restore", "--source=HEAD", "--", "package-lock.json"
                )
                if ($restoreResult.ExitCode -ne 0) {
                    throw (
                        "Could not restore package-lock.json after creating a recovery backup: " +
                        $restoreResult.StdErr.Trim()
                    )
                }

                $statusResult = Invoke-RepoGit @("status", "--porcelain")
                $dirty = @(
                    $statusResult.StdOut -split "\r?\n" |
                        Where-Object { -not [string]::IsNullOrWhiteSpace($_) }
                )
                if ($statusResult.ExitCode -ne 0 -or $dirty.Count -gt 0) {
                    throw "FinanceOS could not return the repository to a clean state after recovering package-lock.json."
                }
            } else {
                throw "FinanceOS has local uncommitted changes. Commit, stash, or discard them before starting FinanceOS."
            }
        }

        Write-LauncherLog "Fetching GitHub."
        $fetchResult = Invoke-RepoGit @("fetch", "origin", "--prune")
        if ($fetchResult.ExitCode -ne 0) {
            throw ("git fetch failed: " + $fetchResult.StdErr.Trim())
        }

        $switchResult = Invoke-RepoGit @("switch", "buuk")
        if ($switchResult.ExitCode -ne 0) {
            throw ("Could not switch to the buuk branch: " + $switchResult.StdErr.Trim())
        }

        $pullResult = Invoke-RepoGit @("pull", "--ff-only", "origin", "buuk")
        if ($pullResult.ExitCode -ne 0) {
            throw (
                "git pull --ff-only failed. FinanceOS did not overwrite local Git history. " +
                $pullResult.StdErr.Trim()
            )
        }

        $shaResult = Invoke-RepoGit @("rev-parse", "HEAD")
        $repoSha = $shaResult.StdOut.Trim()
        if ($shaResult.ExitCode -ne 0 -or [string]::IsNullOrWhiteSpace($repoSha)) {
            throw "Could not resolve current Git commit."
        }

        # Validate the new checkout and runtime before interrupting the old app.
        $packageLock = Join-Path $repoRoot "package-lock.json"
        if (-not (Test-Path -LiteralPath $packageLock -PathType Leaf)) {
            throw "package-lock.json is missing."
        }
        $preflight = Join-Path $repoRoot "scripts\runtime-preflight.mjs"
        $previousErrorActionPreference = $ErrorActionPreference
        try {
            $ErrorActionPreference = "Continue"
            $preflightOutput = & $node.Source $preflight 2>&1
            $preflightExitCode = $LASTEXITCODE
        } finally {
            $ErrorActionPreference = $previousErrorActionPreference
        }
        if ($preflightExitCode -ne 0) {
            throw ("FinanceOS runtime check failed. " + ($preflightOutput -join " "))
        }
        Write-LauncherLog ($preflightOutput -join " ")

        # Stop the currently running app before npm ci can replace node_modules.
        # Windows keeps modules locked while Node/Next is using them and npm ci
        # otherwise fails with EPERM/ENOENT.
        Stop-ManagedProcesses

        $builtSha = if (Test-Path $buildShaFile) {
            (Get-Content $buildShaFile -Raw).Trim()
        } else {
            ""
        }

        # A new build may migrate the existing SQLite database on first access.
        # Preserve its complete committed contents before touching the build.
        if ($builtSha -ne $repoSha -or -not (Test-Path -LiteralPath (Join-Path $repoRoot ".next\BUILD_ID"))) {
            $checkpointScript = Join-Path $repoRoot "scripts\upgrade-checkpoint.mjs"
            $previousErrorActionPreference = $ErrorActionPreference
            try {
                $ErrorActionPreference = "Continue"
                $previousBuiltRevision = if ($builtSha -match '^[a-f0-9]{40}
                $checkpointExitCode = $LASTEXITCODE
            } finally {
                $ErrorActionPreference = $previousErrorActionPreference
            }
            if ($checkpointExitCode -ne 0) {
                throw ("FinanceOS could not create a verified pre-upgrade database checkpoint. " + ($checkpointOutput -join " "))
            }
            Write-LauncherLog ($checkpointOutput -join " ")
        }

        $nodeModules = Join-Path $repoRoot "node_modules"
        $currentLockHash = (Get-FileHash -Algorithm SHA256 -Path $packageLock).Hash
        $installedLockHash = if (Test-Path $installedLockHashFile) {
            (Get-Content $installedLockHashFile -Raw).Trim()
        } else {
            ""
        }

        $dependenciesNeedInstall =
            -not (Test-Path $nodeModules) -or
            $installedLockHash -ne $currentLockHash

        if ($dependenciesNeedInstall) {
            Write-LauncherLog "Installing exact npm dependencies from package-lock.json."
            $npmCiResult = Invoke-NpmProcess @(
                "ci", "--no-audit", "--no-fund"
            )
            if ($npmCiResult.ExitCode -ne 0) {
                $npmDetail = ($npmCiResult.Output | Out-String).Trim()
                throw (
                    "npm ci failed with exit code " +
                    $npmCiResult.ExitCode +
                    $(if ($npmDetail) { ": " + $npmDetail } else { "." })
                )
            }
            if (-not [string]::IsNullOrWhiteSpace($npmCiResult.Output)) {
                Write-LauncherLog "npm ci completed with output/warnings; see launcher log if troubleshooting."
            }

            # npm ci is expected to be reproducible and must not modify tracked
            # repository files. Fail loudly if a future npm version violates
            # that assumption instead of leaving FinanceOS dirty.
            $postInstallStatus = Invoke-RepoGit @("status", "--porcelain")
            if ($postInstallStatus.ExitCode -ne 0) {
                throw "Could not verify Git status after npm ci."
            }
            $postInstallDirty = @(
                $postInstallStatus.StdOut -split "\r?\n" |
                    Where-Object { -not [string]::IsNullOrWhiteSpace($_) }
            )
            if ($postInstallDirty.Count -gt 0) {
                throw "Dependency installation unexpectedly changed tracked FinanceOS files. Automatic startup stopped to protect the repository."
            }

            Set-Content -Path $installedLockHashFile -Value $currentLockHash -Encoding ASCII
        } else {
            Write-LauncherLog "npm dependencies already match package-lock.json."
        }

        $nextBuild = Join-Path $repoRoot ".next"
        $productionBuildId = Join-Path $nextBuild "BUILD_ID"
        $productionBuildCurrent =
            $builtSha -eq $repoSha -and
            (Test-Path $productionBuildId)

        if (-not $productionBuildCurrent) {
            if (Test-Path $nextBuild) {
                Write-LauncherLog "Removing stale Next.js generated build state."
                Remove-Item $nextBuild -Recurse -Force -ErrorAction Stop
            }

            Write-LauncherLog "Building FinanceOS production bundle from a clean .next directory."
            $buildResult = Invoke-NpmProcess @("run", "build") $buildLog
            if ($buildResult.ExitCode -ne 0) {
                throw "FinanceOS production build failed. See $buildLog."
            }
            if (-not (Test-Path $productionBuildId)) {
                throw "FinanceOS build finished without a production BUILD_ID. See $buildLog."
            }
            Set-Content -Path $buildShaFile -Value $repoSha -Encoding ASCII
        } else {
            Write-LauncherLog "Production bundle is already current."
        }
    } finally {
        Pop-Location
    }

    $portInUse = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
    if ($portInUse) {
        throw "Port 3000 is already used by another application. Close it and start FinanceOS again."
    }

    if (-not (Test-FinanceOs)) {
        Write-LauncherLog "Starting hidden FinanceOS production server."
        if (Test-Path $serverLog) {
            Remove-Item $serverLog -Force -ErrorAction SilentlyContinue
        }

        $serverCommand = 'cd /d "' + $repoRoot + '" && npm run start > "' + $serverLog + '" 2>&1'
        $process = Start-Process -FilePath "cmd.exe" -ArgumentList "/c", $serverCommand -WindowStyle Hidden -PassThru
        Set-Content -Path $pidFile -Value $process.Id -Encoding ASCII

        $deadline = (Get-Date).AddSeconds(75)
        while ((Get-Date) -lt $deadline) {
            if (Test-FinanceOs) { break }
            Start-Sleep -Milliseconds 750
        }

        if (-not (Test-FinanceOs)) {
            throw "FinanceOS did not start within 75 seconds. See $serverLog."
        }
    }

    if (-not (Test-ProcessId $syncPidFile)) {
        Remove-Item $syncPidFile -Force -ErrorAction SilentlyContinue
        $syncScript = Join-Path $repoRoot "scripts\background-sync.ps1"
        if (Test-Path $syncScript) {
            Write-LauncherLog "Starting background sync worker."
            $syncProcess = Start-Process -FilePath "powershell.exe" -ArgumentList "-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", ('"' + $syncScript + '"') -WindowStyle Hidden -PassThru
            Set-Content -Path $syncPidFile -Value $syncProcess.Id -Encoding ASCII
        }
    }

    Write-LauncherLog "Opening FinanceOS."
    Start-Process $appUrl
} catch {
    $message = $_.Exception.Message
    Write-LauncherLog ("ERROR: " + $message)
    $details = $message + [Environment]::NewLine + [Environment]::NewLine + "Details: " + $launcherLog
    Show-ErrorMessage $details
    exit 1
} finally {
    if ($hasLauncherMutex) {
        try {
            $launcherMutex.ReleaseMutex()
        } catch {
        }
    }
    if ($launcherMutex) {
        $launcherMutex.Dispose()
    }
}
) { $builtSha } else { "unknown" }
                $checkpointOutput = & $node.Source $checkpointScript $dataDir $previousBuiltRevision $repoSha 2>&1
                $checkpointExitCode = $LASTEXITCODE
            } finally {
                $ErrorActionPreference = $previousErrorActionPreference
            }
            if ($checkpointExitCode -ne 0) {
                throw ("FinanceOS could not create a verified pre-upgrade database checkpoint. " + ($checkpointOutput -join " "))
            }
            Write-LauncherLog ($checkpointOutput -join " ")
        }

        $nodeModules = Join-Path $repoRoot "node_modules"
        $currentLockHash = (Get-FileHash -Algorithm SHA256 -Path $packageLock).Hash
        $installedLockHash = if (Test-Path $installedLockHashFile) {
            (Get-Content $installedLockHashFile -Raw).Trim()
        } else {
            ""
        }

        $dependenciesNeedInstall =
            -not (Test-Path $nodeModules) -or
            $installedLockHash -ne $currentLockHash

        if ($dependenciesNeedInstall) {
            Write-LauncherLog "Installing exact npm dependencies from package-lock.json."
            $npmCiResult = Invoke-NpmProcess @(
                "ci", "--no-audit", "--no-fund"
            )
            if ($npmCiResult.ExitCode -ne 0) {
                $npmDetail = ($npmCiResult.Output | Out-String).Trim()
                throw (
                    "npm ci failed with exit code " +
                    $npmCiResult.ExitCode +
                    $(if ($npmDetail) { ": " + $npmDetail } else { "." })
                )
            }
            if (-not [string]::IsNullOrWhiteSpace($npmCiResult.Output)) {
                Write-LauncherLog "npm ci completed with output/warnings; see launcher log if troubleshooting."
            }

            # npm ci is expected to be reproducible and must not modify tracked
            # repository files. Fail loudly if a future npm version violates
            # that assumption instead of leaving FinanceOS dirty.
            $postInstallStatus = Invoke-RepoGit @("status", "--porcelain")
            if ($postInstallStatus.ExitCode -ne 0) {
                throw "Could not verify Git status after npm ci."
            }
            $postInstallDirty = @(
                $postInstallStatus.StdOut -split "\r?\n" |
                    Where-Object { -not [string]::IsNullOrWhiteSpace($_) }
            )
            if ($postInstallDirty.Count -gt 0) {
                throw "Dependency installation unexpectedly changed tracked FinanceOS files. Automatic startup stopped to protect the repository."
            }

            Set-Content -Path $installedLockHashFile -Value $currentLockHash -Encoding ASCII
        } else {
            Write-LauncherLog "npm dependencies already match package-lock.json."
        }

        $nextBuild = Join-Path $repoRoot ".next"
        $productionBuildId = Join-Path $nextBuild "BUILD_ID"
        $productionBuildCurrent =
            $builtSha -eq $repoSha -and
            (Test-Path $productionBuildId)

        if (-not $productionBuildCurrent) {
            if (Test-Path $nextBuild) {
                Write-LauncherLog "Removing stale Next.js generated build state."
                Remove-Item $nextBuild -Recurse -Force -ErrorAction Stop
            }

            Write-LauncherLog "Building FinanceOS production bundle from a clean .next directory."
            $buildResult = Invoke-NpmProcess @("run", "build") $buildLog
            if ($buildResult.ExitCode -ne 0) {
                throw "FinanceOS production build failed. See $buildLog."
            }
            if (-not (Test-Path $productionBuildId)) {
                throw "FinanceOS build finished without a production BUILD_ID. See $buildLog."
            }
            Set-Content -Path $buildShaFile -Value $repoSha -Encoding ASCII
        } else {
            Write-LauncherLog "Production bundle is already current."
        }
    } finally {
        Pop-Location
    }

    $portInUse = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
    if ($portInUse) {
        throw "Port 3000 is already used by another application. Close it and start FinanceOS again."
    }

    if (-not (Test-FinanceOs)) {
        Write-LauncherLog "Starting hidden FinanceOS production server."
        if (Test-Path $serverLog) {
            Remove-Item $serverLog -Force -ErrorAction SilentlyContinue
        }

        $serverCommand = 'cd /d "' + $repoRoot + '" && npm run start > "' + $serverLog + '" 2>&1'
        $process = Start-Process -FilePath "cmd.exe" -ArgumentList "/c", $serverCommand -WindowStyle Hidden -PassThru
        Set-Content -Path $pidFile -Value $process.Id -Encoding ASCII

        $deadline = (Get-Date).AddSeconds(75)
        while ((Get-Date) -lt $deadline) {
            if (Test-FinanceOs) { break }
            Start-Sleep -Milliseconds 750
        }

        if (-not (Test-FinanceOs)) {
            throw "FinanceOS did not start within 75 seconds. See $serverLog."
        }
    }

    if (-not (Test-ProcessId $syncPidFile)) {
        Remove-Item $syncPidFile -Force -ErrorAction SilentlyContinue
        $syncScript = Join-Path $repoRoot "scripts\background-sync.ps1"
        if (Test-Path $syncScript) {
            Write-LauncherLog "Starting background sync worker."
            $syncProcess = Start-Process -FilePath "powershell.exe" -ArgumentList "-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", ('"' + $syncScript + '"') -WindowStyle Hidden -PassThru
            Set-Content -Path $syncPidFile -Value $syncProcess.Id -Encoding ASCII
        }
    }

    Write-LauncherLog "Opening FinanceOS."
    Start-Process $appUrl
} catch {
    $message = $_.Exception.Message
    Write-LauncherLog ("ERROR: " + $message)
    $details = $message + [Environment]::NewLine + [Environment]::NewLine + "Details: " + $launcherLog
    Show-ErrorMessage $details
    exit 1
} finally {
    if ($hasLauncherMutex) {
        try {
            $launcherMutex.ReleaseMutex()
        } catch {
        }
    }
    if ($launcherMutex) {
        $launcherMutex.Dispose()
    }
}
