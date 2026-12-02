# Match only the command lines produced by the FinanceOS desktop launcher.
# Missing/ambiguous process information is not permission to kill a process.
function Test-FinanceOsManagedProcess {
    param(
        [object]$ProcessInfo,
        [ValidateSet("server","sync")][string]$Role,
        [string]$RepoRoot,
        [string]$ServerLog
    )
    if ($null -eq $ProcessInfo -or [string]::IsNullOrWhiteSpace($RepoRoot) -or
        [string]::IsNullOrWhiteSpace($ProcessInfo.CommandLine)) { return $false }
    $line = [string]$ProcessInfo.CommandLine
    $comparison = [StringComparison]::OrdinalIgnoreCase
    if ($Role -eq "server") {
        if ($ProcessInfo.Name -ne "cmd.exe" -or [string]::IsNullOrWhiteSpace($ServerLog)) { return $false }
        $command = 'cd /d "' + $RepoRoot + '" && npm run start > "' + $ServerLog + '" 2>&1'
        return $line.IndexOf($command, $comparison) -ge 0
    }
    if ($ProcessInfo.Name -ne "powershell.exe") { return $false }
    $script = Join-Path $RepoRoot "scripts\background-sync.ps1"
    return $line.IndexOf(('-File "' + $script + '"'), $comparison) -ge 0
}

function Stop-FinanceOsManagedProcess {
    param(
        [string]$PidPath,
        [ValidateSet("server","sync")][string]$Role,
        [string]$RepoRoot,
        [string]$ServerLog
    )
    if (-not (Test-Path -LiteralPath $PidPath)) { return }
    $managedId = 0
    if (-not [int]::TryParse((Get-Content -LiteralPath $PidPath -Raw).Trim(), [ref]$managedId) -or $managedId -le 0) {
        Remove-Item -LiteralPath $PidPath -Force -ErrorAction Stop
        return
    }
    if (-not (Get-Process -Id $managedId -ErrorAction SilentlyContinue)) {
        Remove-Item -LiteralPath $PidPath -Force -ErrorAction Stop
        return
    }
    $processInfo = Get-CimInstance Win32_Process -Filter ("ProcessId = " + $managedId) -ErrorAction Stop
    if (-not (Test-FinanceOsManagedProcess $processInfo $Role $RepoRoot $ServerLog)) {
        # The stored PID can have been recycled by the operating system.
        throw "FinanceOS did not stop PID $managedId because its identity could not be verified. Check the process and stale PID file manually."
    }
    $previous = $ErrorActionPreference
    try {
        $ErrorActionPreference = "Continue"
        & taskkill.exe /PID $managedId /T /F *> $null
        $result = $LASTEXITCODE
    } finally { $ErrorActionPreference = $previous }
    if ($result -ne 0 -and (Get-Process -Id $managedId -ErrorAction SilentlyContinue)) {
        throw "Could not stop the verified FinanceOS process."
    }
    Remove-Item -LiteralPath $PidPath -Force -ErrorAction Stop
}
