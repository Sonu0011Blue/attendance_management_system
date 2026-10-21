#!/usr/bin/env bash
# ==============================================================================
# Database Restoration Script for College Attendance Management System
# Validates SHA-256 checksum, decrypts AES-256 if applicable, and restores
# into PostgreSQL or SQLite.
#
# SAFETY: Prevents accidental overwrite of existing SQLite database unless
# explicitly forced via ALLOW_OVERWRITE=1.
# ==============================================================================

set -euo pipefail

BACKUP_FILE="${1:-}"
TARGET_DB="${2:-}"
ENCRYPTION_KEY="${BACKUP_ENCRYPTION_KEY:-}"

if [ -z "${BACKUP_FILE}" ]; then
    echo "Usage: $0 <path-to-backup-dump-or-enc> [target-database-name-or-sqlite-path]" >&2
    exit 1
fi

if [ ! -f "${BACKUP_FILE}" ]; then
    echo "❌ Backup file not found: ${BACKUP_FILE}" >&2
    exit 1
fi

CHECKSUM_FILE="${BACKUP_FILE}.sha256"
if [ -f "${CHECKSUM_FILE}" ]; then
    echo "🔍 Verifying SHA-256 checksum..."
    (
        cd "$(dirname "${BACKUP_FILE}")"
        sha256sum -c "$(basename "${CHECKSUM_FILE}")"
    )
    echo "✅ SHA-256 integrity check passed."
else
    echo "⚠️ Warning: No checksum file found at ${CHECKSUM_FILE}. Skipping pre-restore integrity check."
fi

WORK_DIR=$(mktemp -d)
trap 'rm -rf "${WORK_DIR}"' EXIT

RESTORE_SRC="${BACKUP_FILE}"

# Decrypt if encrypted (.enc)
if [[ "${BACKUP_FILE}" == *.enc ]]; then
    if [ -z "${ENCRYPTION_KEY}" ]; then
        echo "❌ Encrypted backup detected but BACKUP_ENCRYPTION_KEY environment variable is not set." >&2
        exit 1
    fi
    echo "🔓 Decrypting AES-256 backup..."
    DECRYPTED="${WORK_DIR}/decrypted.dump"
    openssl enc -d -aes-256-cbc -salt -pbkdf2 -in "${BACKUP_FILE}" -out "${DECRYPTED}" -pass "pass:${ENCRYPTION_KEY}"
    RESTORE_SRC="${DECRYPTED}"
fi

# Determine restore mode
if [[ "${TARGET_DB}" == *.sqlite3 ]] || [[ "${TARGET_DB}" == *.db ]]; then
    echo "📦 Restoring SQLite database to ${TARGET_DB}..."
    if [ -f "${TARGET_DB}" ] && [ "${ALLOW_OVERWRITE:-0}" != "1" ]; then
        echo "❌ Target SQLite file '${TARGET_DB}' already exists! Refusing to overwrite. Set ALLOW_OVERWRITE=1 to bypass." >&2
        exit 1
    fi
    mkdir -p "$(dirname "${TARGET_DB}")"
    cp "${RESTORE_SRC}" "${TARGET_DB}"
    echo "✅ SQLite database restored to ${TARGET_DB}."
else
    TARGET_DB="${TARGET_DB:-ams_db}"
    DB_USER="${DB_USER:-ams_user}"
    echo "🐘 Restoring PostgreSQL database '${TARGET_DB}' via pg_restore..."
    pg_restore -U "${DB_USER}" -d "${TARGET_DB}" --clean --if-exists "${RESTORE_SRC}"
    echo "✅ PostgreSQL database '${TARGET_DB}' restored."
fi
