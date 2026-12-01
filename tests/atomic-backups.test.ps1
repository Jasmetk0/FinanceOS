$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "../scripts/backup-utils.ps1")

function Assert-True([bool]$Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
}

$dir = Join-Path ([System.IO.Path]::GetTempPath()) ("financeos-test-" + [Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $dir | Out-Null
try {
    $path = Join-Path $dir "financeos-test.json"
    $fixture = [ordered]@{
        version = 2; schemaVersion = 2
        accounts = @(); assets = @(); holdings = @(); transactions = @()
        snapshots = @(); assetPrices = @(); providerSyncState = @(); connections = @()
        planTargets = @(); planSettings = @(); investmentJournal = @()
        dataHealth = @{ historicalPriceRows = 0; counts = @{
            accounts = 0; assets = 0; holdings = 0; transactions = 0; snapshots = 0; providerSyncState = 0
        }}
    }
    $json = $fixture | ConvertTo-Json -Depth 10
    $download = { param($target) Set-Content -LiteralPath $target -Value $json -Encoding UTF8 }

    # Partial download followed by exception: nothing published.
    $failed = $false
    try {
        Save-FinanceOsBackup -Path $path -Download {
            param($target)
            Set-Content -LiteralPath $target -Value '{"version":'
            throw "Simulated interruption"
        }
    } catch { $failed = $true }
    Assert-True $failed "Expected interrupted download to fail."
    Assert-True (-not (Test-Path $path)) "Interrupted backup must not publish a file."
    Assert-True (@(Get-ChildItem -Path $dir -File).Count -eq 0) "Staging file must be removed."

    # Valid JSON with missing arrays is not a usable backup.
    $failed = $false
    try {
        Save-FinanceOsBackup -Path $path -Download {
            param($target)
            Set-Content -LiteralPath $target -Value '{"version":2,"schemaVersion":2}'
        }
    } catch { $failed = $true }
    Assert-True ($failed -and -not (Test-Path $path)) "Incomplete JSON must not be published."

    # A legacy interrupted file is repaired, but preserved for manual recovery.
    Set-Content -LiteralPath $path -Value '{"version":'
    $status = Save-FinanceOsBackup -Path $path -Download $download
    Assert-True ($status -eq "repaired") "Invalid existing backup must be repaired."
    Assert-True (Test-FinanceOsBackup $path) "Replacement must validate."
    Assert-True (@(Get-ChildItem -Path $dir -Filter "*.invalid").Count -eq 1) "Original damaged backup must be preserved."

    $status = Save-FinanceOsBackup -Path $path -Download { throw "Must not download again" }
    Assert-True ($status -eq "existing") "Valid backup must never be replaced."

    Remove-Item -LiteralPath $path
    $status = Save-FinanceOsBackup -Path $path -Download $download
    Assert-True ($status -eq "created" -and (Test-FinanceOsBackup $path)) "First valid backup must publish."

    $fixture.dataHealth.counts.transactions = 1
    Set-Content -LiteralPath $path -Value ($fixture | ConvertTo-Json -Depth 10)
    Assert-True (-not (Test-FinanceOsBackup $path)) "Mismatched counts must fail validation."
    $fixture.dataHealth.counts.transactions = 0
    # Older v2 backups without Kraken evidence remain valid.
    Set-Content -LiteralPath $path -Value ($fixture | ConvertTo-Json -Depth 10)
    Assert-True (Test-FinanceOsBackup $path) "Legacy backup must stay valid."

    $fixture.krakenTradeLedger = @()
    Set-Content -LiteralPath $path -Value ($fixture | ConvertTo-Json -Depth 10)
    Assert-True (-not (Test-FinanceOsBackup $path)) "Ledger collection without declared count must fail."
    $fixture.dataHealth.counts.krakenTradeLedger = 0
    Set-Content -LiteralPath $path -Value ($fixture | ConvertTo-Json -Depth 10)
    Assert-True (Test-FinanceOsBackup $path) "Empty declared ledger must validate."
    $fixture.krakenTradeLedger = @(@{ account_id = "fixture"; ledger_id = "L1"; ref_id = "T1"; raw_json = '{"type":"trade"}' })
    Set-Content -LiteralPath $path -Value ($fixture | ConvertTo-Json -Depth 10)
    Assert-True (-not (Test-FinanceOsBackup $path)) "Ledger count mismatch must fail."
    $fixture.dataHealth.counts.krakenTradeLedger = 1
    Set-Content -LiteralPath $path -Value ($fixture | ConvertTo-Json -Depth 10)
    Assert-True (Test-FinanceOsBackup $path) "One declared ledger row must validate."
    $fixture.krakenTradeLedger = @($null)
    Set-Content -LiteralPath $path -Value ($fixture | ConvertTo-Json -Depth 10)
    Assert-True (-not (Test-FinanceOsBackup $path)) "Null ledger row must fail."
    $fixture.Remove("krakenTradeLedger")
    Set-Content -LiteralPath $path -Value ($fixture | ConvertTo-Json -Depth 10)
    Assert-True (-not (Test-FinanceOsBackup $path)) "Declared count without ledger must fail."
    Write-Output "Backup regression tests passed."
} finally {
    Remove-Item -LiteralPath $dir -Recurse -Force
}
