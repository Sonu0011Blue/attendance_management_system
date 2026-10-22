<#
.SYNOPSIS
    Ensures Docker Desktop and the Docker engine are running and responsive on Windows.

.DESCRIPTION
    Checks whether Docker CLI is installed and whether the Docker daemon is responsive
    via 'docker info'. If Docker is already operational, it exits immediately without
    restarting. If unavailable, it attempts startup via the 'docker desktop' CLI or
    locates 'Docker Desktop.exe' across standard installation paths and registry locations.
    It then polls until the engine is fully responsive, or until the timeout expires.

.PARAMETER TimeoutSeconds
    Maximum time in seconds to wait for the Docker engine to become responsive (default: 180).

.PARAMETER PollIntervalSeconds
    Seconds between readiness checks while waiting for the engine (default: 3).

.PARAMETER SkipStart
    If set, only checks if Docker is currently responsive without attempting to start it.

.OUTPUTS
    Exit Code 0: Docker is operational and responsive.
    Exit Code 1: Docker CLI missing, Docker Desktop not found, or timeout exceeded.
#>

[CmdletBinding()]
param(
    [Parameter(Mandatory = $false)]
    [int]$TimeoutSeconds = 180,

    [Parameter(Mandatory = $false)]
    [int]$PollIntervalSeconds = 3,

    [Parameter(Mandatory = $false)]
    [switch]$SkipStart,

    [Parameter(Mandatory = $false)]
    [switch]$NoPause
)

$ErrorActionPreference = "Continue"

function Write-Step {
    param([string]$Message)
    Write-Host "[Docker-Check] $Message" -ForegroundColor Cyan
}

function Write-Success {
    param([string]$Message)
    Write-Host "[Docker-Check] [SUCCESS] $Message" -ForegroundColor Green
}

function Write-WarningMsg {
    param([string]$Message)
    Write-Host "[Docker-Check] [WARNING] $Message" -ForegroundColor Yellow
}

function Write-Failure {
    param([string]$Message)
    Write-Host "[Docker-Check] [ERROR] $Message" -ForegroundColor Red
}

# -----------------------------------------------------------------------------
# 1. Verify Docker CLI is installed in PATH
# -----------------------------------------------------------------------------
Write-Step "Checking for Docker CLI in PATH..."
$dockerCmd = Get-Command "docker" -ErrorAction SilentlyContinue

if (-not $dockerCmd) {
    Write-Failure "Docker CLI ('docker') was not found in PATH."
    Write-Host @"
Actionable Troubleshooting:
  1. Ensure Docker Desktop is installed: https://docs.docker.com/desktop/setup/install/windows-install/
  2. If installed, add the Docker binary folder to your PATH environment variable:
     Usually: C:\Program Files\Docker\Docker\resources\bin
  3. Restart your terminal or system after modifying PATH.
"@ -ForegroundColor Yellow
    exit 1
}

$cliVersion = (& docker --version 2>&1)
Write-Step "Found Docker CLI: $cliVersion"

# -----------------------------------------------------------------------------
# 2. Check if Docker engine is already responsive
# -----------------------------------------------------------------------------
function Test-DockerEngineResponsive {
    # Execute docker info quietly and inspect exit code
    $null = & docker info 2>&1
    return ($LASTEXITCODE -eq 0)
}

Write-Step "Testing Docker engine responsiveness via 'docker info'..."
if (Test-DockerEngineResponsive) {
    $serverVersion = & docker version --format '{{.Server.Version}}' 2>&1
    Write-Success "Docker engine is already running and responsive (Server version: $serverVersion). No startup required."
    exit 0
}

Write-WarningMsg "Docker engine is not currently responding to 'docker info'."

if ($SkipStart) {
    Write-Failure "Docker engine is not running and -SkipStart was specified."
    exit 1
}

# -----------------------------------------------------------------------------
# 3. Attempt Startup Method A: 'docker desktop start' CLI plugin
# -----------------------------------------------------------------------------
$started = $false

Write-Step "Checking for 'docker desktop' CLI plugin support..."
$hasDesktopPlugin = $false
try {
    $pluginHelp = & docker desktop --help 2>&1
    if ($LASTEXITCODE -eq 0 -and $pluginHelp -match "start") {
        $hasDesktopPlugin = $true
    }
} catch {
    $hasDesktopPlugin = $false
}

