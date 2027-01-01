import io
import csv
import hashlib
import re
from typing import Dict, Any, List, Tuple
from django.core.exceptions import ValidationError

MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024  # 15 MB limit

CANONICAL_FIELD_ALIASES = {
    'STUDENTS': {
        'prn': ['prn', 'university_prn', 'registration_number', 'student_id', 'enrollment_no'],
        'roll_number': ['roll_number', 'roll_no', 'roll', 'sr_no', 'seat_no'],
        'full_name': ['full_name', 'name', 'student_name', 'candidate_name'],
        'email': ['official_email', 'email', 'college_email', 'student_email', 'mail'],
        'division': ['division', 'class', 'class_name', 'division_name', 'div'],
        'batch': ['batch', 'lab_batch', 'practical_batch', 'group'],
        'department': ['department', 'dept', 'department_code', 'branch'],
        'semester': ['semester', 'sem', 'term'],
        'academic_year': ['academic_year', 'ay'],
    },
    'FACULTY': {
        'faculty_id': ['faculty_id', 'emp_id', 'employee_id', 'staff_id', 'id'],
        'full_name': ['full_name', 'name', 'faculty_name', 'teacher_name'],
        'email': ['email', 'official_email', 'college_email', 'work_email'],
        'department': ['department', 'dept', 'department_code', 'branch'],
        'designation': ['designation', 'role', 'title', 'post'],
        'phone': ['phone', 'phone_number', 'contact_phone', 'mobile'],
    },
    'SUBJECTS': {
        'code': ['code', 'subject_code', 'course_code', 'sub_code'],
        'name': ['name', 'subject_name', 'course_name', 'title'],
        'department': ['department', 'dept', 'department_code', 'branch'],
        'semester': ['semester', 'sem', 'term'],
        'credits': ['credits', 'credit', 'credit_points'],
        'type': ['type', 'subject_type', 'course_type', 'category'],  # THEORY, LAB or BOTH
        'program': ['program', 'programme', 'program_code'],
        'academic_year': ['academic_year', 'ay'],
    },
    'DEPARTMENTS': {
        'code': ['code', 'department_code', 'dept_code', 'id'],
        'name': ['name', 'department_name', 'dept_name', 'title'],
    },
    'DIVISIONS': {
        'name': ['name', 'division_name', 'div_name', 'division'],
        'department': ['department', 'dept', 'department_code', 'branch'],
        'semester': ['semester', 'sem', 'term'],
        'academic_year': ['academic_year', 'year', 'ay'],
        'program': ['program', 'programme', 'program_code'],
    },
    'TIMETABLE': {
        'day': ['day', 'day_of_week', 'weekday'],
        'period': ['period', 'slot', 'slot_number', 'hour'],
        'subject_code': ['subject_code', 'subject', 'course', 'sub_code'],
        'division': ['division', 'class', 'div', 'division_name'],
        'room': ['room', 'room_name', 'classroom', 'lab'],
        'batch': ['batch', 'lab_batch', 'sub_batch'],
        'faculty_email': ['faculty_email', 'faculty', 'teacher', 'instructor'],
        'start_time': ['start_time', 'start', 'from'],
        'end_time': ['end_time', 'end', 'to'],
        'department': ['department', 'dept', 'department_code', 'branch'],
        'semester': ['semester', 'sem', 'term'],
        'academic_year': ['academic_year', 'ay'],
    }
}

def compute_file_hash(content: bytes) -> str:
    """Computes SHA-256 hash of file content."""
    hasher = hashlib.sha256()
    hasher.update(content)
    return hasher.hexdigest()

def detect_column_mapping(detected_columns: List[str], dataset_type: str) -> Dict[str, str]:
    """Automatically maps detected file columns to canonical entity schema fields."""
    aliases = CANONICAL_FIELD_ALIASES.get(dataset_type, {})
    mapping = {}
    normalized_detected = {col.lower().strip().replace(" ", "_"): col for col in detected_columns if col}

    for canonical_field, alias_list in aliases.items():
        for alias in alias_list:
            if alias in normalized_detected:
                mapping[canonical_field] = normalized_detected[alias]
                break

    return mapping

