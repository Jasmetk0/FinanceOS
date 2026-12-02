# Exercise the exact executable-resolution expressions used by the launcher.
# No launcher startup, production profile, or network access.
$ErrorActionPreference = 'Stop'
$root = Join-Path ([IO.Path]::GetTempPath()) ('financeos executable selection ' + [Guid]::NewGuid().ToString('N'))
$originalPath = $env:PATH
try {
    $a = Join-Path $root 'first install'
    $b = Join-Path $root 'second install'
    New-Item -ItemType Directory -Path $a,$b -Force | Out-Null
    $node = Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1
    $git = Get-Command git.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1
    foreach ($directory in @($a,$b)) {
        Copy-Item -LiteralPath $node.Source -Destination (Join-Path $directory 'node.exe')
        Copy-Item -LiteralPath $git.Source -Destination (Join-Path $directory 'git.exe')
        Set-Content -LiteralPath (Join-Path $directory 'npm.cmd') -Encoding ASCII -Value '@echo off'
    }
    $env:PATH = "$a;$b;$originalPath"
    foreach ($name in @('node.exe','git.exe','npm.cmd')) {
        $all = @(Get-Command $name -CommandType Application -All)
        if ($all.Count -lt 2) { throw "Fixture must expose multiple installations: $name" }
        $selected = Get-Command $name -CommandType Application -ErrorAction Stop | Select-Object -First 1
        if (@($selected).Count -ne 1 -or $selected.Source -ne (Join-Path $a $name)) {
            throw "Expected one executable from the first PATH directory: $name"
        }
    }
    # Guard the actual launcher call sites, not just the test's own lookup.
    $scripts = @('start-financeos.ps1','desktop-bootstrap.ps1')
    foreach ($script in $scripts) {
        $path = Join-Path (Join-Path $PSScriptRoot '..\scripts') $script
        $source = Get-Content -LiteralPath $path -Raw
        $lookups = [regex]::Matches($source, 'Get-Command\s+(?:node\.exe|git\.exe|npm\.cmd)\b[^\r\n]*')
        $expected = if ($script -eq 'start-financeos.ps1') { 5 } else { 1 }
        if ($lookups.Count -ne $expected) { throw "Unexpected executable lookup count in $script" }
        foreach ($lookup in $lookups) {
            if ($lookup.Value -notmatch '-CommandType Application.*\| Select-Object -First 1\s*$') {
                throw "Executable selection is not scalar in $script"
            }
        }
    }
    Write-Output 'Multiple PATH installations: scalar executable selection and launcher call sites verified.'
} finally {
    $env:PATH = $originalPath
    Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
}
