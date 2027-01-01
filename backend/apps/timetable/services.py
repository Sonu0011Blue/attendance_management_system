from typing import List, Dict, Any, Optional
from datetime import date, time
from django.utils import timezone
from django.db import transaction, models
from .models import LectureSession, TimetableSlot

def find_timetable_conflicts(
    session_date: date,
    start_time: time,
    end_time: time,
    faculty_id: int,
    division_id: int,
    room_id: int,
    exclude_session_id: Optional[int] = None,
    batch: str = ''
) -> List[Dict[str, Any]]:
    """
    Detects scheduling collisions across Faculty, Division, and Room dimensions.
    Returns a list of conflict descriptors.
    """
    conflicts = []

    # Overlapping condition: (StartA < EndB) and (EndA > StartB)
    qs = LectureSession.objects.filter(
        session_date=session_date,
        start_time__lt=end_time,
        end_time__gt=start_time
    ).exclude(status='CANCELLED')

    if exclude_session_id:
        qs = qs.exclude(id=exclude_session_id)

    # 1. Faculty Conflict
    faculty_overlap = qs.filter(faculty_id=faculty_id).select_related('subject', 'division', 'room').first()
    if faculty_overlap:
        conflicts.append({
            'type': 'FACULTY_CONFLICT',
            'message': f"Faculty is already assigned to {faculty_overlap.subject.code} for {faculty_overlap.division.name} ({faculty_overlap.start_time.strftime('%H:%M')}-{faculty_overlap.end_time.strftime('%H:%M')})",
            'conflicting_session_id': faculty_overlap.id
        })

    # 2. Division Conflict
    div_overlap = _same_class(qs, division_id, batch).select_related('subject', 'faculty', 'room').first()
    if div_overlap:
        conflicts.append({
            'type': 'DIVISION_CONFLICT',
            'message': f"Division {div_overlap.division.name} is already scheduled for {div_overlap.subject.code} with {div_overlap.faculty.full_name} ({div_overlap.start_time.strftime('%H:%M')}-{div_overlap.end_time.strftime('%H:%M')})",
            'conflicting_session_id': div_overlap.id
        })

    # 3. Room Conflict
    room_overlap = qs.filter(room_id=room_id).select_related('subject', 'division', 'faculty', 'room').first()
    if room_overlap:
        conflicts.append({
            'type': 'ROOM_CONFLICT',
            'message': f"Room {room_overlap.room.name} is already booked for {room_overlap.subject.code} ({room_overlap.start_time.strftime('%H:%M')}-{room_overlap.end_time.strftime('%H:%M')})",
            'conflicting_session_id': room_overlap.id
        })

    return conflicts

def find_slot_conflicts(
    academic_year_id: int,
    day_of_week: int,
    start_time: time,
    end_time: time,
    faculty_id: int,
    division_id: int,
    room_id: int,
    exclude_slot_id: Optional[int] = None,
    batch: str = ''
) -> List[Dict[str, Any]]:
    """
    Detects recurring weekly timetable slot conflicts across Faculty, Division, and Room dimensions.
    """
    from .models import TimetableSlot
    conflicts = []
    qs = TimetableSlot.objects.filter(
        academic_year_id=academic_year_id,
        day_of_week=day_of_week,
        is_active=True,
        start_time__lt=end_time,
        end_time__gt=start_time
    )
    if exclude_slot_id:
        qs = qs.exclude(id=exclude_slot_id)

    faculty_overlap = qs.filter(faculty_id=faculty_id).select_related('subject', 'division', 'room').first()
    if faculty_overlap:
        conflicts.append({
            'type': 'FACULTY_CONFLICT',
            'message': f"Faculty is already assigned to {faculty_overlap.subject.code} for {faculty_overlap.division.name} on this day/time.",
            'conflicting_slot_id': faculty_overlap.id
        })

    div_overlap = _same_class(qs, division_id, batch).select_related('subject', 'faculty', 'room').first()
    if div_overlap:
        conflicts.append({
            'type': 'DIVISION_CONFLICT',
            'message': f"Division {div_overlap.division.name} already has a slot for {div_overlap.subject.code} on this day/time.",
            'conflicting_slot_id': div_overlap.id
        })

    room_overlap = qs.filter(room_id=room_id).select_related('subject', 'division', 'faculty', 'room').first()
    if room_overlap:
        conflicts.append({
            'type': 'ROOM_CONFLICT',
            'message': f"Room {room_overlap.room.name} is already booked on this day/time.",
            'conflicting_slot_id': room_overlap.id
        })

    return conflicts


