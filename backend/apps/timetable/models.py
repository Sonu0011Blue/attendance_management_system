from django.db import models
from django.conf import settings
from django.core.exceptions import ValidationError
from apps.common.models import TimeStampedModel

class TimetableSlot(TimeStampedModel):
    DAY_CHOICES = [
        (0, 'Monday'),
        (1, 'Tuesday'),
        (2, 'Wednesday'),
        (3, 'Thursday'),
        (4, 'Friday'),
        (5, 'Saturday'),
        (6, 'Sunday'),
    ]
    SESSION_TYPES = [
        ('THEORY', 'Theory Lecture'),
        ('LAB', 'Lab / Practical Session'),
    ]

    institution = models.ForeignKey(
        'institutions.Institution',
        on_delete=models.PROTECT,
        blank=True,
        related_name='slots'
    )
    academic_year = models.ForeignKey('academics.AcademicYear', on_delete=models.PROTECT, related_name='slots')
    division = models.ForeignKey('academics.Division', on_delete=models.PROTECT, related_name='slots')
    subject = models.ForeignKey('academics.Subject', on_delete=models.PROTECT, related_name='slots')
    faculty = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='slots')
    room = models.ForeignKey('rooms.Room', on_delete=models.PROTECT, related_name='slots')
    day_of_week = models.PositiveSmallIntegerField(choices=DAY_CHOICES, db_index=True)
    start_time = models.TimeField()
    end_time = models.TimeField()
    session_type = models.CharField(max_length=10, choices=SESSION_TYPES, default='THEORY')
    batch = models.CharField(
        max_length=20,
        blank=True,
        default="",
        db_index=True,
        help_text="Practical / Lab batch designation (e.g. B1, B2)"
    )
    assignment = models.ForeignKey(
        'faculty.FacultyAssignment',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='slots',
        help_text="Underlying teaching assignment allocation"
    )
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ['day_of_week', 'start_time']
        constraints = [
            # DATA-03: Concurrency protection against simultaneous faculty double-booking
            models.UniqueConstraint(
                fields=['academic_year', 'day_of_week', 'faculty', 'start_time'],
                condition=models.Q(is_active=True),
                name='unique_slot_faculty_timeslot'
            ),
            # DATA-03: Concurrency protection against simultaneous room double-booking
            models.UniqueConstraint(
                fields=['academic_year', 'day_of_week', 'room', 'start_time'],
                condition=models.Q(is_active=True),
                name='unique_slot_room_timeslot'
            ),
        ]

    def clean(self):
        """
        DATA-03: Model-level interval overlap check for TimetableSlot.
        Called by full_clean() and the serializer's validate() via find_slot_conflicts().
        Raises ValidationError if the slot overlaps with an existing active slot
        for the same faculty, division, or room on the same day_of_week.
        """
        from .services import find_slot_conflicts
        if not all([
            self.academic_year_id, self.day_of_week is not None,
            self.start_time, self.end_time, self.faculty_id,
            self.division_id, self.room_id
        ]):
            return  # Incomplete data; let field validators fire first

        if self.start_time >= self.end_time:
            raise ValidationError({"end_time": "End time must be strictly after start time."})

        conflicts = find_slot_conflicts(
            academic_year_id=self.academic_year_id,
            day_of_week=self.day_of_week,
            start_time=self.start_time,
            end_time=self.end_time,
            faculty_id=self.faculty_id,
            division_id=self.division_id,
            room_id=self.room_id,
            exclude_slot_id=self.pk,
            batch=self.batch,
        )
        if conflicts:
            messages = [c['message'] for c in conflicts]
            raise ValidationError({"non_field_errors": messages})

    def save(self, *args, **kwargs):
        if self.institution_id is None and self.division_id:
            sem = getattr(self.division, 'semester', None)
            prog = getattr(sem, 'program', None) if sem else None
            dept = getattr(prog, 'department', None) if prog else None
            inst_id = getattr(dept, 'institution_id', None) or (getattr(getattr(sem, 'academic_year', None), 'institution_id', None) if sem else None)
            if inst_id:
                self.institution_id = inst_id
        if self.institution_id is None:
            from apps.institutions.utils import resolve_default_institution_id
            self.institution_id = resolve_default_institution_id()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.get_day_of_week_display()} {self.start_time.strftime('%H:%M')}-{self.end_time.strftime('%H:%M')} | {self.subject.code} ({self.division.name})"

