from typing import List, Dict, Any, Optional
from datetime import date, time, datetime, timedelta
from django.utils import timezone
from django.db import transaction
from django.db.models import Max
from django.core.exceptions import ValidationError
from django.contrib.auth import get_user_model
from apps.academics.models import AcademicCalendarEvent, Subject, Division, Semester, Department, AcademicYear
from apps.faculty.models import FacultyAssignment
from apps.students.models import Student
from apps.rooms.models import Room
from apps.rooms.services import check_room_availability, validate_proposed_rooms
from apps.audit.models import AuditEntry
from .models import (
    TimetableSlot,
    LectureSession,
    DepartmentTimetableProposal,
    TimetableProposalComment,
    FacultySchedulingPreference,
    TimetableVersion,
)

from .services import SUPERSEDED, ensure_teaching_assignment, generate_lecture_sessions

User = get_user_model()


def get_department_teaching_requirements(
    department_id: int,
    semester_id: int,
    division_id: Optional[int] = None
) -> Dict[str, Any]:
    """
    Assembles authoritative teaching requirements for a department's academic semester:
    - Subjects, weekly lecture & practical hours
    - Assigned faculty (primary and co-instructors)
    - Faculty overall weekly workloads across all departments
    - Division student enrollments
    - Lab batches
    """
    try:
        dept = Department.objects.get(id=department_id)
        sem = Semester.objects.get(id=semester_id)
    except (Department.DoesNotExist, Semester.DoesNotExist):
        raise ValueError("Department or Semester does not exist.")

    # 1. Subjects in this semester
    subjects = list(Subject.objects.filter(
        department=dept,
        semester=sem,
        is_active=True
    ).order_by('code'))

    # 2. Division & Enrollment
    division = None
    enrollment_count = 0
    batches = ['B1', 'B2', 'B3']
    if division_id:
        try:
            division = Division.objects.get(id=division_id, semester=sem)
            enrollment_count = Student.objects.filter(
                division=division,
                status='ACTIVE'
            ).count()
        except Division.DoesNotExist:
            pass

    # 3. Faculty Assignments & Workloads
    assignments = list(FacultyAssignment.objects.filter(
        subject__in=subjects,
        is_active=True
    ).select_related('faculty', 'subject', 'division'))

    subject_requirements = []
    for sub in subjects:
        sub_assignments = [a for a in assignments if a.subject_id == sub.id]
        assigned_teachers = []
        for a in sub_assignments:
            # Calculate total institutional workload for this faculty member
            faculty_slots_count = TimetableSlot.objects.filter(
                faculty_id=a.faculty_id,
                is_active=True
            ).count()

            # Query faculty preference summary
            pref = FacultySchedulingPreference.objects.filter(
                faculty_id=a.faculty_id,
                academic_year=sem.academic_year
            ).first()

            assigned_teachers.append({
                'assignment_id': a.id,
                'faculty_id': a.faculty.id,
                'faculty_name': a.faculty.full_name,
                'faculty_email': a.faculty.email,
                'assignment_type': a.assignment_type,
                'batch': a.batch,
                'is_primary': a.is_primary,
                'current_weekly_hours': faculty_slots_count,
                'has_preferences': pref is not None,
                'preferred_days': pref.preferred_days if pref else [],
                'unavailable_slots_count': len(pref.unavailable_slots) if pref else 0,
            })

        subject_requirements.append({
            'subject_id': sub.id,
            'code': sub.code,
            'name': sub.name,
            'subject_type': sub.subject_type,
            'weekly_theory_hours': sub.weekly_theory_hours,
            'weekly_lab_hours': sub.weekly_lab_hours,
            'assigned_teachers': assigned_teachers,
        })

    return {
        'department': {'id': dept.id, 'name': dept.name, 'code': dept.code},
        'semester': {'id': sem.id, 'number': sem.semester_number, 'term_type': sem.term_type},
        'academic_year': {'id': sem.academic_year.id, 'name': sem.academic_year.name},
        'division': {'id': division.id, 'name': division.name} if division else None,
        'estimated_enrollment': enrollment_count,
        'standard_batches': batches,
        'subjects': subject_requirements,
        'total_weekly_theory_hours_required': sum(s['weekly_theory_hours'] for s in subject_requirements),
        'total_weekly_lab_hours_required': sum(s['weekly_lab_hours'] for s in subject_requirements),
    }