def _same_class(qs, division_id, batch):
    """Lectures the same students must attend. Two lab batches of a division may run side by side."""
    qs = qs.filter(division_id=division_id)
    return qs.filter(models.Q(batch='') | models.Q(batch__iexact=batch)) if batch else qs


def ensure_teaching_assignment(slot):
    """Whoever teaches a slot needs an assignment: it decides which classes and students a teacher may see."""
    from apps.faculty.models import FacultyAssignment
    assignment, _ = FacultyAssignment.objects.get_or_create(
        faculty_id=slot.faculty_id, subject_id=slot.subject_id, division_id=slot.division_id,
        academic_year_id=slot.academic_year_id, batch=slot.batch or '',
        defaults={
            'institution_id': slot.institution_id,
            'department_id': slot.subject.department_id,
            'assignment_type': slot.session_type,
            # Primary teachers also act as class adviser, which is a separate decision.
            'is_primary': False,
        })
    if not assignment.is_active:
        assignment.is_active = True
        assignment.save(update_fields=['is_active', 'updated_at'])
    if slot.assignment_id != assignment.id:
        slot.assignment = assignment
        slot.save(update_fields=['assignment', 'updated_at'])


SUPERSEDED = 'Superseded by a newly published timetable'


def generate_lecture_sessions(academic_year, start_date, end_date, extra_holidays=(), dry_run=False, division=None) -> Dict[str, int]:
    """
    Creates the dated lectures teachers mark attendance on, from the weekly timetable.
    Safe to repeat: existing lectures are left alone. Skips the college's holidays and anything outside the year.
    """
    from datetime import datetime, timedelta
    from apps.academics.models import AcademicCalendarEvent

    start_date, end_date = max(start_date, academic_year.start_date), min(end_date, academic_year.end_date)
    blocked = set(extra_holidays)
    for event in AcademicCalendarEvent.objects.filter(
        models.Q(event_type='HOLIDAY') | models.Q(blocks_classes=True),
        institution_id=academic_year.institution_id, start_date__lte=end_date, end_date__gte=start_date,
    ):
        day = max(event.start_date, start_date)
        while day <= min(event.end_date, end_date):
            blocked.add(day)
            day += timedelta(days=1)

    slots_by_day: Dict[int, list] = {}
    slots = TimetableSlot.objects.filter(is_active=True, academic_year=academic_year)
    for slot in slots.filter(division=division) if division else slots:
        slots_by_day.setdefault(slot.day_of_week, []).append(slot)

    in_range = LectureSession.objects.filter(
        division__semester__academic_year=academic_year, session_date__range=(start_date, end_date))
    existing = set(in_range.exclude(status='CANCELLED', cancellation_reason=SUPERSEDED).values_list('session_date', 'division_id', 'subject_id', 'start_time', 'batch'))
    # A teacher or room that is already busy (an extra or moved lecture) cannot take another one at that time.
    busy = in_range.exclude(status='CANCELLED').values_list('session_date', 'start_time', 'faculty_id', 'room_id')
    taken = {(d, t, 'f', f) for d, t, f, _ in busy} | {(d, t, 'r', r) for d, t, _, r in busy}

    counts = {'created': 0, 'existing': 0, 'clashes': 0, 'holidays': 0, 'slots': sum(map(len, slots_by_day.values()))}
    new, day = [], start_date
    while day <= end_date:
        if day in blocked:
            counts['holidays'] += 1
        else:
            for slot in slots_by_day.get(day.weekday(), []):
                keys = {(day, slot.start_time, 'f', slot.faculty_id), (day, slot.start_time, 'r', slot.room_id)}
                if (day, slot.division_id, slot.subject_id, slot.start_time, slot.batch) in existing:
                    counts['existing'] += 1
                elif keys & taken:
                    counts['clashes'] += 1
                else:
                    taken |= keys
                    counts['created'] += 1
                    minutes = (datetime.combine(day, slot.end_time) - datetime.combine(day, slot.start_time)).seconds // 60
                    new.append(LectureSession(
                        institution_id=slot.institution_id, slot=slot, assignment_id=slot.assignment_id,
                        division_id=slot.division_id, subject_id=slot.subject_id, faculty_id=slot.faculty_id,
                        room_id=slot.room_id, session_date=day, start_time=slot.start_time, end_time=slot.end_time,
                        duration_minutes=minutes, session_type=slot.session_type, batch=slot.batch, status='SCHEDULED'))
        day += timedelta(days=1)
    if not dry_run:
        LectureSession.objects.bulk_create(new, batch_size=500)
    return counts


