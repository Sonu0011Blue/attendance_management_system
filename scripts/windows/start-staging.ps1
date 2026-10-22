<#
.SYNOPSIS
    Staging pre-flight validator and launch guidance helper for Windows.

.DESCRIPTION
    1. Resolves repository root reliably regardless of current working directory.
    2. Calls ensure-docker.ps1 to guarantee Docker engine responsiveness.
    3. Verifies Docker Compose CLI functionality.
    4. Validates docker-compose.staging.yml configuration syntax without launching containers.
    5. Checks environment requirements and displays exact, safe manual launch commands.
    6. Does NOT automatically start services, expose ports, migrate databases, or destroy volumes.

.PARAMETER TimeoutSeconds
    Timeout forwarded to ensure-docker.ps1 (default: 180s).
#>

[CmdletBinding()]
param(
    [Parameter(Mandatory = $false)]
    [int]$TimeoutSeconds = 180
)

$ErrorActionPreference = "Continue"

function Write-Info {
    param([string]$Message)
    Write-Host "[Staging-Helper] $Message" -ForegroundColor Cyan
}

function Write-Success {
    param([string]$Message)
    Write-Host "[Staging-Helper] [SUCCESS] $Message" -ForegroundColor Green
}

function Write-Warn {
    param([string]$Message)
    Write-Host "[Staging-Helper] [WARNING] $Message" -ForegroundColor Yellow
}

function Write-Err {
    param([string]$Message)
    Write-Host "[Staging-Helper] [ERROR] $Message" -ForegroundColor Red
}

# -----------------------------------------------------------------------------
# 1. Resolve Repository Root
# -----------------------------------------------------------------------------
$scriptDir = $PSScriptRoot
if (-not $scriptDir) {
    $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
}
$repoRoot = (Resolve-Path (Join-Path $scriptDir "..\..")).Path
Write-Info "Resolved repository root: $repoRoot"

# -----------------------------------------------------------------------------
# 2. Invoke Docker Readiness Utility
# -----------------------------------------------------------------------------
$ensureDockerScript = Join-Path $scriptDir "ensure-docker.ps1"
if (-not (Test-Path $ensureDockerScript)) {
    Write-Err "Readiness utility not found at: '$ensureDockerScript'"
    exit 1
}

Write-Info "Verifying Docker engine readiness..."
& $ensureDockerScript -TimeoutSeconds $TimeoutSeconds -NoPause
if ($LASTEXITCODE -ne 0) {
    Write-Err "Docker engine is not responsive. Cannot proceed with staging."
    exit 1
}

# -----------------------------------------------------------------------------
# 3. Verify Docker Compose CLI Functionality
# -----------------------------------------------------------------------------
Write-Info "Verifying Docker Compose CLI..."
try {
    $composeVersionOutput = & docker compose version 2>&1
    if ($LASTEXITCODE -ne 0) {
        Write-Err "Docker Compose failed: $composeVersionOutput"
        exit 1
    }
    Write-Success "Docker Compose available: $composeVersionOutput"
} catch {
    Write-Err "Docker Compose is not functional: $_"
    exit 1
}

# -----------------------------------------------------------------------------
# 4. Check whether docker-compose.staging.yml exists
# -----------------------------------------------------------------------------
$composeFile = Join-Path $repoRoot "docker-compose.staging.yml"
if (-not (Test-Path $composeFile)) {
    Write-Err "Staging Compose file not found at: '$composeFile'"
    exit 1
}
Write-Success "Found Compose file: $composeFile"

# -----------------------------------------------------------------------------
# 5. Validate Compose Configuration Syntactically
# -----------------------------------------------------------------------------
Write-Info "Validating staging Compose specification via 'docker compose config'..."
Push-Location $repoRoot
try {
    $validateOutput = & docker compose -f $composeFile config --quiet 2>&1
    if ($LASTEXITCODE -ne 0) {
        Write-Err "Compose file validation failed with exit code $LASTEXITCODE"
        Write-Host $validateOutput -ForegroundColor Red
        exit 1
    }
    Write-Success "docker-compose.staging.yml syntax and service graph are valid."
} finally {
    Pop-Location
}

# -----------------------------------------------------------------------------
# 6. Check Environment Secret Pre-requisites
# -----------------------------------------------------------------------------
$envFile = Join-Path $repoRoot ".env"
$envStagingFile = Join-Path $repoRoot ".env.staging"

if (-not (Test-Path $envFile) -and -not (Test-Path $envStagingFile)) {
    Write-Warn "No .env or .env.staging file detected in repository root."
    Write-Host @"
Notice:
  Default development secrets will be used by Compose unless environment variables
  (such as POSTGRES_PASSWORD, SECRET_KEY) are provided in a .env file or host environment.
"@ -ForegroundColor Yellow
} else {
    Write-Success "Environment configuration file detected."
}

# -----------------------------------------------------------------------------
# 7. Guidance and Safe Command Display (Non-Destructive)
# -----------------------------------------------------------------------------
Write-Host ""
Write-Host "======================================================================" -ForegroundColor Green
Write-Host " STAGING ENVIRONMENT PRE-FLIGHT CHECKS PASSED" -ForegroundColor Green
Write-Host "======================================================================" -ForegroundColor Green
Write-Host @"

Docker and staging configuration are ready. In accordance with safety policies,
this script does not automatically start containers, bind public ports, or run
database migrations without your explicit command.

When you are ready to start staging containers locally, execute:

    cd "$repoRoot"
    docker compose -f docker-compose.staging.yml up -d --build

To observe service startup logs:

    docker compose -f docker-compose.staging.yml logs -f

To test system health once started:

    curl -i http://localhost/api/v1/health/

To stop the staging environment safely without deleting database volumes:

    docker compose -f docker-compose.staging.yml stop

"@ -ForegroundColor White