def detect_proposal_conflicts(
    proposal: DepartmentTimetableProposal,
    slots_override: Optional[List[Dict[str, Any]]] = None
) -> Dict[str, Any]:
    """
    Cross-Department Conflict Validation Service:
    Checks proposed slots against all institutional commitments:
    1. Faculty commitments (including teaching in other departments!)
    2. Faculty hard unavailability constraints from preferences
    3. Division / class commitments
    4. Room collisions across all departments
    5. Room capacity vs division enrollment
    """
    candidate_slots = slots_override if slots_override is not None else proposal.proposed_slots
    conflicts = []
    inst_id = proposal.institution_id

    # Division enrollment
    enrollment = 0
    if proposal.division_id:
        enrollment = Student.objects.filter(division_id=proposal.division_id, status='ACTIVE').count()

    for idx, slot in enumerate(candidate_slots):
        slot_ref = slot.get('id') or f"slot_{idx+1}"
        day_of_week = slot.get('day_of_week')
        start_str = slot.get('start_time')
        end_str = slot.get('end_time')
        faculty_id = slot.get('faculty_id')
        room_id = slot.get('room_id')
        division_id = slot.get('division_id') or proposal.division_id
        session_type = slot.get('session_type', 'THEORY').upper()

        if day_of_week is None or not start_str or not end_str:
            continue

        try:
            s_time = time.fromisoformat(start_str[:5])
            e_time = time.fromisoformat(end_str[:5])
        except Exception:
            continue

        # 1. Cross-Department Faculty Double-Booking Check
        if faculty_id:
            fac_overlap = TimetableSlot.objects.filter(
                day_of_week=day_of_week,
                faculty_id=faculty_id,
                is_active=True,
                start_time__lt=e_time,
                end_time__gt=s_time,
            ).select_related('subject__department', 'division').first()

            if fac_overlap:
                other_dept = fac_overlap.subject.department.code if fac_overlap.subject and fac_overlap.subject.department else 'GEN'
                conflicts.append({
                    'slot_ref': slot_ref,
                    'type': 'FACULTY_COLLISION',
                    'severity': 'HARD_CONSTRAINT',
                    'message': f"Faculty {slot.get('faculty_name', 'Faculty')} has an active assignment in {other_dept} ({fac_overlap.subject.code if fac_overlap.subject else ''} - {fac_overlap.division.name if fac_overlap.division else ''}) on this day/time."
                })

            # Check Faculty Hard Unavailability Preferences
            pref = FacultySchedulingPreference.objects.filter(
                faculty_id=faculty_id,
                academic_year=proposal.academic_year
            ).first()
            if pref and pref.unavailable_slots:
                for unavail in pref.unavailable_slots:
                    if unavail.get('day_of_week') == day_of_week:
                        try:
                            u_start = time.fromisoformat(unavail.get('start_time', '')[:5])
                            u_end = time.fromisoformat(unavail.get('end_time', '')[:5])
                            if u_start < e_time and u_end > s_time:
                                is_hard = unavail.get('is_hard_constraint', True)
                                conflicts.append({
                                    'slot_ref': slot_ref,
                                    'type': 'FACULTY_UNAVAILABLE',
                                    'severity': 'HARD_CONSTRAINT' if is_hard else 'PREFERENCE_WARNING',
                                    'message': f"Faculty {slot.get('faculty_name', 'Faculty')} indicated unavailability ({unavail.get('reason', 'Institutional duty')})."
                                })
                        except Exception:
                            pass

        # 2. Division Double-Booking Check
        if division_id:
            div_overlap = TimetableSlot.objects.filter(
                day_of_week=day_of_week,
                division_id=division_id,
                is_active=True,
                start_time__lt=e_time,
                end_time__gt=s_time,
            ).select_related('subject').first()

            if div_overlap:
                conflicts.append({
                    'slot_ref': slot_ref,
                    'type': 'DIVISION_COLLISION',
                    'severity': 'HARD_CONSTRAINT',
                    'message': f"Division already has {div_overlap.subject.code if div_overlap.subject else 'another lecture'} scheduled on this day/time."
                })

        # 3. Room Availability & Collision Check
        if room_id:
            try:
                room_obj = Room.objects.get(id=room_id)
                # Check room capacity
                if enrollment > 0 and room_obj.capacity < enrollment:
                    conflicts.append({
                        'slot_ref': slot_ref,
                        'type': 'ROOM_CAPACITY_DEFICIT',
                        'severity': 'CAPACITY_WARNING',
                        'message': f"Room {room_obj.name} (Cap: {room_obj.capacity}) cannot accommodate division enrollment of {enrollment} students."
                    })

                # Check room type for lab
                if session_type == 'LAB' and room_obj.room_type.upper() != 'LAB':
                    conflicts.append({
                        'slot_ref': slot_ref,
                        'type': 'ROOM_TYPE_MISMATCH',
                        'severity': 'HARD_CONSTRAINT',
                        'message': f"Practical session requires Laboratory, but {room_obj.name} is classified as {room_obj.get_room_type_display()}."
                    })

                # Check if room is booked by another slot
                room_overlap = TimetableSlot.objects.filter(
                    day_of_week=day_of_week,
                    room_id=room_id,
                    is_active=True,
                    start_time__lt=e_time,
                    end_time__gt=s_time,
                ).select_related('subject__department', 'division').first()

                if room_overlap:
                    occ_dept = room_overlap.subject.department.code if room_overlap.subject and room_overlap.subject.department else 'GEN'
                    conflicts.append({
                        'slot_ref': slot_ref,
                        'type': 'ROOM_COLLISION',
                        'severity': 'HARD_CONSTRAINT',
                        'message': f"Room {room_obj.name} is already allocated to {occ_dept} ({room_overlap.subject.code if room_overlap.subject else ''}) on this day/time."
                    })
            except Room.DoesNotExist:
                pass

        # 4. Intra-Proposal Collisions (Checking against other slots within the same proposed list)
        for other_idx, other_slot in enumerate(candidate_slots):
            if other_idx <= idx:
                continue
            if other_slot.get('day_of_week') == day_of_week:
                try:
                    os_time = time.fromisoformat(other_slot.get('start_time')[:5])
                    oe_time = time.fromisoformat(other_slot.get('end_time')[:5])
                    if s_time < oe_time and e_time > os_time:
                        # Faculty collision inside proposal
                        if faculty_id and other_slot.get('faculty_id') == faculty_id:
                            conflicts.append({
                                'slot_ref': slot_ref,
                                'type': 'INTERNAL_FACULTY_CLASH',
                                'severity': 'HARD_CONSTRAINT',
                                'message': f"Faculty scheduled simultaneously for two slots ({slot.get('subject_code')} and {other_slot.get('subject_code')}) at {start_str}."
                            })
                        # Room collision inside proposal
                        if room_id and other_slot.get('room_id') == room_id:
                            conflicts.append({
                                'slot_ref': slot_ref,
                                'type': 'INTERNAL_ROOM_CLASH',
                                'severity': 'HARD_CONSTRAINT',
                                'message': f"Room {slot.get('room_name')} allocated twice simultaneously at {start_str}."
                            })
                except Exception:
                    pass

    hard_conflicts = [c for c in conflicts if c['severity'] == 'HARD_CONSTRAINT']
    return {
        'has_conflicts': len(conflicts) > 0,
        'has_hard_conflicts': len(hard_conflicts) > 0,
        'total_conflicts': len(conflicts),
        'hard_conflicts_count': len(hard_conflicts),
        'conflicts': conflicts,
    }