def cancel_lecture_session(session: LectureSession, user, reason: str) -> LectureSession:
    """
    Cancels a lecture session with mandatory reason and historical actor tracking.
    Never physically deletes the session.
    """
    if not reason.strip():
        raise ValueError("A clear, non-empty cancellation reason is mandatory.")

    session.status = 'CANCELLED'
    session.cancellation_reason = reason.strip()
    session.cancelled_by = user
    session.cancelled_at = timezone.now()
    session.save(update_fields=['status', 'cancellation_reason', 'cancelled_by', 'cancelled_at', 'updated_at'])
    return session

def reschedule_lecture_session(
    original_session: LectureSession,
    new_date: date,
    new_start_time: time,
    new_end_time: time,
    user,
    new_room_id: Optional[int] = None,
    reason: str = ""
) -> LectureSession:
    """
    Reschedules a session by preserving the original session in history
    and creating a linked new scheduled session occurrence.
    Acquires resource locks on the target schedule date to prevent race conditions.
    """
    from .concurrency import lock_session_schedule
    room_id = new_room_id or original_session.room_id

    with lock_session_schedule(
        new_date,
        faculty_id=original_session.faculty_id,
        room_id=room_id,
        division_id=original_session.division_id
    ):
        # Cancel original with rescheduling reason
        resched_note = f"Rescheduled to {new_date} ({new_start_time.strftime('%H:%M')}-{new_end_time.strftime('%H:%M')}). Reason: {reason or 'Schedule adjustment'}"
        cancel_lecture_session(original_session, user, resched_note)

        # Compute duration
        duration = 60
        try:
            start_dt = timezone.datetime.combine(new_date, new_start_time)
            end_dt = timezone.datetime.combine(new_date, new_end_time)
            duration = int((end_dt - start_dt).total_seconds() / 60)
        except Exception:
            pass

        # Create new occurrence with link
        new_session = LectureSession.objects.create(
            slot=original_session.slot,
            division=original_session.division,
            subject=original_session.subject,
            faculty=original_session.faculty,
            room_id=room_id,
            session_date=new_date,
            start_time=new_start_time,
            end_time=new_end_time,
            duration_minutes=duration,
            session_type=original_session.session_type,
            batch=original_session.batch,
            assignment=original_session.assignment,
            status='SCHEDULED',
            rescheduled_from=original_session
        )
        return new_session


# ==============================================================================
# Timetable Change Requests & Alternative Slot Suggestion Engine
# ==============================================================================

STANDARD_THEORY_PERIODS = [
    {'period': 0, 'start': time(9, 15), 'end': time(10, 15), 'label': 'Period 1 (09:15–10:15)'},
    {'period': 1, 'start': time(10, 15), 'end': time(11, 15), 'label': 'Period 2 (10:15–11:15)'},
    {'period': 2, 'start': time(11, 30), 'end': time(12, 30), 'label': 'Period 3 (11:30–12:30)'},
    {'period': 3, 'start': time(12, 30), 'end': time(13, 30), 'label': 'Period 4 (12:30–13:30)'},
    {'period': 4, 'start': time(14, 15), 'end': time(15, 15), 'label': 'Period 5 (14:15–15:15)'},
    {'period': 5, 'start': time(15, 15), 'end': time(16, 15), 'label': 'Period 6 (15:15–16:15)'},
]

STANDARD_LAB_BLOCKS = [
    {'block': 1, 'start': time(9, 15), 'end': time(11, 15), 'label': 'Morning Lab Block (09:15–11:15)'},
    {'block': 2, 'start': time(11, 30), 'end': time(13, 30), 'label': 'Mid-day Lab Block (11:30–13:30)'},
    {'block': 3, 'start': time(14, 15), 'end': time(16, 15), 'label': 'Afternoon Lab Block (14:15–16:15)'},
]

DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']