if ($hasDesktopPlugin) {
    Write-Step "Attempting to launch Docker Desktop via 'docker desktop start'..."
    try {
        $startOutput = & docker desktop start 2>&1
        if ($LASTEXITCODE -eq 0) {
            Write-Step "Command 'docker desktop start' dispatched successfully."
            $started = $true
        } else {
            Write-WarningMsg "'docker desktop start' returned non-zero code ($LASTEXITCODE): $startOutput"
        }
    } catch {
        Write-WarningMsg "Failed to invoke 'docker desktop start': $_"
    }
}

# -----------------------------------------------------------------------------
# 4. Attempt Startup Method B: Locate 'Docker Desktop.exe' executable
# -----------------------------------------------------------------------------
if (-not $started) {
    Write-Step "Searching for 'Docker Desktop.exe' across standard installation locations..."

    $candidatePaths = @(
        "${env:ProgramFiles}\Docker\Docker\Docker Desktop.exe",
        "${env:ProgramFiles(x86)}\Docker\Docker\Docker Desktop.exe",
        "${env:LOCALAPPDATA}\Programs\Docker Desktop\Docker Desktop.exe"
    )

    # Check Windows Registry App Paths
    $regPaths = @(
        "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\Docker Desktop.exe",
        "HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\Docker Desktop.exe"
    )
    foreach ($reg in $regPaths) {
        if (Test-Path $reg) {
            try {
                $regVal = (Get-ItemProperty -Path $reg -ErrorAction SilentlyContinue).'(default)'
                if ($regVal -and (Test-Path $regVal)) {
                    $candidatePaths += $regVal
                }
            } catch {}
        }
    }

    $desktopExe = $null
    foreach ($path in $candidatePaths) {
        if ($path -and (Test-Path $path)) {
            $desktopExe = $path
            break
        }
    }

    if ($desktopExe) {
        Write-Step "Found Docker Desktop binary at: '$desktopExe'"
        Write-Step "Launching Docker Desktop application without admin elevation..."
        try {
            Start-Process -FilePath $desktopExe
            $started = $true
            Write-Step "Docker Desktop process started."
        } catch {
            Write-Failure "Failed to launch '$desktopExe': $_"
            exit 1
        }
    } else {
        Write-Failure "Unable to find 'Docker Desktop.exe' in standard paths or registry."
        Write-Host @"
Actionable Troubleshooting:
  - If Docker Desktop is installed in a custom directory, please launch it manually.
  - Or reinstall Docker Desktop: https://docs.docker.com/desktop/setup/install/windows-install/
"@ -ForegroundColor Yellow
        exit 1
    }
}

# -----------------------------------------------------------------------------
# 5. Wait for the Docker engine to become responsive (polling loop)
# -----------------------------------------------------------------------------
Write-Step "Waiting for Docker engine to become fully responsive (timeout: ${TimeoutSeconds}s)..."

$stopwatch = [System.Diagnostics.Stopwatch]::StartNew()
$pollCount = 0

while ($stopwatch.Elapsed.TotalSeconds -lt $TimeoutSeconds) {
    Start-Sleep -Seconds $PollIntervalSeconds
    $pollCount++
    $elapsed = [math]::Round($stopwatch.Elapsed.TotalSeconds, 1)

    if (Test-DockerEngineResponsive) {
        $stopwatch.Stop()
        $serverVersion = & docker version --format '{{.Server.Version}}' 2>&1
        Write-Success "Docker engine is now responsive! (Server version: $serverVersion, startup took ${elapsed}s)"
        exit 0
    }

    # Every 15 seconds display a status update
    if (($pollCount * $PollIntervalSeconds) % 15 -eq 0 -or $pollCount -eq 1) {
        Write-Step "Waiting for engine initialization... (${elapsed}s elapsed / ${TimeoutSeconds}s max)"
    }
}

$stopwatch.Stop()
$totalElapsed = [math]::Round($stopwatch.Elapsed.TotalSeconds, 1)

Write-Failure "Timed out after ${totalElapsed}s waiting for Docker engine to become responsive."
Write-Host @"
Actionable Troubleshooting:
  1. Open Docker Desktop GUI and check if it is asking for acceptance of Terms or WSL update.
  2. Ensure WSL 2 or Hyper-V backend is healthy:
     Run 'wsl --status' or 'wsl -l -v' in PowerShell.
  3. Try running 'docker desktop diagnose' or restarting your computer.
"@ -ForegroundColor Yellow

exit 1