class LectureSession(TimeStampedModel):
    STATUS_CHOICES = [
        ('SCHEDULED', 'Scheduled'),
        ('CONDUCTED', 'Conducted'),
        ('CANCELLED', 'Cancelled'),
    ]
    SESSION_TYPES = [
        ('THEORY', 'Theory Lecture'),
        ('LAB', 'Lab / Practical Session'),
    ]

    institution = models.ForeignKey(
        'institutions.Institution',
        on_delete=models.PROTECT,
        blank=True,
        related_name='lecture_sessions'
    )
    slot = models.ForeignKey(TimetableSlot, on_delete=models.SET_NULL, null=True, blank=True, related_name='sessions')
    assignment = models.ForeignKey(
        'faculty.FacultyAssignment',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='sessions',
        help_text="Underlying teaching assignment allocation"
    )
    division = models.ForeignKey('academics.Division', on_delete=models.PROTECT, related_name='sessions')
    subject = models.ForeignKey('academics.Subject', on_delete=models.PROTECT, related_name='sessions')
    faculty = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='sessions')
    room = models.ForeignKey('rooms.Room', on_delete=models.PROTECT, related_name='sessions')
    session_date = models.DateField(db_index=True)
    start_time = models.TimeField()
    end_time = models.TimeField()
    duration_minutes = models.PositiveIntegerField(default=60, help_text="Duration in minutes (e.g. 60m for theory, 120m for lab)")
    session_type = models.CharField(max_length=10, choices=SESSION_TYPES, default='THEORY')
    batch = models.CharField(
        max_length=20,
        blank=True,
        default="",
        db_index=True,
        help_text="Practical / Lab batch designation (e.g. B1, B2)"
    )
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='SCHEDULED', db_index=True)

    # Rescheduling Lineage: preserves original scheduled event
    rescheduled_from = models.ForeignKey(
        'self',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='rescheduled_occurrences'
    )

    # Cancellation Metadata: cancelled sessions are never deleted
    cancellation_reason = models.TextField(blank=True)
    cancelled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='cancellations_initiated'
    )
    cancelled_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['session_date', 'start_time']
        indexes = [
            models.Index(fields=['session_date', 'faculty']),
            models.Index(fields=['session_date', 'division']),
        ]
        constraints = [
            # DATA-03: Concurrency protection against simultaneous faculty double-booking on active sessions
            models.UniqueConstraint(
                fields=['session_date', 'faculty', 'start_time'],
                condition=~models.Q(status='CANCELLED'),
                name='unique_session_faculty_timeslot'
            ),
            # DATA-03: Concurrency protection against simultaneous room double-booking on active sessions
            models.UniqueConstraint(
                fields=['session_date', 'room', 'start_time'],
                condition=~models.Q(status='CANCELLED'),
                name='unique_session_room_timeslot'
            ),
        ]

    def save(self, *args, **kwargs):
        if self.institution_id is None and self.division_id:
            sem = getattr(self.division, 'semester', None)
            prog = getattr(sem, 'program', None) if sem else None
            dept = getattr(prog, 'department', None) if prog else None
            inst_id = getattr(dept, 'institution_id', None) or (getattr(getattr(sem, 'academic_year', None), 'institution_id', None) if sem else None)
            if inst_id:
                self.institution_id = inst_id
        if self.institution_id is None:
            from apps.institutions.utils import resolve_default_institution_id
            self.institution_id = resolve_default_institution_id()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.session_date} {self.start_time.strftime('%H:%M')} | {self.subject.code} - {self.division.name} ({self.status})"

    def clean(self):
        """
        DATA-03: Model-level interval overlap check for LectureSession.
        Raises ValidationError if the session overlaps with an existing non-cancelled
        session for the same faculty, division, or room on the same date.
        """
        from .services import find_timetable_conflicts
        if not all([
            self.session_date, self.start_time, self.end_time,
            self.faculty_id, self.division_id, self.room_id,
        ]):
            return  # Incomplete data; let field validators fire first

        if self.start_time >= self.end_time:
            raise ValidationError({"end_time": "End time must be strictly after start time."})

        # Only enforce for non-cancelled sessions
        if self.status == 'CANCELLED':
            return

        conflicts = find_timetable_conflicts(
            session_date=self.session_date,
            start_time=self.start_time,
            end_time=self.end_time,
            faculty_id=self.faculty_id,
            division_id=self.division_id,
            room_id=self.room_id,
            exclude_session_id=self.pk,
            batch=self.batch,
        )
        if conflicts:
            messages = [c['message'] for c in conflicts]
            raise ValidationError({"non_field_errors": messages})

    @property
    def is_cancelled(self) -> bool:
        return self.status == 'CANCELLED'

    @property
    def is_conducted(self) -> bool:
        return self.status == 'CONDUCTED'

