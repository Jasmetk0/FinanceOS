# Validate and publish a backup on the same filesystem as its final path.
function Test-FinanceOsBackup([string]$Path) {
    try {
        if (-not [System.IO.File]::Exists($Path)) { return $false }
        $backup = Get-Content -LiteralPath $Path -Raw -Encoding UTF8 -ErrorAction Stop |
            ConvertFrom-Json -ErrorAction Stop
        if ($null -eq $backup -or $backup.version -ne 2 -or $backup.schemaVersion -ne 2) { return $false }
        $fields = @("accounts", "assets", "holdings", "transactions", "snapshots", "assetPrices",
            "providerSyncState", "connections", "planTargets", "planSettings", "investmentJournal")
        foreach ($field in $fields) {
            if ($backup.$field -isnot [System.Array]) { return $false }
        }
        foreach ($field in @("accounts", "assets", "holdings", "transactions", "snapshots", "providerSyncState")) {
            $count = $backup.dataHealth.counts.PSObject.Properties[$field]
            if ($null -eq $count -or $count.Value -ne $backup.$field.Count) { return $false }
        }
        if ($null -eq $backup.dataHealth.historicalPriceRows -or
            $backup.dataHealth.historicalPriceRows -ne $backup.assetPrices.Count) { return $false }
        # Legacy v2 backups predate Kraken trade-ledger evidence. When either
        # the collection or its declared count is present, require both.
        $ledger = $backup.PSObject.Properties["krakenTradeLedger"]
        $ledgerCount = $backup.dataHealth.counts.PSObject.Properties["krakenTradeLedger"]
        if ($null -ne $ledger -or $null -ne $ledgerCount) {
            if ($null -eq $ledger -or $null -eq $ledgerCount -or
                $ledger.Value -isnot [System.Array] -or
                ($ledgerCount.Value -isnot [int] -and $ledgerCount.Value -isnot [long]) -or
                $ledgerCount.Value -ne $ledger.Value.Count) { return $false }
            foreach ($row in $ledger.Value) {
                if ($null -eq $row -or $row -isnot [PSCustomObject] -or
                    $row.account_id -isnot [string] -or [string]::IsNullOrWhiteSpace($row.account_id) -or
                    $row.ledger_id -isnot [string] -or [string]::IsNullOrWhiteSpace($row.ledger_id) -or
                    $row.raw_json -isnot [string]) { return $false }
            }
        }
        return $true
    } catch {
        return $false
    }
}

function Save-FinanceOsBackup([string]$Path, [scriptblock]$Download) {
    if (Test-FinanceOsBackup $Path) { return "existing" }

    $id = [Guid]::NewGuid().ToString("N")
    $staging = "$Path.$id.partial"
    try {
        & $Download $staging | Out-Null
        if (-not (Test-FinanceOsBackup $staging)) {
            throw "Downloaded FinanceOS backup failed JSON/schema/count validation."
        }
        if ([System.IO.File]::Exists($Path)) {
            # Never replace an already-valid daily backup.
            if (Test-FinanceOsBackup $Path) { return "existing" }
            # Retain the damaged original for manual recovery.
            [System.IO.File]::Replace($staging, $Path, "$Path.$id.invalid")
            return "repaired"
        }
        [System.IO.File]::Move($staging, $Path)
        return "created"
    } finally {
        if ([System.IO.File]::Exists($staging)) {
            Remove-Item -LiteralPath $staging -Force -ErrorAction SilentlyContinue
        }
    }
}
