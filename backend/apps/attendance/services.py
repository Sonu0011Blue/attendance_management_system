from typing import Dict, Any, List, Optional
from django.conf import settings
from django.utils import timezone
from django.db import transaction
from django.db.models import Count, Q
from django.core.cache import cache
from django.db.models.signals import post_save, post_delete
from django.dispatch import receiver
from apps.timetable.models import LectureSession
from apps.students.models import Student
from .models import AttendanceSessionState, AttendanceRecord

class SessionFinalizedError(ValueError):
    """Raised when any role attempts direct write/init/sync on a FINALIZED session."""
    pass


def get_student_cache_version(student_id: int) -> Optional[int]:
    try:
        return cache.get(f"ams:stu_ver:{student_id}") or 1
    except Exception:
        return None

def invalidate_student_attendance_cache(student_id: int) -> None:
    """Invalidates all cached statutory calculations for a student."""
    try:
        cache.incr(f"ams:stu_ver:{student_id}")
    except (ValueError, Exception):
        try:
            cache.set(f"ams:stu_ver:{student_id}", 2, timeout=86400 * 30)
        except Exception:
            pass

def invalidate_student_attendance_caches(student_ids) -> None:
    """Same as above for many students, in one read and one write."""
    keys = [f"ams:stu_ver:{student_id}" for student_id in student_ids]
    try:
        versions = cache.get_many(keys)
        cache.set_many({key: versions.get(key, 1) + 1 for key in keys}, timeout=86400 * 30)
    except Exception:
        pass

def get_division_cache_version(division_id: Optional[int]) -> Optional[int]:
    if not division_id:
        return 1
    try:
        return cache.get(f"ams:div_ver:{division_id}") or 1
    except Exception:
        return None

def invalidate_division_attendance_cache(division_id: Optional[int]) -> None:
    """Invalidates calculation cache across all students in a division when session counts change."""
    if not division_id:
        return
    try:
        cache.incr(f"ams:div_ver:{division_id}")
    except (ValueError, Exception):
        try:
            cache.set(f"ams:div_ver:{division_id}", 2, timeout=86400 * 30)
        except Exception:
            pass

@receiver(post_save, sender=AttendanceRecord)
@receiver(post_delete, sender=AttendanceRecord)
def _on_attendance_record_changed(sender, instance, **kwargs):
    if instance.student_id:
        invalidate_student_attendance_cache(instance.student_id)

@receiver(post_save, sender=LectureSession)
@receiver(post_delete, sender=LectureSession)
def _on_lecture_session_changed(sender, instance, **kwargs):
    if instance.division_id:
        invalidate_division_attendance_cache(instance.division_id)

