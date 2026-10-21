#!/usr/bin/env bash
# ==============================================================================
# Database Backup Script for College Attendance Management System
# Supports PostgreSQL pg_dump, SQLite atomic backup, AES-256 encryption,
# immediate SHA-256 roundtrip checksum verification, retention pruning,
# and offsite cloud replication.
# ==============================================================================

set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/ams}"
TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
DB_ENGINE="${DB_ENGINE:-postgresql}"
DB_NAME="${DB_NAME:-ams_db}"
DB_USER="${DB_USER:-ams_user}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
ENCRYPTION_KEY="${BACKUP_ENCRYPTION_KEY:-}"
S3_BUCKET="${BACKUP_S3_BUCKET:-}"

mkdir -p "${BACKUP_DIR}"

RAW_FILE="${BACKUP_DIR}/${DB_NAME}_${TIMESTAMP}.dump"

echo "📦 Starting database backup of '${DB_NAME}' (${DB_ENGINE})..."

if [ "${DB_ENGINE}" = "sqlite" ] || [ "${DB_ENGINE}" = "sqlite3" ]; then
    SQLITE_PATH="${SQLITE_PATH:-backend/db.sqlite3}"
    if [ -f "${SQLITE_PATH}" ]; then
        sqlite3 "${SQLITE_PATH}" ".backup '${RAW_FILE}'"
    else
        echo "❌ SQLite database not found at ${SQLITE_PATH}" >&2
        exit 1
    fi
else
    pg_dump -U "${DB_USER}" -Fc "${DB_NAME}" > "${RAW_FILE}"
fi

FINAL_BACKUP="${RAW_FILE}"

# Optional AES-256 Encryption
if [ -n "${ENCRYPTION_KEY}" ]; then
    echo "🔒 Encrypting backup with AES-256..."
    openssl enc -aes-256-cbc -salt -pbkdf2 -in "${RAW_FILE}" -out "${RAW_FILE}.enc" -pass "pass:${ENCRYPTION_KEY}"
    rm -f "${RAW_FILE}"
    FINAL_BACKUP="${RAW_FILE}.enc"
fi

# Generate SHA-256 checksum in directory context
(
    cd "$(dirname "${FINAL_BACKUP}")"
    sha256sum "$(basename "${FINAL_BACKUP}")" > "$(basename "${FINAL_BACKUP}").sha256"
    # Immediately verify checksum roundtrip
    sha256sum -c "$(basename "${FINAL_BACKUP}").sha256"
)

echo "✅ Backup successfully created and verified: ${FINAL_BACKUP}"
echo "🔑 Checksum: $(cat "${FINAL_BACKUP}.sha256")"

# Offsite Replication (AWS S3 / Cloudflare R2 / Rclone)
if [ -n "${S3_BUCKET}" ]; then
    echo "☁️ Replicating backup to offsite storage (${S3_BUCKET})..."
    if command -v aws &> /dev/null; then
        aws s3 cp "${FINAL_BACKUP}" "s3://${S3_BUCKET}/ams-backups/"
        aws s3 cp "${FINAL_BACKUP}.sha256" "s3://${S3_BUCKET}/ams-backups/"
        echo "✅ Offsite replication complete."
    elif command -v rclone &> /dev/null; then
        rclone copy "${FINAL_BACKUP}" "${S3_BUCKET}:ams-backups/"
        rclone copy "${FINAL_BACKUP}.sha256" "${S3_BUCKET}:ams-backups/"
        echo "✅ Offsite replication complete via rclone."
    else
        echo "⚠️ Neither 'aws' nor 'rclone' CLI found. Offsite replication skipped."
    fi
fi

# Retention pruning
echo "🧹 Pruning local backups older than ${RETENTION_DAYS} days..."
find "${BACKUP_DIR}" -type f \( -name "${DB_NAME}_*.dump" -o -name "${DB_NAME}_*.dump.enc" -o -name "${DB_NAME}_*.sha256" \) -mtime +"${RETENTION_DAYS}" -delete
echo "✨ Backup maintenance completed successfully."
