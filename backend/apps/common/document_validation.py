"""
Secure Document Upload & Auditable Workflow Foundation (PROD-01).

Provides policy-neutral validation primitives for student leave applications,
medical certificates, and grievance documentation.
Enforces file size limits, MIME type inspection (magic byte verification),
filename sanitization, and auditable status state machines.
"""
import os
import re
from pathlib import Path
from typing import Tuple, Optional, Set

MAX_DOCUMENT_SIZE_BYTES = 5 * 1024 * 1024  # 5 MB
ALLOWED_EXTENSIONS: Set[str] = {'.pdf', '.jpg', '.jpeg', '.png'}
ALLOWED_MIME_TYPES: Set[str] = {
    'application/pdf',
    'image/jpeg',
    'image/png'
}

# Standard Magic Byte Signatures
MAGIC_BYTES = {
    'pdf': b'%PDF-',
    'jpg': b'\xff\xd8\xff',
    'png': b'\x89PNG\r\n\x1a\n'
}

# Auditable Status Transitions for Leave/Grievance Workflow
WORKFLOW_STATUSES = [
    ('SUBMITTED', 'Submitted by Student (Pending Faculty Review)'),
    ('RECOMMENDED_BY_FACULTY', 'Endorsed by Faculty (Pending HOD Decision)'),
    ('APPROVED_HOD', 'Approved by Head of Department'),
    ('REJECTED', 'Rejected'),
    ('STATUTORY_WAIVER_PENDING_POLICY', 'Pending Institutional Waiver Policy Resolution'),
]


def sanitize_upload_filename(filename: str) -> str:
    """Removes path traversals, special characters, and preserves safe extensions."""
    base = os.path.basename(filename)
    stem, ext = os.path.splitext(base)
    clean_stem = re.sub(r'[^a-zA-Z0-9_\-]', '_', stem)[:64]
    clean_ext = ext.lower()
    return f"{clean_stem}{clean_ext}"


def validate_document_content(content: bytes, filename: str) -> Tuple[bool, Optional[str]]:
    """
    Validates document byte stream:
    1. Size boundary (<= 5MB)
    2. File extension validity
    3. Magic header byte inspection
    """
    if len(content) == 0:
        return False, "Uploaded file is empty."

    if len(content) > MAX_DOCUMENT_SIZE_BYTES:
        return False, f"File size ({len(content)} bytes) exceeds the 5MB maximum limit."

    _, ext = os.path.splitext(filename.lower())
    if ext not in ALLOWED_EXTENSIONS:
        return False, f"Invalid file extension '{ext}'. Only PDF, JPEG, and PNG files are accepted."

    # Inspect magic bytes
    if ext == '.pdf' and not content.startswith(MAGIC_BYTES['pdf']):
        return False, "File content is not a valid PDF document."
    elif ext in ('.jpg', '.jpeg') and not content.startswith(MAGIC_BYTES['jpg']):
        return False, "File content is not a valid JPEG image."
    elif ext == '.png' and not content.startswith(MAGIC_BYTES['png']):
        return False, "File content is not a valid PNG image."

    return True, None