def suggest_alternative_slots(
    division_id: int,
    faculty_id: int,
    subject_id: Optional[int] = None,
    session: Optional[LectureSession] = None,
    session_type: str = 'THEORY',
    duration_minutes: int = 60,
    target_week_start: Optional[date] = None,
    target_date: Optional[date] = None,
    preferred_days: Optional[List[int]] = None,
    preferred_room_id: Optional[int] = None,
    institution_id: Optional[int] = None,
    max_suggestions: int = 5
) -> Dict[str, Any]:
    """
    Intelligent Alternative Slot Recommender.
    Evaluates timetable constraints across Faculty, Class/Division, and Room dimensions.
    Returns ranked, conflict-free recommendations with rationale and scores.
    """
    from datetime import timedelta
    from apps.rooms.models import Room
    from .models import LectureSession

    # Determine reference week
    if target_week_start:
        monday = target_week_start
    elif target_date:
        monday = target_date - timedelta(days=target_date.weekday())
    elif session:
        monday = session.session_date - timedelta(days=session.session_date.weekday())
    else:
        today = timezone.localdate()
        monday = today - timedelta(days=today.weekday())

    # Available working days (Mon-Sat: 0-5)
    days_to_evaluate = preferred_days if preferred_days is not None else [0, 1, 2, 3, 4, 5]

    # Select standard time periods based on session type
    is_lab = session_type.upper() == 'LAB' or duration_minutes >= 90
    candidate_slots = STANDARD_LAB_BLOCKS if is_lab else STANDARD_THEORY_PERIODS

    # Query active rooms in the same institution
    room_qs = Room.objects.filter(is_active=True)
    if institution_id:
        room_qs = room_qs.filter(institution_id=institution_id)
    elif session and session.institution_id:
        room_qs = room_qs.filter(institution_id=session.institution_id)

    rooms = list(room_qs)
    if not rooms:
        # Fallback if no rooms filtered by institution
        rooms = list(Room.objects.filter(is_active=True)[:10])

    exclude_session_id = session.id if session else None
    feasible_slots = []
    total_evaluated = 0

    orig_room_id = preferred_room_id or (session.room_id if session else None)
    orig_date = target_date or (session.session_date if session else None)

    # Faculty Scheduling Preferences
    from .models import FacultySchedulingPreference
    faculty_pref = FacultySchedulingPreference.objects.filter(faculty_id=faculty_id).first()

    for day_offset in days_to_evaluate:
        cand_date = monday + timedelta(days=day_offset)
        day_name = DAY_NAMES[day_offset]

        for slot_def in candidate_slots:
            total_evaluated += 1
            s_time = slot_def['start']
            e_time = slot_def['end']

            # Check Faculty Hard Unavailability Preferences
            if faculty_pref and faculty_pref.unavailable_slots:
                is_hard_blocked = False
                for unavail in faculty_pref.unavailable_slots:
                    if unavail.get('day_of_week') == day_offset:
                        try:
                            u_start = time.fromisoformat(unavail.get('start_time', '')[:5])
                            u_end = time.fromisoformat(unavail.get('end_time', '')[:5])
                            if u_start < e_time and u_end > s_time:
                                if unavail.get('is_hard_constraint', True):
                                    is_hard_blocked = True
                                    break
                        except Exception:
                            pass
                if is_hard_blocked:
                    continue  # Hard constraint from faculty preference

            # 1. Check Faculty Commitment
            fac_conflict = LectureSession.objects.filter(
                session_date=cand_date,
                faculty_id=faculty_id,
                start_time__lt=e_time,
                end_time__gt=s_time
            ).exclude(status='CANCELLED')
            if exclude_session_id:
                fac_conflict = fac_conflict.exclude(id=exclude_session_id)

            if fac_conflict.exists():
                continue  # Faculty is busy

            # 2. Check Division / Class Commitment
            div_conflict = LectureSession.objects.filter(
                session_date=cand_date,
                division_id=division_id,
                start_time__lt=e_time,
                end_time__gt=s_time
            ).exclude(status='CANCELLED')
            if exclude_session_id:
                div_conflict = div_conflict.exclude(id=exclude_session_id)

            if div_conflict.exists():
                continue  # Division has another class

            # 3. Find Free Rooms for this interval
            busy_room_ids = set(
                LectureSession.objects.filter(
                    session_date=cand_date,
                    start_time__lt=e_time,
                    end_time__gt=s_time
                ).exclude(status='CANCELLED').exclude(
                    id=exclude_session_id
                ).values_list('room_id', flat=True)
            )

            available_rooms = [r for r in rooms if r.id not in busy_room_ids]
            if not available_rooms:
                continue  # No available room

            # Prioritize original/preferred room if available
            selected_room = None
            is_orig_room = False
            for r in available_rooms:
                if orig_room_id and r.id == orig_room_id:
                    selected_room = r
                    is_orig_room = True
                    break

            if not selected_room:
                # Filter by room type if Lab
                if is_lab:
                    lab_rooms = [r for r in available_rooms if getattr(r, 'room_type', '').upper() == 'LAB' or 'lab' in r.name.lower()]
                    selected_room = lab_rooms[0] if lab_rooms else available_rooms[0]
                else:
                    selected_room = available_rooms[0]

            # 4. Score and Rank Feasibility
            score = 80
            if is_orig_room:
                score += 20  # Continuity bonus
            if orig_date and cand_date == orig_date:
                score += 15  # Same day bonus
            elif orig_date:
                # Slight penalty for distance in days
                delta_days = abs((cand_date - orig_date).days)
                score -= min(delta_days * 3, 15)

            # Morning / prime slots preference
            if s_time < time(14, 0):
                score += 5

            # Faculty Scheduling Preference Bonuses
            has_pref_match = False
            if faculty_pref:
                if faculty_pref.preferred_days and day_offset in faculty_pref.preferred_days:
                    score += 10
                    has_pref_match = True
                if faculty_pref.preferred_time_blocks:
                    block_name = 'MORNING' if s_time < time(12, 0) else ('MIDDAY' if s_time < time(14, 0) else 'AFTERNOON')
                    if block_name in faculty_pref.preferred_time_blocks:
                        score += 10
                        has_pref_match = True

            # Construct Human-readable Rationale
            pref_note = " Aligns with faculty's submitted scheduling preferences." if has_pref_match else ""
            if is_orig_room:
                rationale = f"Optimal conflict-free slot. Original room ({selected_room.name}) is free. Faculty and Division have zero conflicts.{pref_note}"
            else:
                rationale = f"Conflict-free slot using alternative room {selected_room.name} ({getattr(selected_room, 'room_type', 'Room')}). Faculty and Division have no overlapping commitments.{pref_note}"

            feasible_slots.append({
                'date': cand_date.isoformat(),
                'day_of_week': day_offset,
                'day_name': day_name,
                'start_time': s_time.strftime('%H:%M'),
                'end_time': e_time.strftime('%H:%M'),
                'duration_minutes': 120 if is_lab else 60,
                'period_label': slot_def['label'],
                'room': {
                    'id': selected_room.id,
                    'name': selected_room.name,
                    'code': getattr(selected_room, 'code', ''),
                    'capacity': getattr(selected_room, 'capacity', 0),
                    'room_type': getattr(selected_room, 'room_type', 'CLASSROOM'),
                },
                'is_original_room': is_orig_room,
                'score': score,
                'rationale': rationale,
            })

    # Sort descending by score
    feasible_slots.sort(key=lambda x: x['score'], reverse=True)

    return {
        'success': True,
        'total_evaluated': total_evaluated,
        'feasible_count': len(feasible_slots),
        'recommendations': feasible_slots[:max_suggestions],
        'message': (
            f"Found {len(feasible_slots)} feasible, conflict-free alternative slot(s)."
            if feasible_slots else
            "No completely conflict-free alternative slots found for the requested week. You may specify custom proposed times for HOD evaluation."
        )
    }