class IllegalProposalTransitionError(Exception):
    """Raised when a timetable proposal action violates the workflow state machine (R7.1)."""
    pass


ALLOWED_PROPOSAL_TRANSITIONS = {
    'submit_room_validation': {
        'from_states': ('DEPARTMENT_DRAFT', 'NEEDS_REVISION'),
        'roles': ('HOD', 'ADMIN', 'PLATFORM_ADMIN'),
    },
    'validate_rooms': {
        'from_states': ('ROOM_VALIDATION',),
        'roles': ('INSTITUTE_OFFICE', 'ADMIN', 'PRINCIPAL', 'PLATFORM_ADMIN'),
    },
    'send_faculty_coordination': {
        'from_states': ('ROOM_VALIDATION', 'FACULTY_COORDINATION'),
        'roles': ('HOD', 'ADMIN', 'PLATFORM_ADMIN'),
    },
    'faculty_respond': {
        'from_states': ('FACULTY_COORDINATION',),
        'roles': ('FACULTY', 'HOD', 'ADMIN', 'PLATFORM_ADMIN'),
    },
    'finalize_department': {
        'from_states': ('FACULTY_COORDINATION',),
        'roles': ('HOD', 'ADMIN', 'PLATFORM_ADMIN'),
    },
    'submit_institutional_review': {
        'from_states': ('DEPARTMENT_FINALIZATION',),
        'roles': ('HOD', 'ADMIN', 'PLATFORM_ADMIN'),
    },
    'publish': {
        'from_states': ('INSTITUTIONAL_REVIEW',),
        'roles': ('INSTITUTE_OFFICE', 'ADMIN', 'PRINCIPAL', 'PLATFORM_ADMIN'),
    },
}