class LectureTopic(TimeStampedModel):
    session = models.OneToOneField(LectureSession, on_delete=models.CASCADE, related_name='topic_log')
    structured_topic = models.CharField(max_length=255, blank=True, help_text="Syllabus unit or curriculum point")
    free_text_notes = models.TextField(blank=True, help_text="Actual pedagogical delivery notes")

    def __str__(self):
        return f"Topics for Session #{self.session_id}: {self.structured_topic or 'General Notes'}"


class TimetableChangeRequest(TimeStampedModel):
    CHANGE_TYPES = [
        ('TEMPORARY', 'Temporary Schedule Change'),
        ('PERMANENT', 'Permanent Timetable Change'),
    ]
    RECURRENCE_PATTERNS = [
        ('WEEKLY', 'Every Week'),
        ('BIWEEKLY', 'Every Two Weeks'),
        ('CUSTOM', 'Custom Recurrence Pattern'),
    ]
    REQUEST_TYPES = [
        ('CHANGE_SLOT', 'Request a Change'),
        ('SUGGEST_ALTERNATIVE', 'Suggest Alternative Slot'),
    ]
    CHANGE_TARGETS = [
        ('TIME', 'Time Slot Only'),
        ('DAY', 'Day / Date Change'),
        ('ROOM', 'Room Allocation'),
        ('FACULTY', 'Substitute Faculty Assignment'),
        ('RESCHEDULE_SESSION', 'One-off Session Reschedule'),
        ('RECURRING_SLOT', 'Recurring Weekly Slot Change'),
        ('OTHER', 'Other Timetable Adjustment'),
    ]
    URGENCY_LEVELS = [
        ('NORMAL', 'Normal Urgency'),
        ('URGENT', 'Urgent Attention Required'),
    ]
    STATUS_CHOICES = [
        ('DRAFT', 'Draft'),
        ('SUBMITTED', 'Submitted'),
        ('UNDER_REVIEW', 'Under Review'),
        ('MORE_INFO_REQUIRED', 'More Information Required'),
        ('APPROVED', 'Approved (Pending Implementation)'),
        ('REJECTED', 'Rejected'),
        ('WITHDRAWN', 'Withdrawn'),
        ('IMPLEMENTED', 'Implemented in Timetable'),
        ('FAILED', 'Implementation Failed'),
    ]

    change_type = models.CharField(max_length=20, choices=CHANGE_TYPES, default='TEMPORARY', db_index=True)
    effective_date = models.DateField(null=True, blank=True, db_index=True, help_text="Date from which change applies")
    end_date = models.DateField(null=True, blank=True, help_text="Optional end date for temporary ranges or finite recurring blocks")
    recurrence_pattern = models.CharField(max_length=30, choices=RECURRENCE_PATTERNS, default='WEEKLY', blank=True)

    institution = models.ForeignKey(
        'institutions.Institution',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='timetable_change_requests'
    )
    department = models.ForeignKey(
        'academics.Department',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='timetable_change_requests'
    )
    academic_year = models.ForeignKey(
        'academics.AcademicYear',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='timetable_change_requests'
    )
    requester = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='timetable_change_requests'
    )

    request_type = models.CharField(max_length=30, choices=REQUEST_TYPES, default='CHANGE_SLOT', db_index=True)
    change_target = models.CharField(max_length=30, choices=CHANGE_TARGETS, default='TIME', db_index=True)
    urgency = models.CharField(max_length=20, choices=URGENCY_LEVELS, default='NORMAL', db_index=True)
    status = models.CharField(max_length=30, choices=STATUS_CHOICES, default='SUBMITTED', db_index=True)

    # Contextual Entities
    session = models.ForeignKey(
        LectureSession,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='change_requests'
    )
    slot = models.ForeignKey(
        TimetableSlot,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='change_requests'
    )
    division = models.ForeignKey(
        'academics.Division',
        on_delete=models.PROTECT,
        related_name='timetable_change_requests'
    )
    subject = models.ForeignKey(
        'academics.Subject',
        on_delete=models.PROTECT,
        related_name='timetable_change_requests'
    )
    batch = models.CharField(max_length=20, blank=True, default='')

    # Current Slot Snapshot
    current_day_of_week = models.PositiveSmallIntegerField(null=True, blank=True)
    current_date = models.DateField(null=True, blank=True)
    current_start_time = models.TimeField()
    current_end_time = models.TimeField()
    current_room = models.ForeignKey(
        'rooms.Room',
        on_delete=models.PROTECT,
        related_name='requests_as_current_room'
    )
    current_faculty = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='requests_as_current_faculty'
    )

    # Proposed / Suggested Slot
    proposed_date = models.DateField(null=True, blank=True)
    proposed_day_of_week = models.PositiveSmallIntegerField(null=True, blank=True)
    proposed_start_time = models.TimeField(null=True, blank=True)
    proposed_end_time = models.TimeField(null=True, blank=True)
    proposed_room = models.ForeignKey(
        'rooms.Room',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='requests_as_proposed_room'
    )
    proposed_faculty = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='requests_as_proposed_faculty'
    )
    alternative_slot_recommendation = models.JSONField(default=dict, blank=True)
    conflict_audit_data = models.JSONField(default=list, blank=True)

    # Justification & Explanations
    reason = models.TextField(help_text="Detailed justification for timetable adjustment")
    notes = models.TextField(blank=True)

    # Review & Governance
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='reviewed_timetable_requests'
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='approved_timetable_requests'
    )
    approved_at = models.DateTimeField(null=True, blank=True)
    reviewer_decision = models.CharField(max_length=30, blank=True)
    reviewer_comments = models.TextField(blank=True)
    clarification_response = models.TextField(blank=True)
    supporting_document = models.FileField(upload_to='timetable_change_evidence/%Y/%m/', null=True, blank=True)
    failure_reason = models.TextField(blank=True, default='')
    affected_future_sessions_count = models.PositiveIntegerField(default=0)

    # Implementation
    implemented_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='implemented_timetable_requests'
    )
    implemented_at = models.DateTimeField(null=True, blank=True)
    implemented_session = models.ForeignKey(
        LectureSession,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='requests_implemented'
    )

    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['institution', 'status']),
            models.Index(fields=['department', 'status']),
            models.Index(fields=['requester', 'status']),
            models.Index(fields=['session', 'status']),
        ]

    def __str__(self):
        return f"ChangeRequest #{self.id} [{self.status}] {self.subject.code} ({self.requester.full_name})"


