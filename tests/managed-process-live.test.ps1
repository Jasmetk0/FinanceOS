$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "../scripts/managed-process-policy.ps1")
function Assert-True([bool]$Condition,[string]$Message) { if (-not $Condition) { throw $Message } }

$root = Join-Path ([System.IO.Path]::GetTempPath()) ("financeos process test " + [Guid]::NewGuid().ToString("N"))
$scriptDir = Join-Path $root "scripts"
$serverLog = Join-Path $root "server.log"
$serverPidPath = Join-Path $root "server.pid"
$syncPidPath = Join-Path $root "background-sync.pid"
$unrelatedPidPath = Join-Path $root "unrelated.pid"
$server = $null
$worker = $null
$unrelated = $null
New-Item -ItemType Directory -Path $scriptDir -Force | Out-Null
try {
    # cmd.exe resolves this local fake npm.cmd in the temporary working directory.
    # No dependencies, network requests, real provider scripts or data are involved.
    Set-Content -LiteralPath (Join-Path $root "npm.cmd") -Encoding ASCII -Value @(
        "@echo off",
        "echo synthetic-server-started",
        'powershell.exe -NoProfile -NonInteractive -Command "Start-Sleep -Seconds 90"'
    )
    $syncScript = Join-Path $scriptDir "background-sync.ps1"
    Set-Content -LiteralPath $syncScript -Encoding ASCII -Value 'Start-Sleep -Seconds 90'
    $serverCommand = 'cd /d "' + $root + '" && npm run start > "' + $serverLog + '" 2>&1'
    $server = Start-Process -FilePath "cmd.exe" -ArgumentList "/c", $serverCommand -WindowStyle Hidden -PassThru
    Set-Content -LiteralPath $serverPidPath -Value $server.Id -Encoding ASCII
    $worker = Start-Process -FilePath "powershell.exe" -ArgumentList "-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", ('"' + $syncScript + '"') -WindowStyle Hidden -PassThru
    Set-Content -LiteralPath $syncPidPath -Value $worker.Id -Encoding ASCII
    $unrelated = Start-Process -FilePath "powershell.exe" -ArgumentList "-NoProfile", "-NonInteractive", "-Command", "Start-Sleep -Seconds 90" -WindowStyle Hidden -PassThru
    Set-Content -LiteralPath $unrelatedPidPath -Value $unrelated.Id -Encoding ASCII
    $deadline = (Get-Date).AddSeconds(10)
    do {
        if ((Test-Path -LiteralPath $serverLog) -and (Select-String -LiteralPath $serverLog -Pattern "synthetic-server-started" -Quiet)) { break }
        Start-Sleep -Milliseconds 100
    } while ((Get-Date) -lt $deadline)
    Assert-True ((Test-Path -LiteralPath $serverLog) -and (Select-String -LiteralPath $serverLog -Pattern "synthetic-server-started" -Quiet)) "Mock command did not start."
    foreach ($entry in @(@{Process=$server;Role="server"},@{Process=$worker;Role="sync"})) {
        $info = Get-CimInstance Win32_Process -Filter ("ProcessId = " + $entry.Process.Id) -ErrorAction Stop
        Assert-True (Test-FinanceOsManagedProcess $info $entry.Role $root $serverLog) ("Actual launcher command not recognized: " + $entry.Role)
    }
    $rejected = $false
    try { Stop-FinanceOsManagedProcess $unrelatedPidPath "sync" $root $serverLog }
    catch {
        if ($_.Exception.Message -notmatch "identity could not be verified") { throw }
        $rejected = $true
    }
    Assert-True ($rejected -and -not $unrelated.HasExited -and (Test-Path -LiteralPath $unrelatedPidPath)) "Unverified process and PID file must be preserved."
    Stop-FinanceOsManagedProcess $syncPidPath "sync" $root $serverLog
    Stop-FinanceOsManagedProcess $serverPidPath "server" $root $serverLog
    Assert-True ($worker.WaitForExit(5000) -and $server.WaitForExit(5000)) "Verified mock processes must stop."
    Assert-True (-not (Test-Path -LiteralPath $syncPidPath) -and -not (Test-Path -LiteralPath $serverPidPath)) "Stopped PID files must be removed."
    Assert-True (-not $unrelated.HasExited) "Unrelated process must remain running."
    Write-Output "Real child process ownership and shutdown checks passed."
} finally {
    # Test cleanup is restricted to child processes this test created.
    foreach ($child in @($unrelated,$worker,$server)) {
        if ($null -ne $child -and -not $child.HasExited) {
            $previous = $ErrorActionPreference
            try {
                $ErrorActionPreference = "Continue"
                & taskkill.exe /PID $child.Id /T /F *> $null
                [void]$child.WaitForExit(5000)
            } finally { $ErrorActionPreference = $previous }
        }
        if ($null -ne $child) { $child.Dispose() }
    }
    Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction Stop
}
