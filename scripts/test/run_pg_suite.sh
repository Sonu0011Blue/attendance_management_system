#!/usr/bin/env bash
set -euo pipefail

export DEBUG="True"
export SECRET_KEY="pg-test-secret-key-must-be-at-least-50-characters-long"
export DATABASE_URL="${DATABASE_URL:-postgres://ams_test_user:ams_test_pg_secret@localhost:5433/ams_test_pg}"

docker compose -f docker-compose.test-pg.yml up -d --wait
trap 'docker compose -f docker-compose.test-pg.yml down -v' EXIT

cd backend
python manage.py migrate --noinput
python -m pytest tests/ -q \
  --ignore=tests/test_browser_acceptance.py \
  --ignore=tests/test_live_browser_integration.py \
  --ignore=tests/test_playwright_e2e_verification.py