class TimetableChangeRequestComment(TimeStampedModel):
    request = models.ForeignKey(
        TimetableChangeRequest,
        on_delete=models.CASCADE,
        related_name='comments'
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='timetable_request_comments'
    )
    comment = models.TextField()
    is_internal = models.BooleanField(default=False)

    class Meta:
        ordering = ['created_at']

    def __str__(self):
        return f"Comment on Request #{self.request_id} by {self.author.full_name}"


# ==============================================================================
# Collaborative Department Timetable Planning & Faculty Scheduling Preferences
# ==============================================================================

class FacultySchedulingPreference(TimeStampedModel):
    """
    Faculty-specified availability, hard constraints, and preferred teaching blocks.
    Informs HOD during departmental timetable proposal creation.
    """
    institution = models.ForeignKey(
        'institutions.Institution',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='faculty_scheduling_preferences'
    )
    faculty = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='scheduling_preferences'
    )
    academic_year = models.ForeignKey(
        'academics.AcademicYear',
        on_delete=models.CASCADE,
        related_name='faculty_preferences'
    )
    preferred_days = models.JSONField(
        default=list,
        blank=True,
        help_text="List of preferred weekdays (0=Mon, 1=Tue, ... 5=Sat)"
    )
    preferred_time_blocks = models.JSONField(
        default=list,
        blank=True,
        help_text="List of preferred period labels or intervals (e.g. MORNING, MIDDAY, AFTERNOON)"
    )
    unavailable_slots = models.JSONField(
        default=list,
        blank=True,
        help_text="List of unavailable slot blocks: [{day_of_week: int, start_time: str, end_time: str, reason: str, is_hard_constraint: bool}]"
    )
    lab_preferences = models.TextField(
        blank=True,
        help_text="Preferences for laboratory sessions or longer practical blocks"
    )
    max_hours_per_day = models.PositiveSmallIntegerField(
        default=4,
        help_text="Maximum desirable teaching hours per day"
    )
    notes = models.TextField(blank=True, help_text="Additional constraints or comments")

    class Meta:
        unique_together = ('faculty', 'academic_year')
        ordering = ['faculty__full_name']

    def __str__(self):
        return f"Preferences: {self.faculty.full_name} ({self.academic_year.name})"