def _assert_proposal_transition(proposal: DepartmentTimetableProposal, user, action_name: str):
    """
    SEC-V-01 / R7.1: Enforces role authorization, institution/department isolation,
    and the formal workflow state machine for every proposal transition.
    """
    from rest_framework.exceptions import PermissionDenied

    rule = ALLOWED_PROPOSAL_TRANSITIONS[action_name]
    role = getattr(user, 'role', '')
    if not user or not getattr(user, 'is_authenticated', False) or role not in rule['roles']:
        raise PermissionDenied(f"Role '{role}' is not authorized to perform '{action_name}'.")

    if role != 'PLATFORM_ADMIN':
        if getattr(user, 'institution_id', None) != proposal.institution_id:
            raise PermissionDenied("Cross-institution timetable proposal access is denied.")
        if role == 'HOD' and getattr(user, 'department_id', None) != proposal.department_id:
            raise PermissionDenied("HOD cannot mutate another department's timetable proposal.")
        if role == 'FACULTY' and action_name == 'faculty_respond':
            assigned = any(
                isinstance(s, dict) and s.get('faculty_id') == user.id
                for s in (proposal.proposed_slots or [])
            )
            if not assigned:
                raise PermissionDenied("Faculty is not assigned to any slot in this proposal.")

    if proposal.status not in rule['from_states']:
        raise IllegalProposalTransitionError(
            f"Cannot perform '{action_name}' while proposal is in status '{proposal.status}'. "
            f"Allowed states: {', '.join(rule['from_states'])}."
        )


def submit_proposal_for_room_validation(
    proposal: DepartmentTimetableProposal,
    user
) -> DepartmentTimetableProposal:
    """
    Submits draft proposal to Institute Office for authoritative room feasibility validation.
    """
    _assert_proposal_transition(proposal, user, 'submit_room_validation')

    # Run automated preliminary room feasibility
    room_report = validate_proposed_rooms(
        proposal.proposed_slots,
        institution_id=proposal.institution_id
    )

    proposal.room_validation_results = room_report
    new_status = 'ROOM_VALIDATION' if room_report['is_feasible'] else 'NEEDS_REVISION'
    proposal.status = new_status

    stamp = timezone.now().isoformat()
    proposal.history.append({
        'action': 'SUBMIT_FOR_ROOM_VALIDATION',
        'actor': user.full_name,
        'timestamp': stamp,
        'summary': f"Submitted {len(proposal.proposed_slots)} slots for room validation. Feasibility: {room_report['summary']}"
    })

    proposal.save()

    TimetableProposalComment.objects.create(
        proposal=proposal,
        author=user,
        action_type='SUBMIT_ROOM_VALIDATION',
        comment=f"HOD submitted proposal for room validation. {room_report['summary']}"
    )

    return proposal


