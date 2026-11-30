$ErrorActionPreference = "Continue"
. (Join-Path $PSScriptRoot "backup-utils.ps1")

$dataDir = if ($env:LOCALAPPDATA) {
    Join-Path $env:LOCALAPPDATA "FinanceOS"
} else {
    Join-Path $env:USERPROFILE ".financeos\FinanceOS"
}
New-Item -ItemType Directory -Force -Path $dataDir | Out-Null

$logPath = Join-Path $dataDir "background-sync.log"
$healthUrl = "http://127.0.0.1:3000/api/health"
$syncUrl = "http://127.0.0.1:3000/api/sync"
$exportUrl = "http://127.0.0.1:3000/api/export"
$backupDir = Join-Path $dataDir "backups"
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
$intervalSeconds = 15 * 60
$lastVerifiedBackupPath = $null

function Write-SyncLog([string]$Message) {
    $line = "{0:u} {1}" -f (Get-Date), $Message
    Add-Content -Path $logPath -Value $line -Encoding UTF8
}

Write-SyncLog "Background sync worker started. First automatic sync is delayed to keep startup navigation responsive."
Start-Sleep -Seconds 30

while ($true) {
    try {
        $health = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 5
        if ($health.ok -eq $true -and $health.app -eq "FinanceOS") {
            try {
                Write-SyncLog "Starting scheduled sync."
                $result = Invoke-RestMethod -Uri $syncUrl -Method Post -ContentType "application/json" -Body "{}" -TimeoutSec 600 -ErrorAction Stop

                if ($result.ok -eq $true) {
                    Write-SyncLog "Scheduled sync completed."
                } else {
                    Write-SyncLog "Scheduled sync completed with provider errors."
                }
            } catch {
                # A broker outage must not prevent backing up the local database.
                Write-SyncLog ("Scheduled sync failed: " + $_.Exception.Message)
            }

            $backupName = "financeos-" + (Get-Date -Format "yyyy-MM-dd") + ".json"
            $backupPath = Join-Path $backupDir $backupName
            if ($lastVerifiedBackupPath -ne $backupPath -or -not (Test-Path -LiteralPath $backupPath)) {
                try {
                    $backupStatus = Save-FinanceOsBackup -Path $backupPath -Download {
                        param($stagingPath)
                        Invoke-WebRequest -UseBasicParsing -Uri $exportUrl -OutFile $stagingPath -TimeoutSec 60 -ErrorAction Stop
                    }
                    $lastVerifiedBackupPath = $backupPath
                    Write-SyncLog ("Daily backup " + $backupStatus + ": " + $backupPath)
                } catch {
                    Write-SyncLog ("Daily backup failed: " + $_.Exception.Message)
                }
            }

            Get-ChildItem -Path $backupDir -Filter "financeos-*.json*" -File -ErrorAction SilentlyContinue |
                Where-Object { $_.Name -match '^financeos-\d{4}-\d{2}-\d{2}\.json(?:\.[a-f0-9]{32}\.(?:invalid|partial))?
                Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-60) } |
                Remove-Item -Force -ErrorAction SilentlyContinue
        } else {
            Write-SyncLog "Health check returned an unexpected response."
        }
    } catch {
        Write-SyncLog ("Sync attempt failed: " + $_.Exception.Message)
    }

    Start-Sleep -Seconds $intervalSeconds
}
 } |
                Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-60) } |
                Remove-Item -Force -ErrorAction SilentlyContinue
        } else {
            Write-SyncLog "Health check returned an unexpected response."
        }
    } catch {
        Write-SyncLog ("Sync attempt failed: " + $_.Exception.Message)
    }

    Start-Sleep -Seconds $intervalSeconds
}
