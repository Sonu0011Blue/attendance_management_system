import io
import csv
from datetime import timedelta
from typing import Dict, Any, List
from django.db import transaction
from django.core.validators import validate_email
from django.core.exceptions import ValidationError
from apps.academics.lookup import DivisionFinder, LookupFailed
from apps.academics.models import Division
from .models import Student, StudentImportLog, DivisionEnrollment

def enroll_student_in_division(student: Student, division: Division, start_date=None, academic_year=None) -> DivisionEnrollment:
    """
    DATA-01: Manages student division enrollment intervals for accurate statutory attendance calculations.
    Closes any open enrollment for another division and opens a new interval.
    """
    from django.utils import timezone
    effective_start = start_date or timezone.now().date()

    # Check if student is already enrolled in this exact division with no end_date
    current_enr = DivisionEnrollment.objects.filter(student=student, division=division, end_date__isnull=True).first()
    if current_enr:
        return current_enr

    # Close prior active enrollments (day before effective transfer start)
    import datetime
    prior_end = effective_start - datetime.timedelta(days=1)
    student.enrollments.filter(end_date__isnull=True).update(end_date=prior_end)

    ay = academic_year
    if not ay and hasattr(division, 'semester') and division.semester:
        ay = getattr(division.semester, 'academic_year', None)

    enr = DivisionEnrollment.objects.create(
        student=student,
        division=division,
        academic_year=ay,
        start_date=effective_start,
        end_date=None
    )
    if student.division_id != division.id:
        student.division = division
        student.save(update_fields=['division', 'updated_at'])
    return enr

class StudentClashes:
    """Spots an email or class roll number that another student already has, in the database or earlier in the file."""

    def __init__(self, students):
        self.emails, self.rolls = {}, {}
        for prn, email, division_id, roll in students.values_list('prn', 'official_email', 'division_id', 'roll_number'):
            self.emails[email.lower()] = prn
            self.rolls[(division_id, str(roll).upper())] = prn

    def check(self, prn, email, division, roll) -> str:
        roll_key = (division.id, str(roll).upper())
        if self.emails.setdefault(email.lower(), prn) != prn:
            return f"Email '{email}' already belongs to student {self.emails[email.lower()]}."
        if self.rolls.setdefault(roll_key, prn) != prn:
            return f"Roll number '{roll}' in {division.name} already belongs to student {self.rolls[roll_key]}."
        return ''


