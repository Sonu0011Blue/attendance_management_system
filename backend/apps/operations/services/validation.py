from typing import Dict, Any, List
from django.core.validators import validate_email
from django.core.exceptions import ValidationError

from apps.students.models import Student
from apps.academics.models import Division, Department, Subject, Semester
from apps.faculty.models import FacultyAssignment
from apps.rooms.models import Room
from apps.timetable.models import TimetableSlot

def normalize_row_data(row: Dict[str, Any], mapping: Dict[str, str]) -> Dict[str, str]:
    """Applies column mapping to extract canonical entity fields from raw row dictionary."""
    normalized = {}
    for canonical_field, source_col in mapping.items():
        val = row.get(source_col, '')
        normalized[canonical_field] = str(val).strip() if val is not None else ''
    return normalized

def validate_and_preview_data(
    dataset_type: str,
    raw_rows: List[Dict[str, Any]],
    column_mapping: Dict[str, str],
    import_policy: str = 'UPDATE_EXISTING',
    institution: Any = None
) -> Dict[str, Any]:
    """
    Validates extracted rows, detects duplicates/conflicts, and computes a record-level diff preview.
    Scopes duplicate checks and entity lookups to the specified institution.
    """
    preview_rows = []
    validation_report = []
    diff_summary = []

    valid_count = 0
    invalid_count = 0
    new_count = 0
    updated_count = 0
    duplicate_count = 0
    conflicting_count = 0
    skipped_count = 0

    seen_primary_keys = set()

    # Pre-cache database entities for fast, batch validation scoped by institution
    if dataset_type == 'STUDENTS':
        students_qs = Student.objects.all().select_related('division')
        divisions_qs = Division.objects.all()
        if institution:
            students_qs = students_qs.filter(institution=institution)
            divisions_qs = divisions_qs.filter(semester__academic_year__institution=institution)

        existing_students = {s.prn: s for s in students_qs}
        existing_divisions = {d.name.upper(): d for d in divisions_qs}

        for idx, raw in enumerate(raw_rows, start=1):
            norm = normalize_row_data(raw, column_mapping)
            prn = norm.get('prn', '').strip()
            roll = norm.get('roll_number', '').strip()
            name = norm.get('full_name', '').strip()
            email = norm.get('email', '').strip().lower()
            div_name = norm.get('division', '').strip().upper()
            batch = norm.get('batch', '').strip().upper() or None

            errors = []
            warnings = []

            # 1. Required fields
            if not prn:
                errors.append("Missing required identifier: 'PRN'.")
            if not name:
                errors.append("Missing required field: 'Full Name'.")
            if not roll:
                errors.append("Missing required field: 'Roll Number'.")
            if not email:
                errors.append("Missing required field: 'Email'.")

            # 2. In-file duplicate check
            if prn:
                if prn in seen_primary_keys:
                    errors.append(f"Duplicate PRN '{prn}' within uploaded file (Row {idx}).")
                seen_primary_keys.add(prn)

            # 3. Format validations
            if email:
                try:
                    validate_email(email)
                except ValidationError:
                    errors.append(f"Invalid email address format: '{email}'.")

            # 4. Foreign key lookup
            division_obj = None
            if div_name:
                division_obj = existing_divisions.get(div_name)
                if not division_obj:
                    # Try partial match or fallback
                    matched = [d for k, d in existing_divisions.items() if k in div_name or div_name in k]
                    if matched:
                        division_obj = matched[0]
                        warnings.append(f"Division '{div_name}' mapped to '{division_obj.name}'.")
                    else:
                        warnings.append(f"Division '{div_name}' not found. Student will be created unassigned.")

            # 5. Database reconciliation & diff
            action = 'NEW'
            row_diff = {}
            if prn and prn in existing_students:
                existing = existing_students[prn]
                is_changed = False

                if existing.full_name != name and name:
                    row_diff['full_name'] = {'old': existing.full_name, 'new': name}
                    is_changed = True
                if str(existing.roll_number) != str(roll) and roll:
                    row_diff['roll_number'] = {'old': existing.roll_number, 'new': roll}
                    is_changed = True
                if existing.official_email.lower() != email and email:
                    row_diff['email'] = {'old': existing.official_email, 'new': email}
                    is_changed = True
                if existing.division and division_obj and existing.division.id != division_obj.id:
                    row_diff['division'] = {'old': existing.division.name, 'new': division_obj.name}
                    is_changed = True

                if is_changed:
                    if import_policy == 'CREATE_ONLY':
                        action = 'SKIPPED'
                        skipped_count += 1
                    elif import_policy == 'REJECT_CONFLICTS':
                        action = 'CONFLICT'
                        conflicting_count += 1
                        errors.append(f"Existing student record '{prn}' has conflicting fields under REJECT_CONFLICTS policy.")
                    else:
                        action = 'UPDATE'
                        updated_count += 1
                else:
                    action = 'DUPLICATE'
                    duplicate_count += 1
                    if import_policy == 'SKIP_DUPLICATES':
                        skipped_count += 1
            elif prn and not errors:
                action = 'NEW'
                new_count += 1

            if errors:
                invalid_count += 1
                action = 'ERROR'
            else:
                valid_count += 1

            item = {
                'row_index': idx,
                'raw_data': raw,
                'normalized_data': norm,
                'action': action,
                'errors': errors,
                'warnings': warnings,
                'diff': row_diff,
            }
            preview_rows.append(item)
            if errors or warnings:
                validation_report.append({'row': idx, 'identifier': prn, 'errors': errors, 'warnings': warnings})
            if row_diff:
                diff_summary.append({'row': idx, 'identifier': prn, 'diff': row_diff})

    elif dataset_type == 'SUBJECTS':
        subjects_qs = Subject.objects.all()
        depts_qs = Department.objects.all()
        if institution:
            subjects_qs = subjects_qs.filter(institution=institution)
            depts_qs = depts_qs.filter(institution=institution)
        existing_subjects = {s.code.upper(): s for s in subjects_qs}
        existing_depts = {d.code.upper(): d for d in depts_qs}

        for idx, raw in enumerate(raw_rows, start=1):
            norm = normalize_row_data(raw, column_mapping)
            code = norm.get('code', '').strip().upper()
            name = norm.get('name', '').strip()
            dept_code = norm.get('department', '').strip().upper()
            sub_type = norm.get('type', 'THEORY').strip().upper()
            if 'LAB' in sub_type or 'PRACTICAL' in sub_type:
                sub_type = 'LAB'
            else:
                sub_type = 'THEORY'

            errors = []
            warnings = []

            if not code:
                errors.append("Missing required course code.")
            if not name:
                errors.append("Missing required course name.")

            if code in seen_primary_keys:
                errors.append(f"Duplicate subject code '{code}' in file.")
            seen_primary_keys.add(code)

            dept_obj = existing_depts.get(dept_code)
            if not dept_obj and dept_code:
                warnings.append(f"Department code '{dept_code}' not found; will assign to primary department.")

            action = 'NEW'
            row_diff = {}
            if code and code in existing_subjects:
                existing = existing_subjects[code]
                if existing.name != name:
                    row_diff['name'] = {'old': existing.name, 'new': name}
                if existing.subject_type != sub_type:
                    row_diff['type'] = {'old': existing.subject_type, 'new': sub_type}

                if row_diff:
                    action = 'UPDATE'
                    updated_count += 1
                else:
                    action = 'DUPLICATE'
                    duplicate_count += 1
            elif code and not errors:
                new_count += 1

            if errors:
                invalid_count += 1
                action = 'ERROR'
            else:
                valid_count += 1

            item = {
                'row_index': idx,
                'raw_data': raw,
                'normalized_data': norm,
                'action': action,
                'errors': errors,
                'warnings': warnings,
                'diff': row_diff,
            }
            preview_rows.append(item)
            if errors or warnings:
                validation_report.append({'row': idx, 'identifier': code, 'errors': errors, 'warnings': warnings})

    else:
        # Generic dataset validation (Departments, Divisions, Faculty, Timetable)
        for idx, raw in enumerate(raw_rows, start=1):
            norm = normalize_row_data(raw, column_mapping)
            primary = next((v for v in norm.values() if v), f"Row-{idx}")
            item = {
                'row_index': idx,
                'raw_data': raw,
                'normalized_data': norm,
                'action': 'NEW',
                'errors': [],
                'warnings': [],
                'diff': {},
            }
            preview_rows.append(item)
            valid_count += 1
            new_count += 1

    return {
        'total_rows': len(raw_rows),
        'valid_rows': valid_count,
        'invalid_rows': invalid_count,
        'new_records': new_count,
        'updated_records': updated_count,
        'duplicate_records': duplicate_count,
        'conflicting_records': conflicting_count,
        'skipped_records': skipped_count,
        'validation_report': validation_report,
        'diff_summary': diff_summary,
        'preview_rows': preview_rows,
    }
