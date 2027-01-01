"""
Imports departments, divisions, subjects, faculty and the weekly timetable from spreadsheet rows.

The preview runs the real import and rolls it back, so what the preview reports is what confirming will do.
"""
from datetime import datetime, time

from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import IntegrityError, transaction

from apps.academics.lookup import (
    DivisionFinder, LookupFailed, find_department, get_or_create_semester, parse_semester_number,
)
from apps.academics.models import Department, Division, Subject, TimeSlotDefinition
from apps.accounts.models import User
from apps.rooms.models import Room
from apps.timetable.models import TimetableSlot
from apps.timetable.services import ensure_teaching_assignment, find_slot_conflicts

DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY']


class _Undo(Exception):
    pass


class _RowDone(Exception):
    """Stops a row early, undoing anything it created."""

    def __init__(self, action, errors=()):
        self.action, self.errors = action, list(errors)


def _required(row, *fields):
    missing = [f.replace('_', ' ') for f in fields if not row.get(f)]
    if missing:
        raise LookupFailed(f"Missing: {', '.join(missing)}.")


def _apply_changes(obj, changes, policy):
    """Updates an existing record as the chosen policy allows. Returns (action, diff)."""
    diff = {field: {'old': str(getattr(obj, field) or ''), 'new': str(value)}
            for field, value in changes.items() if getattr(obj, field) != value}
    if not diff:
        return 'DUPLICATE', {}
    if policy == 'REJECT_CONFLICTS':
        raise _RowDone('ERROR', [f"Already exists with different values: {', '.join(diff)}."])
    if policy in ('CREATE_ONLY', 'SKIP_DUPLICATES'):
        return 'SKIPPED', diff
    for field, value in changes.items():
        setattr(obj, field, value)
    obj.save()
    return 'UPDATE', diff


def _department(ctx, row):
    _required(row, 'code', 'name')
    code = row['code'].upper()
    existing = Department.objects.filter(institution=ctx.institution, code__iexact=code).first()
    if existing:
        return (*_apply_changes(existing, {'name': row['name']}, ctx.policy), [])
    Department.objects.create(institution=ctx.institution, code=code, name=row['name'])
    return 'NEW', {}, []


def _division(ctx, row):
    _required(row, 'name', 'department', 'semester')
    department = find_department(ctx.institution, row['department'])
    semester, notes = get_or_create_semester(
        ctx.institution, department, row['semester'], row.get('academic_year', ''), row.get('program', ''))
    if semester.divisions.filter(name__iexact=row['name']).exists():
        return 'DUPLICATE', {}, notes
    Division.objects.create(semester=semester, name=row['name'])
    return 'NEW', {}, notes


def _subject(ctx, row):
    _required(row, 'code', 'name')
    code = row['code'].upper()
    kind = row.get('type', '').upper()
    is_lab = 'LAB' in kind or 'PRACTICAL' in kind
    kind = 'BOTH' if 'BOTH' in kind or (is_lab and 'THEORY' in kind) else 'LAB' if is_lab else 'THEORY'
    if not row.get('semester'):
        same_code = list(Subject.objects.filter(institution=ctx.institution, code__iexact=code)[:2])
        if len(same_code) != 1:
            raise LookupFailed('Missing: semester.')
        return (*_apply_changes(same_code[0], {'name': row['name'], 'subject_type': kind}, ctx.policy), [])
    _required(row, 'department')
    department = find_department(ctx.institution, row['department'])
    semester, notes = get_or_create_semester(
        ctx.institution, department, row['semester'], row.get('academic_year', ''), row.get('program', ''))
    existing = Subject.objects.filter(institution=ctx.institution, semester=semester, code__iexact=code).first()
    if existing:
        return (*_apply_changes(existing, {'name': row['name'], 'subject_type': kind}, ctx.policy), notes)
    Subject.objects.create(institution=ctx.institution, department=department, semester=semester, code=code,
                           name=row['name'], subject_type=kind)
    return 'NEW', {}, notes


def _faculty(ctx, row):
    _required(row, 'full_name', 'email', 'department')
    email = row['email'].lower()
    try:
        validate_email(email)
    except ValidationError:
        raise LookupFailed(f"'{email}' is not a valid email address.")
    department = find_department(ctx.institution, row['department'])
    changes = {'full_name': row['full_name'], 'department': department}
    if row.get('phone'):
        changes['phone_number'] = row['phone'][:20]
    notes = []
    if 'HOD' in row.get('designation', '').upper() or 'HEAD' in row.get('designation', '').upper():
        notes.append('Imported as teaching faculty. Give the HOD role in User Management.')
    existing = User.objects.filter(email=email).first()
    if existing:
        if existing.institution_id != ctx.institution.id:
            raise LookupFailed(f"{email} cannot be used here. It belongs to an account outside this college.")
        if existing.is_superuser or existing.role not in ('FACULTY', 'HOD'):
            raise LookupFailed(f"{email} is an administrative account. Change it in User Management.")
        return (*_apply_changes(existing, changes, ctx.policy), notes)
    # No password: people sign in with a code sent to this address. A file can never grant a higher role.
    User.objects.create_user(email=email, role='FACULTY', institution=ctx.institution, **changes)
    return 'NEW', {}, notes


def _parse_day(text):
    word = text.strip().upper()
    if word.isdigit() and 1 <= int(word) <= 7:
        return int(word) - 1
    matches = [i for i, day in enumerate(DAYS) if len(word) >= 3 and day.startswith(word)]
    if len(matches) != 1:
        raise LookupFailed(f"'{text}' is not a day. Use Monday to Saturday, or 1 for Monday.")
    return matches[0]


