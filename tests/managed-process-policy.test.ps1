$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "../scripts/managed-process-policy.ps1")
$root = 'C:\Users\Example\FinanceOS'
$log = 'C:\Users\Example\AppData\Local\FinanceOS\server.log'
$server = [PSCustomObject]@{Name="cmd.exe";CommandLine=('cmd.exe /c cd /d "' + $root + '" && npm run start > "' + $log + '" 2>&1')}
$worker = [PSCustomObject]@{Name="powershell.exe";CommandLine=('powershell.exe -NoProfile -File "' + (Join-Path $root "scripts\background-sync.ps1") + '"')}
function Assert-True([bool]$Condition,[string]$Message) { if (-not $Condition) { throw $Message } }
Assert-True (Test-FinanceOsManagedProcess $server "server" $root $log) "Expected managed server."
Assert-True (Test-FinanceOsManagedProcess $worker "sync" $root $log) "Expected managed worker."
foreach ($process in @(
    [PSCustomObject]@{Name="node.exe";CommandLine="next start --port 3000"},
    [PSCustomObject]@{Name="cmd.exe";CommandLine='cmd.exe /c cd /d "C:\Other" && npm run start'},
    [PSCustomObject]@{Name="notepad.exe";CommandLine=$server.CommandLine},
    [PSCustomObject]@{Name="cmd.exe";CommandLine=$null},
    $worker
)) {
    Assert-True (-not (Test-FinanceOsManagedProcess $process "server" $root $log)) "Unverified process must not be stopped."
}
Assert-True (-not (Test-FinanceOsManagedProcess $server "sync" $root $log)) "Server is not the worker."
Assert-True (-not (Test-FinanceOsManagedProcess $worker "sync" 'C:\Other' $log)) "Different repository is not owned."
Assert-True (-not (Test-FinanceOsManagedProcess $null "server" $root $log)) "Missing process is not owned."
Write-Output "Managed process ownership regression tests passed."