def record_roster_attendance(
    session: LectureSession,
    records_data: List[Dict[str, Any]],
    user,
    mode: str = 'MODE_1_ALL_PRESENT',
    finalize: bool = False,
    client_ip: str = ""
) -> Dict[str, Any]:
    """
    Submits attendance records for a session and manages session state.
    Enforces the Conservative Auto-Finalization Rule:
    NEVER GUESS UNMARKED STUDENTS. If unmarked students exist on finalize, flag as INCOMPLETE_RECORDS.
    """
    if session.is_cancelled:
        raise ValueError("Cannot record attendance for a cancelled lecture session.")

    # All active enrolled students in division (scoped to batch for practical/lab sessions)
    students_qs = Student.objects.filter(division=session.division, status='ACTIVE')
    if getattr(session, 'batch', None) and session.batch.strip():
        students_qs = students_qs.filter(batch=session.batch.strip())
    active_students = list(students_qs)
    active_student_ids = {s.id for s in active_students}

    with transaction.atomic():
        state, _ = AttendanceSessionState.objects.get_or_create(session=session)
        state = AttendanceSessionState.objects.select_for_update().get(pk=state.pk)

        if state.status == 'FINALIZED':
            raise SessionFinalizedError("Session is already finalized. Further edits require formal correction requests.")

        prev_state_status = state.status
        state.mode = mode

        existing_map = {
            r.student_id: r.status
            for r in AttendanceRecord.objects.filter(session=session)
        }
        changed_records = []

        # Record / upsert attendance marks
        statuses: Dict[int, str] = {}
        seen_payload_ids = set()
        for item in records_data:
            s_id = item.get('student_id')
            if not isinstance(s_id, int) or s_id <= 0:
                raise ValueError(f"Invalid student ID: {s_id}. Must be an authoritative positive integer database ID.")

            if s_id in seen_payload_ids:
                raise ValueError(f"Duplicate student ID {s_id} detected in submission payload.")
            seen_payload_ids.add(s_id)

            if s_id not in active_student_ids:
                raise ValueError(
                    f"Student ID {s_id} is not an active student enrolled in division '{session.division.name}'. "
                    f"Cross-division or un-enrolled attendance marking is strictly rejected."
                )

            raw_status = item.get('status')
            status_val = str(raw_status).strip().upper() if raw_status is not None else ''
            if status_val not in ('PRESENT', 'ABSENT'):
                raise ValueError(f"Invalid attendance status '{raw_status}' for student {s_id}. Must be PRESENT or ABSENT.")

            prev_status = existing_map.get(s_id)
            if prev_status != status_val:
                changed_records.append({
                    'student_id': s_id,
                    'old_status': prev_status,
                    'new_status': status_val,
                })

            statuses[s_id] = status_val

        # The locked state row above keeps other submissions for this session out until this commits.
        now = timezone.now()
        for status_val in ('PRESENT', 'ABSENT'):
            ids = [s_id for s_id, value in statuses.items() if value == status_val and s_id in existing_map]
            if ids:
                AttendanceRecord.objects.filter(session=session, student_id__in=ids).update(
                    status=status_val, marked_by=user, updated_at=now)
        AttendanceRecord.objects.bulk_create([
            AttendanceRecord(session=session, student_id=s_id, status=status_val, marked_by=user)
            for s_id, status_val in statuses.items() if s_id not in existing_map
        ])

        # Check total recorded records for this session
        total_recorded = AttendanceRecord.objects.filter(session=session).count()
        unmarked_count = len(active_student_ids) - total_recorded

        if finalize:
            if unmarked_count > 0:
                # Conservative rule: Do NOT guess unrecorded students!
                state.status = 'INCOMPLETE_RECORDS'
                state.save(update_fields=['status', 'mode', 'updated_at'])
                return {
                    'success': False,
                    'code': 'INCOMPLETE_RECORDS',
                    'message': f"Cannot finalize session: {unmarked_count} student(s) remain unmarked. System will not guess attendance.",
                    'unmarked_count': unmarked_count,
                    'recorded_count': total_recorded
                }
            else:
                state.status = 'FINALIZED'
                state.finalized_by = user
                state.finalized_at = timezone.now()
                state.save()

                # Mark session conducted
                session.status = 'CONDUCTED'
                session.save(update_fields=['status', 'updated_at'])

                # Log immutable audit entry for primary attendance finalization (NEW-03 / R2.3)
                from apps.audit.services import log_audit_entry
                log_audit_entry(
                    actor=user,
                    action_type='SESSION_FINALIZATION',
                    entity_name='AttendanceSessionState',
                    entity_id=session.id,
                    old_values={'status': prev_state_status},
                    new_values={'status': 'FINALIZED', 'total_marked': total_recorded, 'mode': mode, 'changed_records': changed_records},
                    reason=f"Primary roster attendance finalized for session {session.id}",
                    client_ip=client_ip
                )

                # Evaluate threshold warnings after the transaction safely commits
                from apps.notifications.services import evaluate_threshold_for_division
                div_ref = session.division
                sub_ref = session.subject
                transaction.on_commit(lambda: evaluate_threshold_for_division(div_ref, sub_ref))
        else:
            state.status = 'DRAFT'
            state.save(update_fields=['status', 'mode', 'updated_at'])

            from apps.audit.services import log_audit_entry
            log_audit_entry(
                actor=user,
                action_type='SESSION_DRAFT_SAVE',
                entity_name='AttendanceSessionState',
                entity_id=session.id,
                old_values={'status': prev_state_status},
                new_values={'status': 'DRAFT', 'total_marked': total_recorded, 'mode': mode, 'changed_records': changed_records},
                reason=f"Primary roster attendance saved as draft for session {session.id}",
                client_ip=client_ip
            )

    # Invalidate calculation cache for updated students
    invalidate_student_attendance_caches(statuses)

    return {
        'success': True,
        'state': state.status,
        'total_marked': total_recorded,
        'unmarked_count': max(0, unmarked_count)
    }

