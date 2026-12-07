# Run the exact self-contained Git helpers from both cached scripts, without
# starting FinanceOS or touching a real profile or remote.
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
foreach ($name in @('desktop-bootstrap.ps1','start-financeos.ps1')) {
    $tokens = $null
    $errors = $null
    $ast = [System.Management.Automation.Language.Parser]::ParseFile(
        (Join-Path $repo "scripts\$name"), [ref]$tokens, [ref]$errors
    )
    if ($errors.Count -ne 0) { throw "Invalid script: $name" }
    $helper = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Invoke-GitProcess'
    }, $true)
    if (-not $helper) { throw "Missing Git helper in $name" }
    . ([scriptblock]::Create($helper.Extent.Text))

    # Git for Windows executes shell aliases using its bundled POSIX tools.
    # A large stderr write BEFORE stdout reproduced the old pipe deadlock.
    $result = Invoke-GitProcess @('-c','alias.financeos-pipes=!yes x | head -c 262144 >&2; echo done','financeos-pipes') -TimeoutSeconds 15
    if ($result.ExitCode -ne 0 -or $result.StdOut.Trim() -ne 'done' -or $result.StdErr.Length -lt 131072) {
        throw "Large stderr/stdout capture failed in $name"
    }
    $result = Invoke-GitProcess @('-c','alias.financeos-failure=!echo fixture-failure >&2; exit 7','financeos-failure') -TimeoutSeconds 15
    if ($result.ExitCode -ne 7 -or $result.StdErr -notmatch 'fixture-failure') {
        throw "Nonzero exit and stderr not preserved in $name"
    }
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $timedOut = $false
    try {
        $null = Invoke-GitProcess @('-c','alias.financeos-sleep=!sleep 30','financeos-sleep') -TimeoutSeconds 2
    } catch {
        if ($_.Exception.Message -notmatch 'timed out|did not close') { throw }
        $timedOut = $true
    }
    if (-not $timedOut -or $clock.Elapsed.TotalSeconds -ge 20) {
        throw "Git timeout was not bounded in $name"
    }
    $result = Invoke-GitProcess @('--version') -TimeoutSeconds 15
    if ($result.ExitCode -ne 0 -or $result.StdOut -notmatch 'git version') {
        throw "Git helper failed after timeout in $name"
    }
    Write-Output "$name : large stderr, exit status, timeout and subsequent invocation passed."
}
$source = Get-Content -LiteralPath (Join-Path $repo 'scripts\start-financeos.ps1') -Raw
if (-not $source.Contains('"fetch", "--no-tags", "--no-recurse-submodules", "origin", "+refs/heads/buuk:refs/remotes/origin/buuk"') -or
    -not $source.Contains('"merge", "--ff-only", "refs/remotes/origin/buuk"') -or
    $source.Contains('"pull", "--ff-only"')) {
    throw 'Launcher must fetch only buuk and fast-forward without a second network fetch.'
}