class DepartmentTimetableProposal(TimeStampedModel):
    """
    Departmental Timetable Proposal coordinated by the HOD.
    Follows a multi-party collaborative workflow:
    DEPARTMENT_DRAFT -> ROOM_VALIDATION -> FACULTY_COORDINATION -> DEPARTMENT_FINALIZATION -> INSTITUTIONAL_REVIEW -> PUBLISHED
    """
    STATUS_CHOICES = [
        ('DEPARTMENT_DRAFT', 'Department Draft'),
        ('ROOM_VALIDATION', 'Awaiting Room Validation (Institute Office)'),
        ('FACULTY_COORDINATION', 'Faculty Coordination In Progress'),
        ('DEPARTMENT_FINALIZATION', 'Department Finalization'),
        ('INSTITUTIONAL_REVIEW', 'Institutional Review'),
        ('PUBLISHED', 'Published Authoritative Timetable'),
        ('NEEDS_REVISION', 'Revision Required'),
        ('CONFLICT_DETECTED', 'Conflict Detected'),
        ('REJECTED', 'Rejected'),
        ('WITHDRAWN', 'Withdrawn'),
    ]

    institution = models.ForeignKey(
        'institutions.Institution',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='timetable_proposals'
    )
    department = models.ForeignKey(
        'academics.Department',
        on_delete=models.CASCADE,
        related_name='timetable_proposals'
    )
    academic_year = models.ForeignKey(
        'academics.AcademicYear',
        on_delete=models.PROTECT,
        related_name='timetable_proposals'
    )
    semester = models.ForeignKey(
        'academics.Semester',
        on_delete=models.PROTECT,
        related_name='timetable_proposals'
    )
    division = models.ForeignKey(
        'academics.Division',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='timetable_proposals'
    )
    title = models.CharField(max_length=200)
    status = models.CharField(max_length=30, choices=STATUS_CHOICES, default='DEPARTMENT_DRAFT', db_index=True)
    version = models.PositiveIntegerField(default=1)

    proposed_slots = models.JSONField(
        default=list,
        blank=True,
        help_text="Candidate slot definitions: [{id, day_of_week, start_time, end_time, subject_id, subject_code, faculty_id, faculty_name, room_id, room_name, session_type, batch}]"
    )
    faculty_responses = models.JSONField(
        default=dict,
        blank=True,
        help_text="Faculty coordination feedback: {slot_id_or_key: {status: 'ACCEPTED'|'PREFER_ALTERNATIVE'|'CONFLICT_REPORTED', comment: str, timestamp: str}}"
    )
    room_validation_results = models.JSONField(
        default=dict,
        blank=True,
        help_text="Institute Office room validation results: {is_feasible: bool, evaluated_at: str, issues: list, summary: str}"
    )
    history = models.JSONField(
        default=list,
        blank=True,
        help_text="Audit log of state transitions, comments, and revisions"
    )
    revision_notes = models.TextField(blank=True)

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='created_timetable_proposals'
    )
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='reviewed_proposals'
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    published_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='published_proposals'
    )
    published_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-updated_at']
        indexes = [
            models.Index(fields=['department', 'status']),
            models.Index(fields=['academic_year', 'semester', 'status']),
        ]

    def __str__(self):
        return f"Proposal #{self.id} [{self.status}] {self.title} (v{self.version})"