def initialize_session_attendance(
    session: LectureSession,
    user,
    mode: Optional[str] = None
) -> Dict[str, Any]:
    """
    Idempotently initializes default attendance records for a new lecture session
    based on the institution's configured default attendance policy (RULE-ATT-001).

    Invariants & Safety Rules:
    1. If session is cancelled, rejects with ValueError.
    2. If session is already finalized, rejects with ValueError for faculty.
    3. Uses transaction.atomic and select_for_update to guard against concurrent initialization.
    4. Idempotent: If records already exist for a student, they are strictly preserved (never overwriting an existing Absent or Present mark).
    5. Only enrolls active students in the session's division (scoped to batch if laboratory/practical).
    6. Policy: Checks institution default_attendance_status ('PRESENT', 'ABSENT', 'UNMARKED').
       - 'PRESENT': Enrolls all unrecorded students as PRESENT (Mode 1).
       - 'ABSENT': Enrolls all unrecorded students as ABSENT (Mode 2).
       - 'UNMARKED': Leaves unrecorded students without records so faculty must mark explicitly.
    7. Returns statistics: total_enrolled, initialized_count, existing_count, policy.
    """
    if session.is_cancelled:
        raise ValueError("Cannot initialize attendance for a cancelled lecture session.")

    with transaction.atomic():
        state, _ = AttendanceSessionState.objects.get_or_create(session=session)
        state = AttendanceSessionState.objects.select_for_update().get(pk=state.pk)
        if state.status == 'FINALIZED':
            raise SessionFinalizedError("Session is already finalized. Cannot reinitialize finalized attendance.")

    students_qs = Student.objects.filter(division=session.division, status='ACTIVE')
    if getattr(session, 'batch', None) and session.batch.strip():
        students_qs = students_qs.filter(batch=session.batch.strip())
    active_students = list(students_qs.order_by('roll_number'))

    # Resolve institution default attendance policy
    inst = None
    if getattr(session, 'institution_id', None):
        from apps.institutions.models import Institution
        inst = Institution.objects.filter(id=session.institution_id).first()
    if not inst and hasattr(session, 'division') and hasattr(session.division, 'department'):
        dept = session.division.department
        if getattr(dept, 'institution_id', None):
            from apps.institutions.models import Institution
            inst = Institution.objects.filter(id=dept.institution_id).first()
    if not inst:
        from apps.institutions.models import Institution
        inst = Institution.objects.first()

    default_policy = getattr(inst, 'default_attendance_status', 'PRESENT') if inst else 'PRESENT'

    if mode == 'MODE_2_ALL_ABSENT' or (not mode and default_policy == 'ABSENT'):
        initial_status = 'ABSENT'
        mode = 'MODE_2_ALL_ABSENT'
    elif (not mode and default_policy == 'UNMARKED') or mode == 'UNMARKED':
        initial_status = None
        mode = 'MODE_1_ALL_PRESENT'
    else:
        initial_status = 'PRESENT'
        mode = 'MODE_1_ALL_PRESENT'

    with transaction.atomic():
        state = AttendanceSessionState.objects.select_for_update().get(id=state.id)
        if state.status == 'FINALIZED' and getattr(user, 'role', '') == 'FACULTY':
            raise ValueError("Session is already finalized. Cannot reinitialize finalized attendance.")

        existing_records = {
            r.student_id: r
            for r in AttendanceRecord.objects.select_for_update().filter(session=session)
        }

        created_count = 0
        new_records = []
        if initial_status is not None:
            for s in active_students:
                if s.id not in existing_records:
                    new_records.append(
                        AttendanceRecord(
                            session=session,
                            student=s,
                            status=initial_status,
                            marked_by=user
                        )
                    )
                    created_count += 1

            if new_records:
                AttendanceRecord.objects.bulk_create(new_records)

        state.mode = mode
        state.save(update_fields=['mode', 'updated_at'])

        return {
            'success': True,
            'session_id': session.id,
            'total_enrolled': len(active_students),
            'initialized_count': created_count,
            'existing_count': len(existing_records),
            'is_new': len(existing_records) == 0,
            'policy': default_policy,
            'initial_status': initial_status,
        }