def review_room_validation(
    proposal: DepartmentTimetableProposal,
    user,
    is_approved: bool,
    comments: str = "",
    issues: Optional[List[Dict[str, Any]]] = None
) -> DepartmentTimetableProposal:
    """
    Institute Office reviews and confirms room feasibility.
    """
    _assert_proposal_transition(proposal, user, 'validate_rooms')

    stamp = timezone.now().isoformat()
    if is_approved:
        proposal.status = 'FACULTY_COORDINATION'
        proposal.room_validation_results['is_feasible'] = True
        proposal.room_validation_results['validated_by'] = user.full_name
        proposal.room_validation_results['validated_at'] = stamp
        action_name = 'ROOMS_APPROVED'
        summary_text = "Institute Office validated and confirmed room allocations."
    else:
        proposal.status = 'NEEDS_REVISION'
        proposal.room_validation_results['is_feasible'] = False
        proposal.room_validation_results['issues'] = issues or []
        action_name = 'ROOMS_REJECTED'
        summary_text = f"Institute Office requested room revisions: {comments}"

    proposal.history.append({
        'action': action_name,
        'actor': user.full_name,
        'timestamp': stamp,
        'summary': summary_text
    })

    proposal.save()

    TimetableProposalComment.objects.create(
        proposal=proposal,
        author=user,
        action_type='ROOM_VALIDATION_REVIEW',
        comment=comments or summary_text
    )

    return proposal


def send_proposal_to_faculty(
    proposal: DepartmentTimetableProposal,
    user
) -> DepartmentTimetableProposal:
    """
    HOD distributes proposed slots to subject teachers for scheduling feedback.
    """
    _assert_proposal_transition(proposal, user, 'send_faculty_coordination')
    proposal.status = 'FACULTY_COORDINATION'
    stamp = timezone.now().isoformat()

    proposal.history.append({
        'action': 'SENT_TO_FACULTY',
        'actor': user.full_name,
        'timestamp': stamp,
        'summary': "Proposal distributed to assigned subject teachers for slot coordination."
    })

    proposal.save()

    TimetableProposalComment.objects.create(
        proposal=proposal,
        author=user,
        action_type='FACULTY_COORDINATION_INITIATED',
        comment="HOD shared timetable proposal with subject teachers for availability check."
    )

    return proposal


def record_faculty_response(
    proposal: DepartmentTimetableProposal,
    faculty_user,
    slot_id: str,
    status: str,
    comment: str = "",
    preferred_slots: Optional[List[str]] = None
) -> DepartmentTimetableProposal:
    """
    Records a subject teacher's response to a proposed slot:
    ACCEPTED, PREFER_ALTERNATIVE, or CONFLICT_REPORTED.
    """
    _assert_proposal_transition(proposal, faculty_user, 'faculty_respond')
    valid_statuses = ['ACCEPTED', 'PREFER_ALTERNATIVE', 'CONFLICT_REPORTED']
    if status.upper() not in valid_statuses:
        raise ValidationError(f"Invalid status '{status}'. Must be one of {valid_statuses}")

    stamp = timezone.now().isoformat()
    if not isinstance(proposal.faculty_responses, dict):
        proposal.faculty_responses = {}

    proposal.faculty_responses[str(slot_id)] = {
        'faculty_id': faculty_user.id,
        'faculty_name': faculty_user.full_name,
        'status': status.upper(),
        'comment': comment,
        'preferred_slots': preferred_slots or [],
        'timestamp': stamp,
    }

    proposal.history.append({
        'action': 'FACULTY_RESPONSE',
        'actor': faculty_user.full_name,
        'timestamp': stamp,
        'summary': f"{faculty_user.full_name} responded {status.upper()} to slot #{slot_id}. Note: {comment}"
    })

    proposal.save()

    TimetableProposalComment.objects.create(
        proposal=proposal,
        author=faculty_user,
        action_type=f"FACULTY_{status.upper()}",
        comment=f"Faculty feedback on slot #{slot_id}: {status.upper()}. {comment}"
    )

    return proposal


