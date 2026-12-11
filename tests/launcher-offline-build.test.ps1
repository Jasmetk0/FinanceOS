# Run the real update/fallback block against a disposable Git checkout whose
# remote is unavailable. No server, npm command or real profile is touched.
$ErrorActionPreference = 'Stop'
$sourcePath = Join-Path $PSScriptRoot '..\scripts\start-financeos.ps1'
$source = Get-Content -LiteralPath $sourcePath -Raw
$tokens = $null
$errors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($sourcePath, [ref]$tokens, [ref]$errors)
if ($errors.Count -ne 0) { throw 'Launcher does not parse.' }
foreach ($name in @('Invoke-GitProcess','Invoke-RepoGit','Assert-FinanceOsOfflineBuild')) {
    $function = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $name
    }, $true)
    if (-not $function) { throw "Missing launcher function: $name" }
    . ([scriptblock]::Create($function.Extent.Text))
}
$first = $source.IndexOf('        Write-LauncherLog "Fetching GitHub (buuk only)."')
$last = $source.IndexOf('        $shaResult = Invoke-RepoGit @("rev-parse", "HEAD")', $first)
if ($first -lt 0 -or $last -le $first) { throw 'Launcher update boundary was not found.' }
$update = [scriptblock]::Create($source.Substring($first, $last - $first))
$messages = New-Object 'System.Collections.Generic.List[string]'
function Write-LauncherLog([string]$Message) { $messages.Add($Message) }
$fixtureRoot = Join-Path ([IO.Path]::GetTempPath()) ('financeos offline test ' + [Guid]::NewGuid().ToString('N'))
$repoRoot = Join-Path $fixtureRoot 'checkout'
$data = Join-Path $fixtureRoot 'data'
function Git-Fixture([string[]]$Arguments) {
    $result = Invoke-GitProcess (@('-C', $repoRoot) + $Arguments)
    if ($result.ExitCode -ne 0) { throw ("Fixture Git failed: " + $result.StdErr) }
    return $result.StdOut.Trim()
}
function Assert-Rejected([string]$Pattern) {
    $rejected = $false
    try { & $update } catch {
        if ($_.Exception.Message -notmatch $Pattern) { throw }
        $rejected = $true
    }
    if (-not $rejected) { throw "Expected offline rejection: $Pattern" }
}
try {
    New-Item -ItemType Directory -Force -Path $repoRoot,$data | Out-Null
    $null = Git-Fixture @('init','--initial-branch=buuk')
    $null = Git-Fixture @('config','user.email','fixture@example.invalid')
    $null = Git-Fixture @('config','user.name','Synthetic fixture')
    $null = Git-Fixture @('config','commit.gpgsign','false')
    Set-Content -LiteralPath (Join-Path $repoRoot '.gitignore') -Value @('.next/','node_modules/') -Encoding ASCII
    $lock = Join-Path $repoRoot 'package-lock.json'
    Set-Content -LiteralPath $lock -Value '{}' -Encoding ASCII
    $null = Git-Fixture @('add','.')
    $null = Git-Fixture @('commit','-m','Offline fixture')
    $revision = Git-Fixture @('rev-parse','HEAD')
    $null = Git-Fixture @('remote','add','origin',(Join-Path $fixtureRoot 'unavailable.git'))
    $buildShaFile = Join-Path $data 'built.sha'
    $installedLockHashFile = Join-Path $data 'installed-package-lock.sha256'
    $buildDirectory = Join-Path $repoRoot '.next'
    $nextDirectory = Join-Path $repoRoot 'node_modules\next\dist\bin'
    New-Item -ItemType Directory -Force -Path $buildDirectory,$nextDirectory | Out-Null
    $buildId = Join-Path $buildDirectory 'BUILD_ID'
    $nextExecutable = Join-Path $nextDirectory 'next'
    Set-Content -LiteralPath $buildShaFile -Value $revision -Encoding ASCII
    Set-Content -LiteralPath $installedLockHashFile -Value (Get-FileHash -LiteralPath $lock -Algorithm SHA256).Hash -Encoding ASCII
    Set-Content -LiteralPath $buildId -Value 'synthetic-production-build' -Encoding ASCII
    Set-Content -LiteralPath $nextExecutable -Value '// inert fixture' -Encoding ASCII

    & $update
    if (-not ($messages -match 'Starting verified existing build offline')) { throw 'Missing offline startup evidence.' }
    if ((Git-Fixture @('rev-parse','HEAD')) -ne $revision -or
        (Git-Fixture @('status','--porcelain')) -ne '') { throw 'Offline update changed the checkout.' }

    foreach ($required in @($buildShaFile,$installedLockHashFile,$buildId,$nextExecutable,$lock)) {
        $contents = Get-Content -LiteralPath $required -Raw
        Remove-Item -LiteralPath $required
        Assert-Rejected 'complete previously built'
        Set-Content -LiteralPath $required -Value $contents -NoNewline -Encoding ASCII
    }
    Set-Content -LiteralPath $buildShaFile -Value ('f' * 40) -Encoding ASCII
    Assert-Rejected 'matching the current Git revision'
    Set-Content -LiteralPath $buildShaFile -Value $revision -Encoding ASCII
    Set-Content -LiteralPath $buildId -Value ' ' -Encoding ASCII
    Assert-Rejected 'matching the current Git revision'
    Set-Content -LiteralPath $buildId -Value 'synthetic-production-build' -Encoding ASCII
    Set-Content -LiteralPath $installedLockHashFile -Value 'wrong-hash' -Encoding ASCII
    Assert-Rejected 'dependencies matching'
    Set-Content -LiteralPath $installedLockHashFile -Value (Get-FileHash -LiteralPath $lock -Algorithm SHA256).Hash -Encoding ASCII
    $null = Git-Fixture @('switch','--detach')
    Assert-Rejected 'existing buuk checkout'
    $null = Git-Fixture @('switch','-c','experimental')
    Assert-Rejected 'existing buuk checkout'
    $null = Git-Fixture @('switch','buuk')

    # A timeout throws before producing a normal Git result. The exact launcher
    # block must take the same verified fallback for both failure forms.
    $originalRepoGit = (Get-Item Function:Invoke-RepoGit).ScriptBlock
    function Invoke-RepoGit([string[]]$Arguments) {
        if ($Arguments[0] -eq 'fetch') { throw 'Synthetic Git command timed out.' }
        return & $originalRepoGit $Arguments
    }
    & $update
    if (-not ($messages -match 'Synthetic Git command timed out')) { throw 'Thrown Git failure was lost.' }
    Write-Output 'Offline startup validates revision, dependencies, build, branch and thrown/nonzero Git failures.'
} finally {
    if (Test-Path -LiteralPath $fixtureRoot) { Remove-Item -LiteralPath $fixtureRoot -Recurse -Force }
}