def calculate_student_attendance(student: Student, subject_id: Optional[int] = None, use_cache: bool = True, threshold: Optional[float] = None) -> Dict[str, Any]:
    """
    Server-authoritative attendance percentage calculation.
    Statutory rule: overall attendance >= statutory threshold is compliant; < threshold is deficient (RULE-ATT-001).
    Threshold defaults dynamically to student's institution statutory_attendance_threshold or 75.00%.
    Cancelled sessions are excluded from both numerator and denominator.

    Zero-session convention (INST-05):
    When total_conducted == 0 (e.g. semester just started or no conducted sessions exist yet),
    overall_percentage, theory_percentage, and lab_percentage return None (displayed as
    "No sessions held" in UI/reports), NEVER 100.0%, and is_deficient is False.
    """
    # Resolve statutory threshold: explicitly supplied -> student's institution -> division department institution -> settings/default 75.0
    effective_threshold: float = 75.00
    if threshold is not None:
        effective_threshold = float(threshold)
    elif getattr(student, 'institution', None) and getattr(student.institution, 'statutory_attendance_threshold', None) is not None:
        effective_threshold = float(student.institution.statutory_attendance_threshold)
    elif getattr(student, 'division', None):
        dept = getattr(getattr(student.division, 'semester', None), 'program', None)
        inst = getattr(dept, 'department', None)
        inst_obj = getattr(inst, 'institution', None) if inst else None
        if inst_obj and getattr(inst_obj, 'statutory_attendance_threshold', None) is not None:
            effective_threshold = float(inst_obj.statutory_attendance_threshold)
        else:
            effective_threshold = float(getattr(settings, 'STATUTORY_ATTENDANCE_THRESHOLD', 75.00))
    else:
        effective_threshold = float(getattr(settings, 'STATUTORY_ATTENDANCE_THRESHOLD', 75.00))

    stu_ver = get_student_cache_version(student.id)
    div_ver = get_division_cache_version(student.division_id)

    # Cache degradation guard: If version lookup failed due to cache backend error/timeout,
    # strictly bypass cache. Never fallback to legacy version 1 which could serve stale data.
    if stu_ver is None or div_ver is None:
        use_cache = False
        stu_ver = stu_ver or 1
        div_ver = div_ver or 1

    cache_key = f"ams:stu_att:{student.id}:{subject_id or 'all'}:s{stu_ver}:d{div_ver}"

    if use_cache:
        try:
            cached = cache.get(cache_key)
            if cached is not None:
                res = dict(cached)
                tot_conducted = res.get('total_conducted', 0)
                unrounded_pct = res.get('unrounded_overall', res.get('overall_percentage'))
                res['is_deficient'] = (
                    (unrounded_pct < effective_threshold)
                    if (tot_conducted > 0 and unrounded_pct is not None)
                    else False
                )
                res['statutory_threshold'] = effective_threshold
                return res
        except Exception:
            pass
    division = student.division

    # DivisionEnrollment history support (DATA-01):
    enrollments = list(student.enrollments.select_related('division').all()) if hasattr(student, 'enrollments') else []
    if enrollments:
        enrollment_q = Q()
        for enr in enrollments:
            sub_q = Q(division=enr.division, session_date__gte=enr.start_date)
            if enr.end_date:
                sub_q &= Q(session_date__lte=enr.end_date)
            enrollment_q |= sub_q

        base_sessions = LectureSession.objects.filter(
            enrollment_q,
            status='CONDUCTED'
        )
        # Ensure any recorded historical sessions outside the intervals are also preserved
        recorded_historical = LectureSession.objects.filter(
            attendance_records__student=student,
            status='CONDUCTED'
        ).exclude(id__in=base_sessions.values_list('id', flat=True))
    else:
        # Base sessions conducted for this student's current division
        if division:
            base_sessions = LectureSession.objects.filter(
                division=division,
                status='CONDUCTED'
            )
            recorded_historical = LectureSession.objects.filter(
                attendance_records__student=student,
                status='CONDUCTED'
            ).exclude(division=division)
        else:
            base_sessions = LectureSession.objects.none()
            recorded_historical = LectureSession.objects.filter(
                attendance_records__student=student,
                status='CONDUCTED'
            )

    if subject_id:
        base_sessions = base_sessions.filter(subject_id=subject_id)
        recorded_historical = recorded_historical.filter(subject_id=subject_id)

    # Theory sessions apply to current division plus recorded historical sessions from other divisions
    theory_sessions = (base_sessions.filter(session_type='THEORY') | recorded_historical.filter(session_type='THEORY')).distinct()
    theory_conducted = theory_sessions.count()

    # Lab sessions: count lab sessions matching student's batch in current division plus recorded historical lab sessions from other divisions,
    # as well as any lab sessions in the current division where the student has an explicit attendance record (e.g. prior batch enrollment)
    student_batch = getattr(student, 'batch', '') or ''
    if student_batch:
        div_lab_sessions = base_sessions.filter(session_type='LAB').filter(
            Q(batch=student_batch) | Q(batch='') | Q(attendance_records__student=student)
        )
    else:
        div_lab_sessions = base_sessions.filter(session_type='LAB')
    lab_sessions = (div_lab_sessions | recorded_historical.filter(session_type='LAB')).distinct()
    lab_conducted = lab_sessions.count()

    # Total conducted for this student is theory + their lab sessions
    applicable_sessions = (theory_sessions | lab_sessions).distinct()
    total_conducted = applicable_sessions.count()

    # Attendance records where student was present
    records_qs = AttendanceRecord.objects.filter(
        student=student,
        session__in=applicable_sessions
    )
    attended_count = records_qs.filter(status='PRESENT').count()
    theory_attended = records_qs.filter(session__session_type='THEORY', status='PRESENT').count()
    lab_attended = records_qs.filter(session__session_type='LAB', status='PRESENT').count()

    theory_percentage = round((theory_attended / theory_conducted) * 100, 2) if theory_conducted > 0 else None
    lab_percentage = round((lab_attended / lab_conducted) * 100, 2) if lab_conducted > 0 else None
    unrounded_overall = (attended_count / total_conducted) * 100.0 if total_conducted > 0 else None
    overall_percentage = round(unrounded_overall, 2) if unrounded_overall is not None else None
    is_deficient = (unrounded_overall < effective_threshold) if (total_conducted > 0 and unrounded_overall is not None) else False

    result = {
        'student_id': student.id,
        'roll_number': student.roll_number,
        'classroom_display': student.classroom_display,
        'full_name': student.full_name,
        'official_email': student.official_email,
        'total_conducted': total_conducted,
        'total_attended': attended_count,
        'total_absent': total_conducted - attended_count,
        'unrounded_overall': unrounded_overall,
        'overall_percentage': overall_percentage,
        'display_status': 'No sessions held' if total_conducted == 0 else ('DEFICIENT' if is_deficient else 'COMPLIANT'),
        'theory_conducted': theory_conducted,
        'theory_attended': theory_attended,
        'theory_percentage': theory_percentage,
        'lab_conducted': lab_conducted,
        'lab_attended': lab_attended,
        'lab_percentage': lab_percentage,
        'is_deficient': is_deficient,
        'statutory_threshold': effective_threshold
    }

    if use_cache:
        try:
            cache.set(cache_key, result, timeout=300)
        except Exception:
            pass

    return result