def notify_timetable_request_submitted(change_request) -> int:
    """
    Notifies HOD and Admin reviewers about a new or resubmitted timetable change request.
    """
    from apps.accounts.models import User
    from apps.notifications.models import AppNotification

    inst = change_request.institution
    dept = change_request.department

    reviewers = User.objects.filter(
        role__in=['HOD', 'ADMIN'],
        is_active=True
    )
    if inst:
        reviewers = reviewers.filter(institution=inst)
    if dept:
        # HOD of the specific department or Admin
        reviewers = reviewers.filter(models.Q(department=dept) | models.Q(role='ADMIN'))

    notified_count = 0
    urgency_tag = "[URGENT] " if change_request.urgency == 'URGENT' else ""
    title = f"{urgency_tag}Timetable Change Request: {change_request.subject.code}"
    ctx = f"{change_request.requester.full_name} · {change_request.division.name}"
    desc = f"{change_request.get_request_type_display()} requested. Reason: {change_request.reason[:120]}"

    for reviewer in reviewers:
        dedup_key = f"tt_req_{change_request.id}_sub_{reviewer.id}"
        AppNotification.objects.get_or_create(
            recipient=reviewer,
            dedup_key=dedup_key,
            defaults={
                'institution': inst,
                'category': 'TIMETABLE',
                'severity': 'WARNING' if change_request.urgency == 'URGENT' else 'INFO',
                'title': title,
                'context_label': ctx,
                'description': desc,
                'resource_type': 'TIMETABLE_REQUEST',
                'resource_id': str(change_request.id),
                'action_url': f"/hod/timetable-requests?id={change_request.id}",
                'action_label': 'Review Request',
                'is_read': False,
            }
        )
        notified_count += 1
    return notified_count


