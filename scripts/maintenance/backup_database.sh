#!/usr/bin/env bash
# ==============================================================================
# Database Backup Script for College Attendance Management System
# Generates timestamped pg_dump backups and enforces 30-day retention.
# ==============================================================================

set -euo pipefail

BACKUP_DIR="/var/backups/ams"
TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
DB_NAME="${DB_NAME:-ams_db}"
DB_USER="${DB_USER:-ams_user}"
RETENTION_DAYS=30

mkdir -p "${BACKUP_DIR}"

BACKUP_FILE="${BACKUP_DIR}/${DB_NAME}_${TIMESTAMP}.dump"

echo "📦 Starting database backup of '${DB_NAME}'..."
pg_dump -U "${DB_USER}" -Fc "${DB_NAME}" > "${BACKUP_FILE}"
echo "✅ Backup successfully created at: ${BACKUP_FILE}"

echo "🧹 Pruning backups older than ${RETENTION_DAYS} days..."
find "${BACKUP_DIR}" -type f -name "${DB_NAME}_*.dump" -mtime +"${RETENTION_DAYS}" -delete
echo "✨ Backup maintenance completed."