def iter_student_sessions(students_list, conducted_sessions_qs, extra_fields=()):
    """
    Loads attendance once for all given students. Returns (sessions, rows): `sessions` maps a session id to its fields
    (id, division_id, session_type, batch, session_date and extra_fields); `rows` yields, per student,
    (student, eligible theory session ids, eligible lab session ids, session ids attended).

    A session's eligibility never depends on the other sessions, so totals per subject, month or department can be
    summed from one call instead of repeating it on smaller querysets.
    """
    from apps.students.models import DivisionEnrollment

    student_ids = [s.id for s in students_list]

    # 1. Division enrollment intervals (mid-term joiners and transfers)
    enrollments_by_student: Dict[int, list] = {}
    for sid, div_id, start, end in DivisionEnrollment.objects.filter(student_id__in=student_ids).values_list(
        'student_id', 'division_id', 'start_date', 'end_date'
    ):
        enrollments_by_student.setdefault(sid, []).append((div_id, start, end))

    # 2. Conducted sessions
    sessions = {
        cs['id']: cs for cs in conducted_sessions_qs.order_by().values(
            'id', 'division_id', 'session_type', 'batch', 'session_date', *extra_fields)
    }
    sessions_by_div: Dict[int, list] = {}
    for cs in sessions.values():
        sessions_by_div.setdefault(cs['division_id'], []).append(cs)
    all_theory = {i for i, cs in sessions.items() if cs['session_type'] == 'THEORY'}
    all_lab = {i for i, cs in sessions.items() if cs['session_type'] == 'LAB'}

    # 3. Attendance records
    recorded: Dict[int, set] = {}
    present: Dict[int, set] = {}
    for sid, sess_id, status in AttendanceRecord.objects.filter(
        session__in=conducted_sessions_qs.order_by(),
        student_id__in=student_ids,
    ).order_by().values_list('student_id', 'session_id', 'status').iterator(chunk_size=20000):
        recorded.setdefault(sid, set()).add(sess_id)
        if status == 'PRESENT':
            present.setdefault(sid, set()).add(sess_id)

    # Classmates share the same intervals and batch, so these sets are worked out once per class.
    scheduled_cache: Dict[tuple, tuple] = {}

    def scheduled(intervals, batch):
        key = (intervals, batch)
        if key not in scheduled_cache:
            theory, lab = set(), set()
            for div_id, start, end in intervals:
                for cs in sessions_by_div.get(div_id, []):
                    if (start and cs['session_date'] < start) or (end and cs['session_date'] > end):
                        continue
                    if cs['session_type'] == 'THEORY':
                        theory.add(cs['id'])
                    elif cs['session_type'] == 'LAB':
                        cs_batch = (cs['batch'] or '').strip()
                        if not batch or not cs_batch or cs_batch == batch:
                            lab.add(cs['id'])
            scheduled_cache[key] = (theory, lab)
        return scheduled_cache[key]

    def rows():
        nothing: set = set()
        for s in students_list:
            intervals = tuple(enrollments_by_student.get(s.id) or ([(s.division_id, None, None)] if s.division_id else ()))
            theory, lab = scheduled(intervals, (getattr(s, 'batch', '') or '').strip())
            marked = recorded.get(s.id, nothing)
            yield s, theory | (marked & all_theory), lab | (marked & all_lab), present.get(s.id, nothing)

    return sessions, rows()


