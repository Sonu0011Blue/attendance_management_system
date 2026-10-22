<#
.SYNOPSIS
    Automated test harness for Docker readiness utility and staging helper scenarios.

.DESCRIPTION
    Safely tests and documents edge cases and failure modes without stopping
    or disrupting the real host Docker Desktop daemon.
#>

[CmdletBinding()]
param()

$ErrorActionPreference = "Continue"

$scriptDir = $PSScriptRoot
if (-not $scriptDir) {
    $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
}
$ensureDockerScript = Join-Path $scriptDir "ensure-docker.ps1"
$ensureDockerCmd = Join-Path $scriptDir "ensure-docker.cmd"
$startStagingScript = Join-Path $scriptDir "start-staging.ps1"
$repoRoot = (Resolve-Path (Join-Path $scriptDir "..\..")).Path

$results = [System.Collections.Generic.List[PSCustomObject]]::new()

function Record-TestResult {
    param(
        [string]$Scenario,
        [bool]$Passed,
        [int]$ExitCode,
        [string]$Details
    )
    $status = if ($Passed) { "PASSED" } else { "FAILED" }
    $color = if ($Passed) { "Green" } else { "Red" }
    Write-Host "[$status] $Scenario (Exit: $ExitCode) - $Details" -ForegroundColor $color
    $results.Add([PSCustomObject]@{
        Scenario = $Scenario
        Passed   = $Passed
        ExitCode = $ExitCode
        Details  = $Details
    })
}

Write-Host "=== Starting Docker Windows Utility Scenario Test Suite ===" -ForegroundColor Cyan

# -----------------------------------------------------------------------------
# Test 1: Docker is already running
# -----------------------------------------------------------------------------
Write-Host "`n--> Scenario 1: Docker engine is currently running and responsive..." -ForegroundColor Yellow
$output1 = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $ensureDockerScript -NoPause 2>&1
$code1 = $LASTEXITCODE
$passed1 = ($code1 -eq 0 -and ($output1 -match "already running and responsive"))
Record-TestResult -Scenario "Docker is already running" -Passed $passed1 -ExitCode $code1 -Details "Engine detected, no restart triggered."

# -----------------------------------------------------------------------------
# Test 2: Launcher (.cmd) runs and preserves exit code
# -----------------------------------------------------------------------------
Write-Host "`n--> Scenario 2: Launcher ensure-docker.cmd with -NoPause..." -ForegroundColor Yellow
$output2 = & cmd /c "`"$ensureDockerCmd`" -NoPause" 2>&1
$code2 = $LASTEXITCODE
$passed2 = ($code2 -eq 0 -and ($output2 -match "SUCCESS"))
Record-TestResult -Scenario "Launcher .cmd invocation" -Passed $passed2 -ExitCode $code2 -Details "CMD wrapper executed PS1 and preserved exit code 0."

# -----------------------------------------------------------------------------
# Test 3: Script invoked from a different working directory
# -----------------------------------------------------------------------------
Write-Host "`n--> Scenario 3: Invocation from different working directory (C:\Windows\Temp)..." -ForegroundColor Yellow
$origDir = Get-Location
try {
    Set-Location "C:\Windows\Temp"
    $output3 = & $ensureDockerScript -NoPause 2>&1
    $code3 = $LASTEXITCODE
    $passed3 = ($code3 -eq 0)
    Record-TestResult -Scenario "Invocation from different directory" -Passed $passed3 -ExitCode $code3 -Details "Paths resolved independently of current directory."
} finally {
    Set-Location $origDir
}

# -----------------------------------------------------------------------------
# Test 4: Docker CLI missing from PATH
# -----------------------------------------------------------------------------
Write-Host "`n--> Scenario 4: Docker CLI missing from PATH..." -ForegroundColor Yellow
# Run a clean PowerShell process with stripped PATH
$testCmd4 = @"
`$env:PATH = 'C:\Windows\System32;C:\Windows\System32\WindowsPowerShell\v1.0';
& '$ensureDockerScript' -NoPause;
exit `$LASTEXITCODE
"@
$bytes4 = [System.Text.Encoding]::Unicode.GetBytes($testCmd4)
$b644 = [System.Convert]::ToBase64String($bytes4)
$output4 = & powershell.exe -NoProfile -ExecutionPolicy Bypass -EncodedCommand $b644 2>&1
$code4 = $LASTEXITCODE
$passed4 = ($code4 -eq 1 -and ($output4 -match "Docker CLI \('docker'\) was not found in PATH"))
Record-TestResult -Scenario "Docker CLI is missing" -Passed $passed4 -ExitCode $code4 -Details "CLI absence detected; clear install instructions displayed."