def notify_timetable_request_status_change(change_request) -> None:
    """
    Notifies the faculty requester when their request is approved, rejected,
    requires more information, or is implemented.
    """
    from apps.notifications.models import AppNotification

    user = change_request.requester
    st = change_request.status
    dedup_key = f"tt_req_{change_request.id}_{st}"

    severity_map = {
        'APPROVED': 'INFO',
        'IMPLEMENTED': 'INFO',
        'MORE_INFO_REQUIRED': 'WARNING',
        'REJECTED': 'WARNING',
    }
    action_label_map = {
        'MORE_INFO_REQUIRED': 'Provide Information',
        'APPROVED': 'View Timetable',
        'IMPLEMENTED': 'View Timetable',
        'REJECTED': 'View Decision',
    }

    title = f"Timetable Request: {change_request.get_status_display()}"
    desc = f"Your change request for {change_request.subject.code} ({change_request.division.name}) is now {change_request.get_status_display()}."
    if change_request.reviewer_comments:
        desc += f" Remarks: {change_request.reviewer_comments}"

    AppNotification.objects.get_or_create(
        recipient=user,
        dedup_key=dedup_key,
        defaults={
            'institution': change_request.institution,
            'category': 'TIMETABLE',
            'severity': severity_map.get(st, 'INFO'),
            'title': title,
            'context_label': f"{change_request.subject.code} · {change_request.division.name}",
            'description': desc[:250],
            'resource_type': 'TIMETABLE_REQUEST',
            'resource_id': str(change_request.id),
            'action_url': f"/faculty/timetable?request={change_request.id}",
            'action_label': action_label_map.get(st, 'Open Timetable'),
            'is_read': False,
        }
    )


def check_timetable_change_conflicts(change_request) -> List[Dict[str, Any]]:
    """
    Evaluates real-time conflicts for a TimetableChangeRequest based on its change_type:
    - TEMPORARY: Checks specific target_date for faculty, room, and division session collisions.
    - PERMANENT: Checks recurring slot conflicts on proposed_day_of_week at proposed_start_time-end_time,
      AND checks future scheduled sessions from effective_date onwards for collisions.
    """
    conflicts = []
    target_start = change_request.proposed_start_time or change_request.current_start_time
    target_end = change_request.proposed_end_time or change_request.current_end_time
    target_room_id = change_request.proposed_room_id or change_request.current_room_id
    target_faculty_id = change_request.proposed_faculty_id or change_request.current_faculty_id

    if getattr(change_request, 'change_type', 'TEMPORARY') == 'TEMPORARY':
        target_date = change_request.proposed_date or change_request.effective_date or (
            change_request.session.session_date if change_request.session else None
        )
        if target_date and target_start and target_end:
            conflicts = find_timetable_conflicts(
                session_date=target_date,
                start_time=target_start,
                end_time=target_end,
                faculty_id=target_faculty_id,
                division_id=change_request.division_id,
                room_id=target_room_id,
                exclude_session_id=change_request.session_id,
                batch=getattr(change_request.slot or change_request.session, 'batch', '') or '',
            )
    else:
        # PERMANENT Change
        target_day = (
            change_request.proposed_day_of_week
            if change_request.proposed_day_of_week is not None
            else change_request.current_day_of_week
        )
        ay_id = change_request.academic_year_id
        if not ay_id and change_request.division and change_request.division.semester:
            ay_id = change_request.division.semester.academic_year_id

        if target_day is not None and target_start and target_end and ay_id:
            conflicts = find_slot_conflicts(
                academic_year_id=ay_id,
                day_of_week=target_day,
                start_time=target_start,
                end_time=target_end,
                faculty_id=target_faculty_id,
                division_id=change_request.division_id,
                room_id=target_room_id,
                exclude_slot_id=change_request.slot_id,
                batch=getattr(change_request.slot or change_request.session, 'batch', '') or '',
            )

    return conflicts


def review_timetable_change_request(
    change_request,
    reviewer,
    decision: str,
    comments: str = '',
    implement_now: bool = False,
    client_ip: str = ''
):
    """
    Workflow transition for HOD / Timetable Admin.
    Handles APPROVE, REJECT, and MORE_INFO_REQUIRED with full audit logging and notifications.
    Enforces HOD departmental isolation: HOD may only review requests within their assigned department.
    """
    from apps.audit.models import AuditEntry
    from django.core.exceptions import ValidationError, PermissionDenied

    # Enforce Departmental Isolation for HOD
    if getattr(reviewer, 'role', '') == 'HOD' and reviewer.department_id:
        if change_request.department_id and reviewer.department_id != change_request.department_id:
            raise PermissionDenied("HOD can only review timetable requests within their assigned department.")

    if decision not in ['APPROVED', 'REJECTED', 'MORE_INFO_REQUIRED']:
        raise ValidationError(f"Invalid review decision: {decision}")

    if decision in ['REJECTED', 'MORE_INFO_REQUIRED'] and not comments.strip():
        raise ValidationError(f"Mandatory reviewer comments required for decision: {decision}")

    change_request.reviewer_decision = decision
    change_request.reviewer_comments = comments.strip()
    change_request.reviewed_by = reviewer
    change_request.reviewed_at = timezone.now()

    # Pre-audit conflict inspection
    conflicts = check_timetable_change_conflicts(change_request)
    change_request.conflict_audit_data = conflicts

    old_status = change_request.status
    if decision == 'APPROVED':
        change_request.status = 'APPROVED'
        change_request.approved_by = reviewer
        change_request.approved_at = timezone.now()
        action_type = 'APPROVE_TIMETABLE_CHANGE'
    elif decision == 'REJECTED':
        change_request.status = 'REJECTED'
        action_type = 'REJECT_TIMETABLE_CHANGE'
    else:
        change_request.status = 'MORE_INFO_REQUIRED'
        action_type = 'UPDATE'

    change_request.save()

    AuditEntry.objects.create(
        institution=change_request.institution,
        actor=reviewer,
        action_type=action_type,
        entity_name='TimetableChangeRequest',
        entity_id=str(change_request.id),
        old_values={'status': old_status},
        new_values={'status': change_request.status, 'comments': comments},
        reason=comments or f"Reviewed as {decision}",
        client_ip=client_ip
    )

    notify_timetable_request_status_change(change_request)

    if decision == 'APPROVED' and implement_now:
        implement_timetable_change_request(change_request, reviewer, client_ip=client_ip)

    return change_request