def finalize_department_proposal(
    proposal: DepartmentTimetableProposal,
    user
) -> DepartmentTimetableProposal:
    """
    HOD finalizes the proposal after coordinating with faculty and Institute Office.
    """
    _assert_proposal_transition(proposal, user, 'finalize_department')
    # Detect hard conflicts before allowing finalization
    conflict_report = detect_proposal_conflicts(proposal)
    if conflict_report['has_hard_conflicts']:
        proposal.status = 'CONFLICT_DETECTED'
        proposal.save()
        raise ValidationError({
            "message": "Cannot finalize proposal with active hard collisions.",
            "conflicts": conflict_report['conflicts']
        })

    proposal.status = 'DEPARTMENT_FINALIZATION'
    stamp = timezone.now().isoformat()

    proposal.history.append({
        'action': 'DEPARTMENT_FINALIZED',
        'actor': user.full_name,
        'timestamp': stamp,
        'summary': "HOD finalized departmental proposal. Ready for institutional review and publication."
    })

    proposal.save()

    TimetableProposalComment.objects.create(
        proposal=proposal,
        author=user,
        action_type='DEPARTMENT_FINALIZED',
        comment="HOD finalized departmental proposal. All room and faculty constraints verified."
    )

    return proposal


def submit_proposal_for_institutional_review(
    proposal: DepartmentTimetableProposal,
    user
) -> DepartmentTimetableProposal:
    """
    INST-08 / R7.1: HOD submits finalized departmental proposal for institutional review
    before Institute Office / Principal can publish.
    """
    _assert_proposal_transition(proposal, user, 'submit_institutional_review')
    conflict_report = detect_proposal_conflicts(proposal)
    if conflict_report['has_hard_conflicts']:
        proposal.status = 'CONFLICT_DETECTED'
        proposal.save()
        raise ValidationError({
            "message": "Cannot submit for institutional review with active hard collisions.",
            "conflicts": conflict_report['conflicts']
        })

    proposal.status = 'INSTITUTIONAL_REVIEW'
    stamp = timezone.now().isoformat()

    proposal.history.append({
        'action': 'SUBMIT_INSTITUTIONAL_REVIEW',
        'actor': user.full_name,
        'timestamp': stamp,
        'summary': "Submitted finalized proposal for institutional review."
    })
    proposal.save()

    TimetableProposalComment.objects.create(
        proposal=proposal,
        author=user,
        action_type='INSTITUTIONAL_REVIEW',
        comment="Proposal submitted for institutional review prior to publication."
    )

    return proposal


