$ErrorActionPreference = "Stop"

$env:DEBUG = "True"
$env:SECRET_KEY = "pg-test-secret-key-must-be-at-least-50-characters-long"
if (-not $env:DATABASE_URL) {
    $env:DATABASE_URL = "postgres://ams_test_user:ams_test_pg_secret@localhost:5433/ams_test_pg"
}

docker compose -f docker-compose.test-pg.yml up -d --wait
try {
    Push-Location backend
    python manage.py migrate --noinput
    python -m pytest tests/ -q `
        --ignore=tests/test_browser_acceptance.py `
        --ignore=tests/test_live_browser_integration.py `
        --ignore=tests/test_playwright_e2e_verification.py
}
finally {
    Pop-Location
    docker compose -f docker-compose.test-pg.yml down -v
}