def _parse_time(text) -> time:
    for pattern in ('%H:%M', '%H:%M:%S', '%I:%M %p', '%I:%M%p', '%I %p'):
        try:
            return datetime.strptime(text.strip().upper(), pattern).time()
        except ValueError:
            continue
    raise LookupFailed(f"'{text}' is not a time. Use 09:15 or 2:15 PM.")


def _slot_times(ctx, row, is_lab):
    if row.get('start_time') and row.get('end_time'):
        start, end = _parse_time(row['start_time']), _parse_time(row['end_time'])
    else:
        _required(row, 'period')
        if not row['period'].isdigit():
            raise LookupFailed(f"'{row['period']}' is not a period number.")
        number = int(row['period'])
        if not ctx.periods:
            raise LookupFailed('No periods are set up. Add time slots in Academic Configuration, or use start_time and end_time columns.')
        if number not in ctx.periods:
            raise LookupFailed(f"Period {number} is not set up. Periods: {', '.join(map(str, sorted(ctx.periods)))}.")
        start, end = ctx.periods[number]
        if is_lab and number + 1 in ctx.periods:
            end = ctx.periods[number + 1][1]  # practicals take two periods
    if start >= end:
        raise LookupFailed('The lecture must end after it starts.')
    return start, end


def _timetable(ctx, row):
    _required(row, 'day', 'subject_code', 'division', 'room', 'faculty_email')
    division = ctx.divisions.find(
        row['division'], row.get('department', ''), row.get('semester', ''), row.get('academic_year', ''))
    code = row['subject_code'].upper()
    subject = Subject.objects.filter(institution=ctx.institution, semester=division.semester, code__iexact=code).first()
    if not subject:
        raise LookupFailed(f"Subject '{code}' does not exist in semester {division.semester.semester_number} of {division.name}.")
    faculty = User.objects.filter(
        institution=ctx.institution, email__iexact=row['faculty_email'], is_active=True, role__in=('FACULTY', 'HOD')).first()
    if not faculty:
        raise LookupFailed(f"No active teacher has the email '{row['faculty_email']}'. Import faculty first.")

    batch = row.get('batch', '').upper()
    is_lab = subject.subject_type == 'LAB' or bool(batch)
    day = _parse_day(row['day'])
    start, end = _slot_times(ctx, row, is_lab)
    notes = []
    room = Room.objects.filter(institution=ctx.institution, name__iexact=row['room']).first()
    if not room:
        room = Room.objects.create(institution=ctx.institution, name=row['room'], room_type='LAB' if is_lab else 'CLASSROOM')
        notes.append(f"Room '{room.name}' will be created.")

    year = division.semester.academic_year
    existing = TimetableSlot.objects.filter(
        academic_year=year, division=division, subject=subject, day_of_week=day, start_time=start, batch=batch, is_active=True).first()
    clashes = find_slot_conflicts(year.id, day, start, end, faculty.id, division.id, room.id,
                                  exclude_slot_id=existing.id if existing else None, batch=batch)
    if clashes:
        raise LookupFailed(' '.join(c['message'] for c in clashes))
    if existing:
        action, diff = _apply_changes(existing, {'faculty': faculty, 'room': room, 'end_time': end}, ctx.policy)
        if action == 'UPDATE':
            ensure_teaching_assignment(existing)
        return action, diff, notes
    slot = TimetableSlot.objects.create(
        institution=ctx.institution, academic_year=year, division=division, subject=subject, faculty=faculty, room=room,
        day_of_week=day, start_time=start, end_time=end, session_type='LAB' if is_lab else 'THEORY', batch=batch)
    ensure_teaching_assignment(slot)
    return 'NEW', {}, notes


HANDLERS = {
    'DEPARTMENTS': (_department, ('code',)),
    'DIVISIONS': (_division, ('department', 'semester', 'name', 'academic_year', 'program')),
    'SUBJECTS': (_subject, ('code', 'department', 'semester', 'program')),
    'FACULTY': (_faculty, ('email',)),
    'TIMETABLE': (_timetable, None),
}


class _Context:
    def __init__(self, dataset_type, institution, policy):
        self.institution, self.policy = institution, policy
        if dataset_type == 'TIMETABLE':
            self.divisions = DivisionFinder(institution)
            slots = TimeSlotDefinition.objects.filter(institution=institution, is_active=True, is_break=False)
            self.periods = {s.slot_number: (s.start_time, s.end_time) for s in slots.filter(semester__isnull=True)} or {
                s.slot_number: (s.start_time, s.end_time) for s in slots}


def import_rows(dataset_type, rows, policy, institution):
    """Applies rows in the caller's transaction. A bad row is undone on its own and reported; the others stand."""
    if institution is None:
        raise ValueError('Choose the college these records belong to before importing.')
    handler, key_fields = HANDLERS[dataset_type]
    ctx = _Context(dataset_type, institution, policy)
    seen, results = set(), []
    for row in rows:
        key = tuple((row.get(f) or '').upper() for f in key_fields) if key_fields else None
        if key and any(key) and key in seen:
            results.append(('ERROR', {}, [], ['This row repeats an earlier row in the file.']))
            continue
        seen.add(key)
        try:
            with transaction.atomic():
                action, diff, notes = handler(ctx, row)
                if action == 'SKIPPED':
                    raise _RowDone('SKIPPED')
            results.append((action, diff, notes, []))
        except _RowDone as done:
            results.append((done.action, {}, [], done.errors))
        except LookupFailed as problem:
            results.append(('ERROR', {}, [], [str(problem)]))
        except IntegrityError:
            results.append(('ERROR', {}, [], ['Clashes with an existing record (same code, name or time).']))
    return results


def preview_rows(dataset_type, rows, policy, institution):
    results = []
    try:
        with transaction.atomic():
            results = import_rows(dataset_type, rows, policy, institution)
            raise _Undo
    except _Undo:
        return results