def calculate_bulk_student_attendance(
    students_iterable,
    conducted_sessions_qs=None,
    subject_id: Optional[int] = None,
    threshold: Optional[float] = None,
) -> Dict[int, Dict[str, Any]]:
    """
    GAP-ATT-01 / INST-05: Single authoritative set-based attendance calculation service.
    Executes in O(1) bulk queries for any number of students, matching `calculate_student_attendance`:
    - Supports DivisionEnrollment history intervals (mid-term joiners & division transfers).
    - Preserves recorded historical sessions outside current division.
    - Enforces LAB batch isolation (RULE-ATT-003).
    - Evaluates deficiency on unrounded ratio (< effective_threshold).
    - Rounds display percentages to 2 decimal places.
    - Returns None (display_status='No sessions held') when conducted == 0, NEVER 100.0%.
    """
    students_list = list(students_iterable)
    if not students_list:
        return {}

    if threshold is not None:
        effective_threshold = float(threshold)
    else:
        first_inst = getattr(students_list[0], 'institution', None)
        if first_inst and getattr(first_inst, 'statutory_attendance_threshold', None) is not None:
            effective_threshold = float(first_inst.statutory_attendance_threshold)
        else:
            effective_threshold = float(getattr(settings, 'STATUTORY_ATTENDANCE_THRESHOLD', 75.00))

    if conducted_sessions_qs is None:
        conducted_sessions_qs = LectureSession.objects.filter(status='CONDUCTED')
    if subject_id is not None:
        conducted_sessions_qs = conducted_sessions_qs.filter(subject_id=subject_id)

    _, rows = iter_student_sessions(students_list, conducted_sessions_qs)
    results: Dict[int, Dict[str, Any]] = {}
    for s, theory_ids, lab_ids, present_ids in rows:
        eligible_ids = theory_ids | lab_ids
        theory_conducted = len(theory_ids)
        lab_conducted = len(lab_ids)
        cond = len(eligible_ids)

        theory_attended = len(present_ids & theory_ids)
        lab_attended = len(present_ids & lab_ids)
        att = len(present_ids & eligible_ids)

        theory_pct = round((theory_attended / theory_conducted) * 100.0, 2) if theory_conducted > 0 else None
        lab_pct = round((lab_attended / lab_conducted) * 100.0, 2) if lab_conducted > 0 else None

        if cond == 0:
            unrounded = None
            pct = None
            is_deficient = False
            display_status = 'No sessions held'
        else:
            unrounded = (att / cond) * 100.0
            pct = round(unrounded, 2)
            is_deficient = unrounded < effective_threshold
            display_status = 'DEFICIENT' if is_deficient else 'COMPLIANT'

        results[s.id] = {
            'student_id': s.id,
            'attended': att,
            'conducted': cond,
            'total_attended': att,
            'total_conducted': cond,
            'total_absent': cond - att,
            'unrounded': unrounded,
            'unrounded_overall': unrounded,
            'percentage': pct,
            'overall_percentage': pct,
            'theory_conducted': theory_conducted,
            'theory_attended': theory_attended,
            'theory_percentage': theory_pct,
            'lab_conducted': lab_conducted,
            'lab_attended': lab_attended,
            'lab_percentage': lab_pct,
            'is_deficient': is_deficient,
            'display_status': display_status,
            'statutory_threshold': effective_threshold,
        }

    return results
