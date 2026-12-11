# Execute the actual online dependency block with a real local npm.cmd child.
# Every checkout, profile, npm shim and output is disposable; no server or network.
$ErrorActionPreference = 'Stop'
$sourcePath = Join-Path $PSScriptRoot '..\scripts\start-financeos.ps1'
$source = Get-Content -LiteralPath $sourcePath -Raw
$tokens = $null
$errors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($sourcePath, [ref]$tokens, [ref]$errors)
if ($errors.Count -ne 0) { throw 'Launcher does not parse.' }
foreach ($name in @('Invoke-GitProcess','Invoke-RepoGit','Invoke-NpmProcess','Test-FinanceOsNextEntry')) {
    $function = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $name
    }, $true)
    if (-not $function) { throw "Missing launcher function: $name" }
    . ([scriptblock]::Create($function.Extent.Text))
}
$first = $source.IndexOf('        $nodeModules = Join-Path $repoRoot "node_modules"')
$last = $source.IndexOf('        $nextBuild = Join-Path $repoRoot ".next"', $first)
$shutdown = $source.IndexOf('        Stop-ManagedProcesses')
$startup = $source.IndexOf('        Write-LauncherLog "Starting hidden FinanceOS production server."')
if ($first -lt 0 -or $last -le $first -or $shutdown -lt 0 -or $shutdown -ge $first -or $startup -le $last) {
    throw 'Expected verified shutdown, dependency work, then server startup.'
}
$install = [scriptblock]::Create($source.Substring($first, $last - $first))
$messages = New-Object 'System.Collections.Generic.List[string]'
function Write-LauncherLog([string]$Message) { $messages.Add($Message) }
$root = Join-Path ([IO.Path]::GetTempPath()) ('financeos dependency recovery ' + [Guid]::NewGuid().ToString('N'))
$repoRoot = Join-Path $root 'checkout'
$dataDir = Join-Path $root 'profile'
$bin = Join-Path $root 'fixture npm'
$originalPath = $env:PATH
$originalCalls = $env:FINANCEOS_DEPENDENCY_TEST_CALLS
$originalMode = $env:FINANCEOS_DEPENDENCY_TEST_MODE
$locationPushed = $false
function Git-Fixture([string[]]$Arguments) {
    $result = Invoke-RepoGit $Arguments
    if ($result.ExitCode -ne 0) { throw ("Fixture Git failed: " + $result.StdErr) }
    return $result.StdOut.Trim()
}
function Npm-CallCount {
    if (-not (Test-Path -LiteralPath $env:FINANCEOS_DEPENDENCY_TEST_CALLS)) { return 0 }
    return @(Get-Content -LiteralPath $env:FINANCEOS_DEPENDENCY_TEST_CALLS).Count
}
function Assert-Rejected([string]$Pattern) {
    $rejected = $false
    try { & $install } catch {
        if ($_.Exception.Message -notmatch $Pattern) { throw }
        $rejected = $true
    }
    if (-not $rejected) { throw "Expected dependency repair rejection: $Pattern" }
}
try {
    New-Item -ItemType Directory -Force -Path $repoRoot,$dataDir,$bin | Out-Null
    $null = Git-Fixture @('init','--initial-branch=buuk')
    $null = Git-Fixture @('config','user.email','fixture@example.invalid')
    $null = Git-Fixture @('config','user.name','Synthetic fixture')
    $null = Git-Fixture @('config','commit.gpgsign','false')
    Set-Content -LiteralPath (Join-Path $repoRoot '.gitignore') -Value @('node_modules/','.next/') -Encoding ASCII
    $packageLock = Join-Path $repoRoot 'package-lock.json'
    Set-Content -LiteralPath $packageLock -Value '{}' -Encoding ASCII
    $null = Git-Fixture @('add','.')
    $null = Git-Fixture @('commit','-m','Synthetic dependency recovery fixture')
    $revision = Git-Fixture @('rev-parse','HEAD')
    $installedLockHashFile = Join-Path $dataDir 'installed-package-lock.sha256'
    $expectedHash = (Get-FileHash -LiteralPath $packageLock -Algorithm SHA256).Hash
    Set-Content -LiteralPath $installedLockHashFile -Value $expectedHash -Encoding ASCII
    $buildShaFile = Join-Path $dataDir 'built.sha'
    Set-Content -LiteralPath $buildShaFile -Value $revision -Encoding ASCII
    $nextDirectory = Join-Path $repoRoot 'node_modules\next\dist\bin'
    $buildDirectory = Join-Path $repoRoot '.next'
    New-Item -ItemType Directory -Force -Path $nextDirectory,$buildDirectory | Out-Null
    $nextEntry = Join-Path $nextDirectory 'next'
    $buildId = Join-Path $buildDirectory 'BUILD_ID'
    Set-Content -LiteralPath $buildId -Value 'synthetic-current-build' -Encoding ASCII
    Set-Content -LiteralPath $nextEntry -Value '// intact synthetic executable' -Encoding ASCII
    $env:FINANCEOS_DEPENDENCY_TEST_CALLS = Join-Path $root 'npm-calls.txt'
    $env:FINANCEOS_DEPENDENCY_TEST_MODE = 'repair'
    $shim = @'
@echo off
if not "%~1"=="ci" exit /b 31
if not "%~2"=="--no-audit" exit /b 32
if not "%~3"=="--no-fund" exit /b 33
echo ci>>"%FINANCEOS_DEPENDENCY_TEST_CALLS%"
if "%FINANCEOS_DEPENDENCY_TEST_MODE%"=="fail" (
  echo synthetic npm failure 1>&2
  exit /b 9
)
if "%FINANCEOS_DEPENDENCY_TEST_MODE%"=="missing" exit /b 0
if not exist "node_modules\next\dist\bin" mkdir "node_modules\next\dist\bin"
if exist "node_modules\next\dist\bin\next\" rmdir /s /q "node_modules\next\dist\bin\next"
echo // repaired synthetic executable>"node_modules\next\dist\bin\next"
echo synthetic npm warning 1>&2
exit /b 0
'@
    Set-Content -LiteralPath (Join-Path $bin 'npm.cmd') -Value $shim -Encoding ASCII
    $env:PATH = "$bin;$originalPath"
    Push-Location $repoRoot
    $locationPushed = $true

    & $install
    if ((Npm-CallCount) -ne 0) { throw 'Healthy matching dependencies must be reused.' }
    if (-not ($messages -match 'npm dependencies already match')) { throw 'Missing healthy reuse evidence.' }

    # Previously this exact same-hash, current-build state skipped npm ci.
    Remove-Item -LiteralPath $nextEntry
    & $install
    if ((Npm-CallCount) -ne 1 -or -not (Test-FinanceOsNextEntry)) { throw 'Missing Next entry was not repaired.' }
    if (-not ($messages -match 'repairing locked dependencies')) { throw 'Missing dependency repair diagnostic.' }
    if ((Get-Content -LiteralPath $installedLockHashFile -Raw).Trim() -ne $expectedHash) { throw 'Successful repair did not retain the exact lock hash.' }
    if ((Get-Content -LiteralPath $buildShaFile -Raw).Trim() -ne $revision -or
        (Get-Content -LiteralPath $buildId -Raw).Trim() -ne 'synthetic-current-build') {
        throw 'Dependency repair changed the production-build evidence.'
    }

    [IO.File]::WriteAllText($nextEntry, '')
    & $install
    if ((Npm-CallCount) -ne 2 -or -not (Test-FinanceOsNextEntry)) { throw 'Empty Next entry was not repaired.' }
    Remove-Item -LiteralPath $nextEntry
    New-Item -ItemType Directory -Path $nextEntry | Out-Null
    & $install
    if ((Npm-CallCount) -ne 3 -or -not (Test-FinanceOsNextEntry)) { throw 'Directory at the Next entry path must not count as an executable.' }

    Set-Content -LiteralPath $installedLockHashFile -Value 'outdated-hash' -Encoding ASCII
    & $install
    if ((Npm-CallCount) -ne 4 -or (Get-Content -LiteralPath $installedLockHashFile -Raw).Trim() -ne $expectedHash) {
        throw 'The existing lock mismatch installation gate changed.'
    }

    Remove-Item -LiteralPath $nextEntry
    $env:FINANCEOS_DEPENDENCY_TEST_MODE = 'fail'
    Assert-Rejected 'npm ci failed with exit code 9'
    if ((Npm-CallCount) -ne 5 -or (Test-FinanceOsNextEntry)) { throw 'Failed npm repair must abort.' }

    # A zero exit without the promised executable must not publish a success hash.
    Set-Content -LiteralPath $installedLockHashFile -Value 'outdated-hash' -Encoding ASCII
    $env:FINANCEOS_DEPENDENCY_TEST_MODE = 'missing'
    Assert-Rejected 'Dependency repair did not complete'
    if ((Npm-CallCount) -ne 6 -or
        (Get-Content -LiteralPath $installedLockHashFile -Raw).Trim() -ne 'outdated-hash') {
        throw 'Incomplete npm repair was recorded as a successful installation.'
    }
    if ((Git-Fixture @('status','--porcelain')) -ne '') { throw 'Dependency checks changed the tracked fixture.' }
    Write-Output 'Online dependency reuse repairs missing/empty Next entries with real npm children; failed repairs abort before startup.'
} finally {
    if ($locationPushed) { Pop-Location }
    $env:PATH = $originalPath
    $env:FINANCEOS_DEPENDENCY_TEST_CALLS = $originalCalls
    $env:FINANCEOS_DEPENDENCY_TEST_MODE = $originalMode
    if (Test-Path -LiteralPath $root) { Remove-Item -LiteralPath $root -Recurse -Force }
}