class TimetableProposalComment(TimeStampedModel):
    """
    Collaborative discussion message on a Department Timetable Proposal.
    Supports comments between HOD, Faculty, Institute Office, and Principal.
    """
    proposal = models.ForeignKey(
        DepartmentTimetableProposal,
        on_delete=models.CASCADE,
        related_name='comments'
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='proposal_discussion_comments'
    )
    comment = models.TextField()
    action_type = models.CharField(
        max_length=50,
        blank=True,
        default='COMMENT',
        help_text="e.g. COMMENT, SUBMIT_ROOM_VALIDATION, ROOM_VALIDATED, FACULTY_ACCEPTED, PUBLISHED"
    )
    is_internal = models.BooleanField(default=False)

    class Meta:
        ordering = ['created_at']

    def __str__(self):
        return f"Comment #{self.id} on Proposal #{self.proposal_id} by {self.author.full_name}"


class TimetableVersion(TimeStampedModel):
    """
    R7.5: Effective-dated, versioned timetable publication record.
    Publishing a new version closes the previous active version at `effective_from - 1 day`.
    """
    institution = models.ForeignKey(
        'institutions.Institution',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='timetable_versions',
    )
    division = models.ForeignKey(
        'academics.Division',
        on_delete=models.CASCADE,
        related_name='timetable_versions',
    )
    academic_year = models.ForeignKey(
        'academics.AcademicYear',
        on_delete=models.CASCADE,
        related_name='timetable_versions',
    )
    version_number = models.PositiveIntegerField(default=1)
    effective_from = models.DateField()
    effective_to = models.DateField(null=True, blank=True)
    source_proposal = models.ForeignKey(
        DepartmentTimetableProposal,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='published_versions',
    )
    is_active = models.BooleanField(default=True, db_index=True)
    published_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='published_timetable_versions',
    )

    class Meta:
        ordering = ['-version_number', '-effective_from']

    def __str__(self):
        return f"TimetableVersion v{self.version_number} ({self.division} from {self.effective_from})"