# -----------------------------------------------------------------------------
# Test 5: Docker engine unresponsive with -SkipStart
# -----------------------------------------------------------------------------
Write-Host "`n--> Scenario 5: Docker engine unresponsive with -SkipStart..." -ForegroundColor Yellow
# Direct DOCKER_HOST to dummy loopback port so docker info fails
$testCmd5 = @"
`$env:DOCKER_HOST = 'tcp://127.0.0.1:59999';
& '$ensureDockerScript' -SkipStart -NoPause;
exit `$LASTEXITCODE
"@
$bytes5 = [System.Text.Encoding]::Unicode.GetBytes($testCmd5)
$b645 = [System.Convert]::ToBase64String($bytes5)
$output5 = & powershell.exe -NoProfile -ExecutionPolicy Bypass -EncodedCommand $b645 2>&1
$code5 = $LASTEXITCODE
$passed5 = ($code5 -eq 1 -and ($output5 -match "SkipStart was specified"))
Record-TestResult -Scenario "Docker engine unresponsive with -SkipStart" -Passed $passed5 -ExitCode $code5 -Details "Engine failure detected and startup safely skipped."

# -----------------------------------------------------------------------------
# Test 6: Docker takes too long to start (Timeout scenario)
# -----------------------------------------------------------------------------
Write-Host "`n--> Scenario 6: Engine startup timeout (simulated with 4s timeout)..." -ForegroundColor Yellow
$testCmd6 = @"
`$env:DOCKER_HOST = 'tcp://127.0.0.1:59999';
& '$ensureDockerScript' -TimeoutSeconds 4 -PollIntervalSeconds 2 -NoPause;
exit `$LASTEXITCODE
"@
$bytes6 = [System.Text.Encoding]::Unicode.GetBytes($testCmd6)
$b646 = [System.Convert]::ToBase64String($bytes6)
$output6 = & powershell.exe -NoProfile -ExecutionPolicy Bypass -EncodedCommand $b646 2>&1
$code6 = $LASTEXITCODE
$passed6 = ($code6 -eq 1 -and ($output6 -match "Timed out after"))
Record-TestResult -Scenario "Docker engine startup timeout" -Passed $passed6 -ExitCode $code6 -Details "Timeout expired; non-zero exit returned with troubleshooting."

# -----------------------------------------------------------------------------
# Test 7: Staging helper success with running Docker
# -----------------------------------------------------------------------------
Write-Host "`n--> Scenario 7: Staging helper validation..." -ForegroundColor Yellow
$output7 = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $startStagingScript -TimeoutSeconds 10 2>&1
$code7 = $LASTEXITCODE
$passed7 = ($code7 -eq 0 -and ($output7 -match "PRE-FLIGHT CHECKS PASSED"))
Record-TestResult -Scenario "Staging helper valid run" -Passed $passed7 -ExitCode $code7 -Details "Compose syntax verified and non-destructive instructions displayed."

# -----------------------------------------------------------------------------
# Test 8: Staging helper handles invalid Compose file
# -----------------------------------------------------------------------------
Write-Host "`n--> Scenario 8: Staging Compose configuration validation failure..." -ForegroundColor Yellow
$tmpInvalidFile = Join-Path $repoRoot "docker-compose.staging.yml.bak_test"
$stagingFile = Join-Path $repoRoot "docker-compose.staging.yml"
Copy-Item $stagingFile $tmpInvalidFile
try {
    # Introduce invalid YAML syntax
    Set-Content $stagingFile "services:`n  db:`n    invalid_indentation: ::::"
    $output8 = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $startStagingScript -TimeoutSeconds 10 2>&1
    $code8 = $LASTEXITCODE
    $passed8 = ($code8 -ne 0 -and ($output8 -match "Compose file validation failed"))
    Record-TestResult -Scenario "Compose configuration validation fails" -Passed $passed8 -ExitCode $code8 -Details "Invalid compose syntax detected and rejected safely."
} finally {
    # Restore original valid file
    Move-Item $tmpInvalidFile $stagingFile -Force
}

# -----------------------------------------------------------------------------
# Summary
# -----------------------------------------------------------------------------
Write-Host "`n======================================================================" -ForegroundColor Cyan
Write-Host " TEST RESULTS SUMMARY" -ForegroundColor Cyan
Write-Host "======================================================================" -ForegroundColor Cyan
$passedCount = ($results | Where-Object { $_.Passed }).Count
$totalCount = $results.Count
$summaryColor = if ($passedCount -eq $totalCount) { "Green" } else { "Red" }
Write-Host "Passed: $passedCount / $totalCount" -ForegroundColor $summaryColor

if ($passedCount -ne $totalCount) {
    exit 1
}
exit 0