def publish_timetable_proposal(
    proposal: DepartmentTimetableProposal,
    user
) -> DepartmentTimetableProposal:
    """
    Atomic Publication of Approved Timetable Proposal:
    0. Enforce RBAC (_assert_proposal_transition) and state machine (INSTITUTIONAL_REVIEW only).
    1. Pre-flight revalidation immediately before committing.
    2. Atomic database transaction:
       - Deactivates previous active slots for division & academic year.
       - Inserts new TimetableSlot instances.
       - Generates upcoming LectureSessions for the term.
       - Strictly preserves historical conducted sessions and attendance records.
    3. Updates proposal state to PUBLISHED.
    4. Writes AuditEntry for full accountability.
    """
    _assert_proposal_transition(proposal, user, 'publish')
    # 1. Pre-flight revalidation
    conflict_report = detect_proposal_conflicts(proposal)
    if conflict_report['has_hard_conflicts']:
        proposal.status = 'CONFLICT_DETECTED'
        proposal.save()
        raise ValidationError({
            "message": "Publication aborted: Hard timetable conflicts detected during pre-flight revalidation.",
            "conflicts": conflict_report['conflicts']
        })

    with transaction.atomic():
        division = proposal.division
        ay = proposal.academic_year

        # Deactivate existing active slots for this division and academic year
        if division:
            TimetableSlot.objects.filter(
                division=division,
                academic_year=ay,
                is_active=True
            ).update(is_active=False)

        # Create new slots
        new_slots = []
        for s in proposal.proposed_slots:
            slot_inst = TimetableSlot.objects.create(
                institution_id=proposal.institution_id,
                academic_year=ay,
                division_id=s.get('division_id') or division.id,
                subject_id=s['subject_id'],
                faculty_id=s['faculty_id'],
                room_id=s['room_id'],
                day_of_week=s['day_of_week'],
                start_time=time.fromisoformat(s['start_time'][:5]),
                end_time=time.fromisoformat(s['end_time'][:5]),
                session_type=s.get('session_type', 'THEORY').upper(),
                batch=s.get('batch') or '',
                is_active=True
            )
            new_slots.append(slot_inst)

        # R7.5 & R7.6: Create effective-dated TimetableVersion and reconcile future un-conducted sessions
        eff_from = timezone.localdate()
        prev_versions = TimetableVersion.objects.filter(
            division=division,
            academic_year=ay,
            is_active=True,
        )
        max_ver = prev_versions.order_by('-version_number').values_list('version_number', flat=True).first() or 0
        prev_versions.update(is_active=False, effective_to=eff_from - timedelta(days=1))
        TimetableVersion.objects.create(
            institution_id=proposal.institution_id,
            division=division,
            academic_year=ay,
            version_number=max_ver + 1,
            effective_from=eff_from,
            source_proposal=proposal,
            is_active=True,
            published_by=user,
        )
        # Reconcile future SCHEDULED sessions without any attendance records
        replaced = LectureSession.objects.filter(
            division=division,
            session_date__gte=eff_from,
            status='SCHEDULED',
            attendance_records__isnull=True,
        )
        last_date = replaced.aggregate(last=Max('session_date'))['last'] or AcademicCalendarEvent.objects.filter(
            institution_id=proposal.institution_id, event_type='TERM_END', start_date__gte=eff_from,
        ).order_by('start_date').values_list('start_date', flat=True).first()
        replaced.update(
            status='CANCELLED', cancellation_reason=SUPERSEDED, cancelled_by=user, cancelled_at=timezone.now())
        for slot_inst in new_slots:
            ensure_teaching_assignment(slot_inst)
        # Give teachers lectures for the new timetable, as far ahead as the old one went (or to the end of term).
        # With neither known, the administrator generates them from Timetable Setup.
        if last_date and division:
            generate_lecture_sessions(ay, eff_from, last_date, division=division)

        # Update proposal state
        stamp = timezone.now()
        proposal.status = 'PUBLISHED'
        proposal.published_by = user
        proposal.published_at = stamp
        proposal.history.append({
            'action': 'PUBLISHED',
            'actor': user.full_name,
            'timestamp': stamp.isoformat(),
            'summary': f"Authoritative timetable published with {len(new_slots)} active slots."
        })
        proposal.save()

        # Audit trail
        AuditEntry.objects.create(
            actor=user,
            action_type='IMPLEMENT_TIMETABLE_CHANGE',
            entity_name='DepartmentTimetableProposal',
            entity_id=str(proposal.id),
            new_values={
                'department_id': proposal.department_id,
                'department_name': proposal.department.name,
                'semester_id': proposal.semester_id,
                'division_id': proposal.division_id,
                'published_slots_count': len(new_slots),
                'version': proposal.version,
            },
            reason=f"Authoritative timetable published for {proposal.title}."
        )

        TimetableProposalComment.objects.create(
            proposal=proposal,
            author=user,
            action_type='PUBLISHED',
            comment=f"Timetable published successfully. {len(new_slots)} slots are now authoritative."
        )

    return proposal