def parse_student_file(
    file_obj,
    default_division_id=None,
    uploaded_by=None,
    dry_run: bool = False,
    strict: bool = False,
) -> Dict[str, Any]:
    """
    Parses a CSV or Excel (.xlsx) file and non-destructively upserts students into the database.
    NEW-05: Supports dry_run=True for safe pre-validation of errors, duplicates, and division mappings.
    R6.5: Supports strict=True to abort partial imports when any validation error or duplicate is detected.
    """
    filename = getattr(file_obj, 'name', 'uploaded_roster.csv')
    content = file_obj.read()
    
    rows: List[Dict[str, str]] = []

    if filename.endswith('.xlsx') or filename.endswith('.xls'):
        import openpyxl
        wb = openpyxl.load_workbook(io.BytesIO(content), data_only=True)
        sheet = wb.active
        header = None
        for row in sheet.iter_rows(values_only=True):
            if not row or all(cell is None for cell in row):
                continue
            if header is None:
                header = [str(c).strip().lower().replace(" ", "_") if c is not None else "" for c in row]
                continue
            row_dict = {header[i]: str(row[i]).strip() if i < len(row) and row[i] is not None else "" for i in range(len(header))}
            rows.append(row_dict)
    else:
        # Assume CSV / Text
        try:
            text_stream = io.StringIO(content.decode('utf-8-sig'))
        except UnicodeDecodeError:
            text_stream = io.StringIO(content.decode('latin-1'))
        reader = csv.DictReader(text_stream)
        for r in reader:
            normalized = {k.strip().lower().replace(" ", "_"): v.strip() for k, v in r.items() if k}
            rows.append(normalized)

    total_rows = len(rows)
    imported_count = 0
    updated_count = 0
    error_count = 0
    error_details = []
    seen_file_prns = set()

    # Column aliases
    def extract_val(d, keys, default=""):
        for k in keys:
            if k in d and d[k]:
                return d[k]
        return default

    # Pre-cache existing PRNs to avoid row-by-row queries
    # Another college's students and classes are never touched.
    institution = getattr(uploaded_by, 'institution', None)
    divisions = DivisionFinder(institution)
    own_students = Student.objects.filter(institution=institution) if institution else Student.objects.all()
    existing_prns = set(own_students.values_list('prn', flat=True))

    clashes = StudentClashes(own_students)
    if dry_run or strict:
        duplicate_prns = []
        for idx, row in enumerate(rows, start=2):
            prn = extract_val(row, ['prn', 'university_prn', 'registration_number', 'student_id'])
            roll_no = extract_val(row, ['roll_number', 'roll_no', 'roll'])
            name = extract_val(row, ['full_name', 'student_name', 'name'])
            email = extract_val(row, ['official_email', 'email', 'college_email']).lower()
            division_name = extract_val(row, ['division', 'division_name', 'class'])

            if not prn or not roll_no or not name or not email:
                error_count += 1
                error_details.append({
                    'row': idx,
                    'error': f"Missing required fields. Required: PRN, Roll No, Full Name, Email. Got: PRN='{prn}', Roll='{roll_no}', Name='{name}', Email='{email}'"
                })
                continue

            if prn in seen_file_prns:
                error_count += 1
                duplicate_prns.append(prn)
                error_details.append({'row': idx, 'error': f"Duplicate PRN '{prn}' within uploaded file at row {idx}."})
                continue
            seen_file_prns.add(prn)

            try:
                validate_email(email)
            except ValidationError:
                error_count += 1
                error_details.append({'row': idx, 'error': f"Invalid email format: '{email}'"})
                continue

            target_division = None
            if default_division_id:
                target_division = next((d for d in divisions.divisions if d.id == int(default_division_id)), None)

            division_problem = ''
            if not target_division and division_name:
                try:
                    target_division = divisions.find(
                        division_name,
                        extract_val(row, ['department', 'dept', 'department_code', 'branch']),
                        extract_val(row, ['semester', 'sem', 'term']),
                        extract_val(row, ['academic_year', 'ay']))
                except LookupFailed as problem:
                    division_problem = str(problem)

            if not target_division:
                error_count += 1
                division_info = f" '{division_name}'" if division_name else ""
                error_details.append({
                    'row': idx,
                    'error': division_problem or f"Target academic division{division_info} does not exist. Specify a valid division name in the CSV or select an active default division."
                })
                continue

            clash = clashes.check(prn, email, target_division, roll_no)
            if clash:
                error_count += 1
                error_details.append({'row': idx, 'error': clash})
                continue

            if prn in existing_prns:
                updated_count += 1
            else:
                imported_count += 1

        if dry_run or (strict and error_count > 0):
            return {
                'is_dry_run': dry_run,
                'partial_aborted': bool(strict and not dry_run and error_count > 0),
                'import_log_id': None,
                'total_rows': total_rows,
                'valid_rows': imported_count + updated_count,
                'would_import': imported_count,
                'would_update': updated_count,
                'imported': 0 if (strict and not dry_run and error_count > 0) else imported_count,
                'updated': 0 if (strict and not dry_run and error_count > 0) else updated_count,
                'errors': error_count,
                'duplicate_prns': duplicate_prns,
                'error_details': error_details[:50]
            }
        # strict=True and 0 errors: reset counters before actual DB import pass
        imported_count = 0
        updated_count = 0
        seen_file_prns = set()
        clashes = StudentClashes(own_students)

    with transaction.atomic():
        import_log = StudentImportLog.objects.create(
            uploaded_by=uploaded_by,
            file_name=filename,
            total_rows=total_rows
        )

        valid_entries = []

        for idx, row in enumerate(rows, start=2): # 1-indexed row number in spreadsheet
            prn = extract_val(row, ['prn', 'university_prn', 'registration_number', 'student_id'])
            roll_no = extract_val(row, ['roll_number', 'roll_no', 'roll'])
            name = extract_val(row, ['full_name', 'student_name', 'name'])
            email = extract_val(row, ['official_email', 'email', 'college_email']).lower()
            division_name = extract_val(row, ['division', 'division_name', 'class'])
            batch_val = extract_val(row, ['batch', 'lab_batch', 'practical_batch'])

            if not prn or not roll_no or not name or not email:
                error_count += 1
                error_details.append({
                    'row': idx,
                    'error': f"Missing required fields. Required: PRN, Roll No, Full Name, Email. Got: PRN='{prn}', Roll='{roll_no}', Name='{name}', Email='{email}'"
                })
                continue

            if prn in seen_file_prns:
                error_count += 1
                error_details.append({'row': idx, 'error': f"Duplicate PRN '{prn}' within uploaded file at row {idx}."})
                continue
            seen_file_prns.add(prn)

            try:
                validate_email(email)
            except ValidationError:
                error_count += 1
                error_details.append({'row': idx, 'error': f"Invalid email format: '{email}'"})
                continue

            target_division = None
            if default_division_id:
                target_division = next((d for d in divisions.divisions if d.id == int(default_division_id)), None)

            division_problem = ''
            if not target_division and division_name:
                try:
                    target_division = divisions.find(
                        division_name,
                        extract_val(row, ['department', 'dept', 'department_code', 'branch']),
                        extract_val(row, ['semester', 'sem', 'term']),
                        extract_val(row, ['academic_year', 'ay']))
                except LookupFailed as problem:
                    division_problem = str(problem)

            if not target_division:
                error_count += 1
                division_info = f" '{division_name}'" if division_name else ""
                error_details.append({
                    'row': idx,
                    'error': division_problem or f"Target academic division{division_info} does not exist. Specify a valid division name in the CSV or select an active default division."
                })
                continue

            clash = clashes.check(prn, email, target_division, roll_no)
            if clash:
                error_count += 1
                error_details.append({'row': idx, 'error': clash})
                continue

            valid_entries.append({
                'prn': prn,
                'roll_number': roll_no,
                'full_name': name,
                'official_email': email,
                'division': target_division,
                'batch': batch_val,
                'status': 'ACTIVE',
            })

        # DATA-02: Batch chunking for high-volume student roster ingestion (batch_size=500)
        from django.utils import timezone
        BATCH_SIZE = 500

        for i in range(0, len(valid_entries), BATCH_SIZE):
            chunk = valid_entries[i:i + BATCH_SIZE]
            chunk_prns = [item['prn'] for item in chunk]
            existing_map = {s.prn: s for s in own_students.filter(prn__in=chunk_prns)}

            to_create = []
            to_update = []

            for item in chunk:
                st = existing_map.get(item['prn'])
                if st:
                    st.roll_number = item['roll_number']
                    st.full_name = item['full_name']
                    st.official_email = item['official_email']
                    st.division = item['division']
                    st.batch = item['batch'] or st.batch
                    to_update.append(st)
                else:
                    new_st = Student(
                        institution_id=item['division'].semester.program.department.institution_id,
                        prn=item['prn'],
                        roll_number=item['roll_number'],
                        full_name=item['full_name'],
                        official_email=item['official_email'],
                        division=item['division'],
                        batch=item['batch'],
                        status=item['status'],
                    )
                    to_create.append(new_st)

            if to_create:
                Student.objects.bulk_create(to_create)
                imported_count += len(to_create)

            if to_update:
                Student.objects.bulk_update(
                    to_update,
                    fields=['roll_number', 'full_name', 'official_email', 'division', 'batch']
                )
                updated_count += len(to_update)

            # Bulk enrollments check & creation
            chunk_students = list(own_students.filter(prn__in=chunk_prns).select_related('division'))
            active_enrollments = {
                (e.student_id, e.division_id)
                for e in DivisionEnrollment.objects.filter(
                    student__in=chunk_students,
                    end_date__isnull=True
                )
            }

            now_date = timezone.now().date()
            enrollments_to_create = []
            for st in chunk_students:
                if st.division and (st.id, st.division_id) not in active_enrollments:
                    ay = getattr(st.division.semester, 'academic_year', None) if getattr(st.division, 'semester', None) else None
                    enrollments_to_create.append(
                        DivisionEnrollment(
                            student=st,
                            division=st.division,
                            academic_year=ay,
                            start_date=now_date,
                            end_date=None,
                        )
                    )
            if enrollments_to_create:
                # A transferred student leaves the old class, or its lectures would keep counting against them.
                DivisionEnrollment.objects.filter(
                    student__in=[e.student for e in enrollments_to_create], end_date__isnull=True
                ).update(end_date=now_date - timedelta(days=1))
                DivisionEnrollment.objects.bulk_create(enrollments_to_create)

        import_log.imported_count = imported_count
        import_log.updated_count = updated_count
        import_log.error_count = error_count
        import_log.error_details = error_details
        import_log.save()

    return {
        'is_dry_run': False,
        'import_log_id': import_log.id,
        'total_rows': total_rows,
        'imported': imported_count,
        'updated': updated_count,
        'errors': error_count,
        'error_details': error_details[:50] # truncated for summary response
    }
