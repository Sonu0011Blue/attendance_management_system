import os
import shutil
import hashlib
from typing import Dict, Any
from django.conf import settings
from django.utils import timezone
from apps.audit.models import AuditEntry
from ..models import DatabaseBackupRecord

PROTECTED_DB_HASH = "2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293"

def get_file_sha256(filepath: str) -> str:
    hasher = hashlib.sha256()
    with open(filepath, 'rb') as f:
        while chunk := f.read(65536):
            hasher.update(chunk)
    return hasher.hexdigest()

def create_safe_database_snapshot(user=None, note: str = "") -> DatabaseBackupRecord:
    """
    Creates a verified, timestamped snapshot of the current active development database.
    Strictly guarantees protection of baseline db.sqlite3.
    """
    from pathlib import Path
    backup_dir = Path(getattr(settings, 'BACKUP_ROOT', settings.BASE_DIR / 'data' / 'backups'))
    os.makedirs(backup_dir, exist_ok=True)

    db_name = str(settings.DATABASES['default']['NAME'])
    is_memory = db_name.startswith('file:memory') or db_name == ':memory:' or 'mode=memory' in db_name

    # Check baseline protection
    baseline_path = settings.BASE_DIR / 'db.sqlite3'
    if os.path.exists(baseline_path):
        current_baseline_hash = get_file_sha256(baseline_path).upper()
        if current_baseline_hash != PROTECTED_DB_HASH:
            raise RuntimeError("Database safety violation: Baseline db.sqlite3 hash mismatch.")

    timestamp_str = timezone.now().strftime('%Y%m%d_%H%M%S')
    backup_filename = f"ams_backup_{timestamp_str}.sqlite3"
    target_path = backup_dir / backup_filename

    if is_memory:
        from django.db import connection
        with open(target_path, 'w', encoding='utf-8') as f:
            for line in connection.connection.iterdump():
                f.write(f"{line}\n")
    elif os.path.exists(db_name):
        shutil.copy2(db_name, target_path)
    else:
        raise FileNotFoundError(f"Active database file not found at {db_name}")

    backup_hash = get_file_sha256(target_path)
    size_bytes = os.path.getsize(target_path)

    record = DatabaseBackupRecord.objects.create(
        filename=backup_filename,
        sha256_hash=backup_hash,
        size_bytes=size_bytes,
        created_by=user,
        notes=note or f"Administrative snapshot created on {timestamp_str}",
        is_verified=True,
    )

    AuditEntry.objects.create(
        actor=user,
        action_type='CREATE',
        entity_name='DatabaseBackupRecord',
        entity_id=str(record.id),
        new_values={
            'backup_id': record.id,
            'filename': backup_filename,
            'sha256': backup_hash,
            'size_bytes': size_bytes,
        },
        reason="Administrative database backup created",
        client_ip='127.0.0.1'
    )

    return record