def extract_rows_from_file(file_obj, dataset_type: str) -> Tuple[List[Dict[str, Any]], List[str], Dict[str, str], str]:
    """
    Safely extracts raw structured rows from CSV, XLSX, XLS, or PDF files.
    Returns: (rows, detected_headers, column_mapping, file_hash)
    """
    filename = getattr(file_obj, 'name', 'uploaded_file.csv').lower()
    content = file_obj.read()
    if len(content) > MAX_FILE_SIZE_BYTES:
        raise ValidationError(f"File size exceeds institutional limit of {MAX_FILE_SIZE_BYTES // (1024 * 1024)}MB.")

    file_hash = compute_file_hash(content)
    rows: List[Dict[str, Any]] = []
    headers: List[str] = []

    if filename.endswith('.xlsx') or filename.endswith('.xlsm'):
        import openpyxl
        wb = openpyxl.load_workbook(io.BytesIO(content), data_only=True)
        sheet = wb.active
        raw_header = None
        for row in sheet.iter_rows(values_only=True):
            if not row or all(c is None or str(c).strip() == '' for c in row):
                continue
            if raw_header is None:
                raw_header = [str(c).strip() if c is not None else "" for c in row]
                headers = [h for h in raw_header if h]
                continue
            row_dict = {}
            for i, h in enumerate(raw_header):
                if h and i < len(row):
                    val = row[i]
                    row_dict[h] = str(val).strip() if val is not None else ""
            if any(row_dict.values()):
                rows.append(row_dict)

    elif filename.endswith('.pdf'):
        from pypdf import PdfReader
        reader = PdfReader(io.BytesIO(content))
        text_lines = []
        for page in reader.pages:
            page_text = page.extract_text()
            if page_text:
                for line in page_text.splitlines():
                    trimmed = line.strip()
                    if trimmed:
                        text_lines.append(trimmed)

        # Infer tabular delimiter: comma, tab, or multi-space
        parsed_rows = []
        for line in text_lines:
            # Check comma separated
            if ',' in line:
                parts = [p.strip() for p in line.split(',') if p.strip()]
            elif '\t' in line:
                parts = [p.strip() for p in line.split('\t') if p.strip()]
            else:
                parts = re.split(r'\s{2,}|\s*\|\s*', line)
                parts = [p.strip() for p in parts if p.strip()]
            if len(parts) >= 2:
                parsed_rows.append(parts)

        if parsed_rows:
            raw_header = parsed_rows[0]
            headers = raw_header
            for p in parsed_rows[1:]:
                row_dict = {headers[i]: p[i] if i < len(p) else "" for i in range(len(headers))}
                rows.append(row_dict)

    else:
        # Default CSV parser with encoding resilience
        try:
            text_stream = io.StringIO(content.decode('utf-8-sig'))
        except UnicodeDecodeError:
            text_stream = io.StringIO(content.decode('latin-1'))

        # Inspect dialect / delimiter
        sample = text_stream.read(2048)
        text_stream.seek(0)
        delimiter = ','
        try:
            dialect = csv.Sniffer().sniff(sample, delimiters=',;\t|')
            delimiter = dialect.delimiter
        except Exception:
            delimiter = ','

        reader = csv.reader(text_stream, delimiter=delimiter)
        raw_header = None
        for row in reader:
            if not row or all(c.strip() == '' for c in row):
                continue
            if raw_header is None:
                raw_header = [c.strip() for c in row]
                headers = [h for h in raw_header if h]
                continue
            row_dict = {}
            for i, h in enumerate(raw_header):
                if h and i < len(row):
                    row_dict[h] = row[i].strip()
            if any(row_dict.values()):
                rows.append(row_dict)

    column_mapping = detect_column_mapping(headers, dataset_type)
    return rows, headers, column_mapping, file_hash
