# End-to-end bootstrap only: local bare Git remote, real loader, inert launcher.
$ErrorActionPreference = "Stop"
$repo = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$root = Join-Path ([System.IO.Path]::GetTempPath()) ("financeos bootstrap rehearsal " + [Guid]::NewGuid().ToString("N"))
$oldLocalAppData = $env:LOCALAPPDATA
$child = $null
function Invoke-FixtureGit {
    param([string[]]$GitArgs)
    $previous = $ErrorActionPreference
    try {
        $ErrorActionPreference = "Continue"
        $output = & git @GitArgs 2>&1
        $code = $LASTEXITCODE
    } finally { $ErrorActionPreference = $previous }
    if ($code -ne 0) { throw ("Fixture git failed: " + ($output -join " ")) }
}
try {
    New-Item -ItemType Directory -Path $root -Force | Out-Null
    $origin = Join-Path $root "local origin.git"
    $work = Join-Path $root "author checkout"
    $client = Join-Path $root "installed checkout"
    $env:LOCALAPPDATA = Join-Path $root "disposable local appdata"
    $data = Join-Path $env:LOCALAPPDATA "FinanceOS"
    $launcher = Join-Path $data "launcher"
    $installed = Join-Path $launcher "desktop-bootstrap.ps1"
    $marker = Join-Path $launcher "bootstrap.marker.json"
    $workerScript = Join-Path $launcher "bootstrap-worker-fixture.ps1"
    Invoke-FixtureGit -GitArgs @("init","--bare","--initial-branch=buuk",$origin)
    Invoke-FixtureGit -GitArgs @("init","--initial-branch=buuk",$work)
    Invoke-FixtureGit -GitArgs @("-C",$work,"config","user.email","fixture@example.invalid")
    Invoke-FixtureGit -GitArgs @("-C",$work,"config","user.name","Synthetic fixture")
    Invoke-FixtureGit -GitArgs @("-C",$work,"config","commit.gpgsign","false")
    New-Item -ItemType Directory -Path (Join-Path $work "scripts"),$launcher -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $repo "scripts\desktop-bootstrap.ps1") -Destination (Join-Path $work "scripts\desktop-bootstrap.ps1")
    Set-Content -LiteralPath $workerScript -Encoding ASCII -Value 'Start-Sleep -Seconds 90'
    $inert = @'
param([Parameter(Mandatory=$true)][string]$RepoRootOverride)
$ErrorActionPreference = "Stop"
$workerScript = Join-Path $PSScriptRoot "bootstrap-worker-fixture.ps1"
$exe = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
$worker = Start-Process -FilePath $exe -ArgumentList "-NoProfile","-NonInteractive","-File",('"' + $workerScript + '"') -WindowStyle Hidden -PassThru
[PSCustomObject]@{ Repo=$RepoRootOverride; Revision=1; WorkerId=$worker.Id; WorkerStartTicks=[string]$worker.StartTime.ToUniversalTime().Ticks } | ConvertTo-Json -Compress |
    Set-Content -LiteralPath (Join-Path $PSScriptRoot "bootstrap.marker.json") -Encoding ASCII
exit 0
'@
    $source = Join-Path $work "scripts\start-financeos.ps1"
    Set-Content -LiteralPath $source -Value $inert -Encoding ASCII
    Invoke-FixtureGit -GitArgs @("-C",$work,"add","scripts")
    Invoke-FixtureGit -GitArgs @("-C",$work,"commit","-m","Synthetic bootstrap fixture")
    Invoke-FixtureGit -GitArgs @("-C",$work,"remote","add","origin",$origin)
    Invoke-FixtureGit -GitArgs @("-C",$work,"push","-u","origin","buuk")
    Invoke-FixtureGit -GitArgs @("clone","--branch","buuk",$origin,$client)
    Copy-Item -LiteralPath (Join-Path $repo "scripts\desktop-bootstrap.ps1") -Destination $installed
    $exe = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
    function Assert-Bootstrap([int]$Revision) {
        if (Test-Path -LiteralPath $marker) { Remove-Item -LiteralPath $marker -Force }
        $arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $installed + '" -RepoRoot "' + $client + '"'
        $process = Start-Process -FilePath $exe -ArgumentList $arguments -WindowStyle Hidden -PassThru
        $worker = $null
        try {
            if (-not $process.WaitForExit(20000)) { throw "Bootstrap rehearsal timed out." }
            if ($process.ExitCode -ne 0) { throw "Bootstrap rehearsal exited with code $($process.ExitCode)." }
            $result = Get-Content -LiteralPath $marker -Raw | ConvertFrom-Json
            if ($result.Repo -ne $client -or $result.Revision -ne $Revision) { throw "Incorrect cached launcher revision or repository argument." }
            $worker = Get-Process -Id ([int]$result.WorkerId) -ErrorAction Stop
            if ([string]$worker.StartTime.ToUniversalTime().Ticks -ne $result.WorkerStartTicks) { $worker=$null; throw "Unexpected worker identity." }
            if ($worker.HasExited) { throw "Bootstrap must exit while the synthetic background worker remains alive." }
        } finally {
            if (-not $process.HasExited) { & taskkill.exe /PID $process.Id /T /F *> $null; [void]$process.WaitForExit(5000) }
            $process.Dispose()
            if ($worker) {
                if (-not $worker.HasExited) { $worker.Kill(); [void]$worker.WaitForExit(5000) }
                $worker.Dispose()
            }
        }
    }
    Assert-Bootstrap 1
    Set-Content -LiteralPath $source -Value ($inert.Replace("Revision=1","Revision=2")) -Encoding ASCII
    Invoke-FixtureGit -GitArgs @("-C",$work,"add","scripts/start-financeos.ps1")
    Invoke-FixtureGit -GitArgs @("-C",$work,"commit","-m","Synthetic launcher update")
    Invoke-FixtureGit -GitArgs @("-C",$work,"push","origin","buuk")
    Invoke-FixtureGit -GitArgs @("-C",$work,"push","origin","HEAD:refs/heads/unrelated-fixture")
    Assert-Bootstrap 2
    $unrelated = & git -C $client for-each-ref --format='%(refname)' refs/remotes/origin/unrelated-fixture
    if ($unrelated) { throw "Bootstrap fetched an unrelated remote branch." }
    # The clone's tracked source is deliberately not updated by the bootstrap.
    if (-not ((Get-Content -LiteralPath (Join-Path $client "scripts\start-financeos.ps1") -Raw).Contains("Revision=1"))) { throw "Bootstrap unexpectedly changed the working tree." }
    Rename-Item -LiteralPath $origin -NewName "offline origin.git"
    Assert-Bootstrap 2
    $log = Get-Content -LiteralPath (Join-Path $data "bootstrap.log") -Raw
    if ($log -notmatch "Using fallback launcher" -or $log -notmatch "Downloaded current bootstrap") { throw "Missing bootstrap stage evidence." }
    Write-Output "Local Git bootstrap download, revision update, cached fallback and direct-child exit with live background worker passed."
} finally {
    $env:LOCALAPPDATA = $oldLocalAppData
    if (Test-Path -LiteralPath $root) { Remove-Item -LiteralPath $root -Recurse -Force }
}