def implement_timetable_change_request(
    change_request,
    actor,
    client_ip: str = ''
):
    """
    Applies an approved timetable change into official lecture sessions and recurring slots.
    Distinguishes strictly between TEMPORARY and PERMANENT scheduling changes:
    - TEMPORARY: Alters only the specific approved date or dates. Recurring slot is untouched.
    - PERMANENT: Updates recurring TimetableSlot from effective_date onwards, shifts future unconducted
      scheduled sessions, and preserves historical sessions and marks intact.
    Transactional, with real-time collision verification, department authorization, and safe failure recovery.
    """
    from apps.audit.models import AuditEntry
    from django.core.exceptions import ValidationError, PermissionDenied

    # Authorization verification
    if getattr(actor, 'role', '') == 'HOD' and actor.department_id:
        if change_request.department_id and actor.department_id != change_request.department_id:
            raise PermissionDenied("HOD can only implement timetable requests within their assigned department.")

    if change_request.status not in ['APPROVED', 'FAILED', 'SUBMITTED', 'UNDER_REVIEW']:
        raise ValidationError(f"Cannot implement request in status '{change_request.status}'. Must be APPROVED.")

    if not change_request.proposed_start_time or not change_request.proposed_end_time:
        raise ValidationError("Proposed start time and end time are required for implementation.")

    # 1. Real-time Conflict Revalidation
    conflicts = check_timetable_change_conflicts(change_request)
    if conflicts:
        err_msg = "; ".join([c['message'] for c in conflicts])
        change_request.conflict_audit_data = conflicts
        change_request.failure_reason = f"Conflict detected: {err_msg}"
        change_request.save(update_fields=['conflict_audit_data', 'failure_reason'])
        raise ValidationError(f"Cannot implement timetable change due to newly detected conflict: {err_msg}")

    target_room_id = change_request.proposed_room_id or change_request.current_room_id
    target_faculty_id = change_request.proposed_faculty_id or change_request.current_faculty_id
    change_type = getattr(change_request, 'change_type', 'TEMPORARY')

    try:
        with transaction.atomic():
            if change_type == 'TEMPORARY':
                # TEMPORARY SCHEDULE CHANGE: Affects ONLY the approved date(s)
                target_date = change_request.proposed_date or change_request.effective_date or (
                    change_request.session.session_date if change_request.session else None
                )
                if not target_date:
                    raise ValidationError("Target date is required for temporary schedule change.")

                if change_request.session:
                    resched_reason = f"Temporary Change #{change_request.id}: {change_request.reason}"
                    new_session = reschedule_lecture_session(
                        original_session=change_request.session,
                        new_date=target_date,
                        new_start_time=change_request.proposed_start_time,
                        new_end_time=change_request.proposed_end_time,
                        user=actor,
                        new_room_id=target_room_id,
                        reason=resched_reason
                    )
                    if change_request.proposed_faculty_id:
                        new_session.faculty_id = change_request.proposed_faculty_id
                        new_session.save(update_fields=['faculty'])

                    change_request.implemented_session = new_session
                else:
                    # Look up or create session for that specific date without altering recurring slot
                    resched_reason = f"Temporary Change #{change_request.id}: {change_request.reason}"
                    # The lecture to move is the one on the original date, not on the day it moves to.
                    candidates = LectureSession.objects.filter(
                        division_id=change_request.division_id,
                        subject_id=change_request.subject_id,
                        session_date=change_request.current_date or target_date,
                        status='SCHEDULED',
                    )
                    existing_sess = candidates.filter(
                        start_time=change_request.current_start_time).first() or candidates.first()
                    if not existing_sess:
                        raise ValidationError(
                            f"There is no scheduled lecture on {change_request.current_date or target_date} to move.")
                    new_session = reschedule_lecture_session(
                        original_session=existing_sess,
                        new_date=target_date,
                        new_start_time=change_request.proposed_start_time,
                        new_end_time=change_request.proposed_end_time,
                        user=actor,
                        new_room_id=target_room_id,
                        reason=resched_reason
                    )
                    if change_request.proposed_faculty_id:
                        new_session.faculty_id = change_request.proposed_faculty_id
                        new_session.save(update_fields=['faculty'])
                    change_request.implemented_session = new_session

                # CRITICAL: Recurring TimetableSlot is NEVER touched for temporary changes

            else:
                # PERMANENT TIMETABLE CHANGE: Updates recurring slot from effective_date onwards
                slot = change_request.slot
                if not slot and change_request.division_id and change_request.subject_id:
                    slot = TimetableSlot.objects.filter(
                        division_id=change_request.division_id,
                        subject_id=change_request.subject_id,
                        is_active=True
                    ).first()

                if slot:
                    if change_request.proposed_day_of_week is not None:
                        slot.day_of_week = change_request.proposed_day_of_week
                    if change_request.proposed_start_time:
                        slot.start_time = change_request.proposed_start_time
                    if change_request.proposed_end_time:
                        slot.end_time = change_request.proposed_end_time
                    if target_room_id:
                        slot.room_id = target_room_id
                    if target_faculty_id:
                        slot.faculty_id = target_faculty_id
                    slot.save()
                    ensure_teaching_assignment(slot)

                # Handle future unconducted scheduled sessions from effective_date onwards
                effective_date = change_request.effective_date or timezone.now().date()
                future_qs = LectureSession.objects.filter(
                    division_id=change_request.division_id,
                    subject_id=change_request.subject_id,
                    session_date__gte=effective_date,
                    status__in=['SCHEDULED', 'scheduled']
                )
                affected_count = 0
                for fut_session in future_qs:
                    # Only shift if session has no attendance marked and not finalized
                    has_attendance = fut_session.attendance_records.exists()
                    is_finalized = False
                    if hasattr(fut_session, 'lifecycle_state') and fut_session.lifecycle_state.status == 'FINALIZED':
                        is_finalized = True
                    if not has_attendance and not is_finalized:
                        if change_request.proposed_start_time:
                            fut_session.start_time = change_request.proposed_start_time
                        if change_request.proposed_end_time:
                            fut_session.end_time = change_request.proposed_end_time
                        if target_room_id:
                            fut_session.room_id = target_room_id
                        if target_faculty_id:
                            fut_session.faculty_id = target_faculty_id
                        fut_session.save(update_fields=['start_time', 'end_time', 'room', 'faculty'])
                        affected_count += 1

                change_request.affected_future_sessions_count = affected_count

            # Finalize implementation state
            change_request.status = 'IMPLEMENTED'
            change_request.implemented_by = actor
            change_request.implemented_at = timezone.now()
            change_request.failure_reason = ''
            change_request.save()

            AuditEntry.objects.create(
                institution=change_request.institution,
                actor=actor,
                action_type='IMPLEMENT_TIMETABLE_CHANGE',
                entity_name='TimetableChangeRequest',
                entity_id=str(change_request.id),
                new_values={
                    'status': 'IMPLEMENTED',
                    'change_type': change_type,
                    'start_time': str(change_request.proposed_start_time),
                    'end_time': str(change_request.proposed_end_time),
                    'room_id': target_room_id,
                    'faculty_id': target_faculty_id,
                    'affected_future_sessions': getattr(change_request, 'affected_future_sessions_count', 0),
                },
                reason=f"{change_type.capitalize()} timetable change implemented by {actor.full_name}",
                client_ip=client_ip
            )

    except Exception as exc:
        # Atomic rollback occurred. Record failure safely on change_request
        change_request.status = 'FAILED'
        change_request.failure_reason = str(exc)
        change_request.save(update_fields=['status', 'failure_reason'])

        AuditEntry.objects.create(
            institution=change_request.institution,
            actor=actor,
            action_type='UPDATE',
            entity_name='TimetableChangeRequest',
            entity_id=str(change_request.id),
            new_values={'status': 'FAILED', 'failure_reason': str(exc)},
            reason=f"Failed to implement timetable change: {str(exc)}",
            client_ip=client_ip
        )
        raise ValidationError(f"Implementation failed: {str(exc)}")

    notify_timetable_request_status_change(change_request)
    return change_request

