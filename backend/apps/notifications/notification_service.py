from django.utils import timezone
from .models import AppNotification

class NotificationService:
    @classmethod
    def sync_user_notifications(cls, user):
        """
        Idempotently generates or updates actionable notifications for a user based on current DB state.
        Resolves alerts if underlying condition is cleared.
        Never duplicates notifications or overwrites user read states.
        """
        if not user or not user.is_authenticated:
            return

        role = getattr(user, 'role', '').upper()
        inst = getattr(user, 'institution', None)

        if role == 'FACULTY':
            cls._sync_faculty_notifications(user, inst)
        elif role == 'HOD':
            cls._sync_hod_notifications(user, inst)
        elif role == 'ADMIN':
            cls._sync_admin_notifications(user, inst)
        elif role == 'PRINCIPAL':
            cls._sync_principal_notifications(user, inst)
        elif role == 'INSTITUTE_OFFICE':
            cls._sync_office_notifications(user, inst)

    @classmethod
    def _sync_faculty_notifications(cls, user, institution):
        from apps.timetable.models import LectureSession
        from apps.corrections.models import CorrectionRequest

        # 1. Incomplete attendance sessions for this faculty
        incomplete_sessions = LectureSession.objects.filter(
            faculty=user,
            lifecycle_state__status='INCOMPLETE_RECORDS'
        ).select_related('subject', 'division', 'slot')

        active_session_ids = set()
        for session in incomplete_sessions:
            active_session_ids.add(session.id)
            dedup_key = f"incomplete_session_{session.id}_{user.id}"
            time_str = f"{session.start_time.strftime('%H:%M')} · " if session.start_time else ""
            context_label = f"{session.subject.name} · {session.division.name}"

            # Only update descriptive metadata; preserve is_read state
            existing = AppNotification.objects.filter(recipient=user, dedup_key=dedup_key).first()
            if existing:
                if existing.is_resolved:
                    existing.is_resolved = False
                    existing.resolved_at = None
                    existing.save(update_fields=['is_resolved', 'resolved_at'])
            else:
                AppNotification.objects.create(
                    institution=institution or session.institution,
                    recipient=user,
                    category='ACTION_REQUIRED',
                    severity='CRITICAL',
                    title='Attendance needs completion',
                    context_label=context_label,
                    description=f"Some student records remain unmarked for {time_str}{session.session_date}. Finalize the attendance record before statutory submission.",
                    resource_type='SESSION',
                    resource_id=str(session.id),
                    action_url=f"/faculty/session/{session.id}",
                    action_label='Review attendance',
                    dedup_key=dedup_key,
                    is_read=False,
                    is_resolved=False,
                )

        # Resolve notifications for sessions that are no longer incomplete
        obsolete_session_notes = AppNotification.objects.filter(
            recipient=user,
            resource_type='SESSION',
            category='ACTION_REQUIRED',
            is_resolved=False,
        ).exclude(resource_id__in=[str(sid) for sid in active_session_ids])
        obsolete_session_notes.update(is_resolved=True, resolved_at=timezone.now())

        # 2. Decided or info-requested corrections for this faculty
        inquiry_corrections = CorrectionRequest.objects.filter(
            requested_by=user,
            status='INFO_REQUESTED'
        ).select_related('attendance_record__student', 'attendance_record__session__subject')[:10]

        for corr in inquiry_corrections:
            dedup_key = f"corr_inquiry_{corr.id}_{user.id}"
            subj = corr.attendance_record.session.subject
            roll = corr.attendance_record.student.roll_number
            existing = AppNotification.objects.filter(recipient=user, dedup_key=dedup_key).first()
            if not existing:
                AppNotification.objects.create(
                    institution=institution or getattr(subj, 'institution', None),
                    recipient=user,
                    category='ACTION_REQUIRED',
                    severity='CRITICAL',
                    title="Information Requested on Attendance Correction",
                    context_label=f"Student Roll {roll} · {subj.code}",
                    description=f"HOD has requested more information: {corr.info_request_note or 'Please attach supporting documentation.'}".strip(),
                    resource_type='CORRECTION',
                    resource_id=str(corr.id),
                    action_url="/faculty/corrections",
                    action_label='Provide information',
                    dedup_key=dedup_key,
                    is_read=False,
                    is_resolved=False,
                )

        decided_corrections = CorrectionRequest.objects.filter(
            requested_by=user,
            status__in=['APPROVED', 'REJECTED']
        ).select_related('attendance_record__student', 'attendance_record__session__subject')[:10]

        for corr in decided_corrections:
            dedup_key = f"corr_decision_{corr.id}_{user.id}"
            if not AppNotification.objects.filter(recipient=user, dedup_key=dedup_key).exists():
                status_label = corr.status.title()
                subj = corr.attendance_record.session.subject
                roll = corr.attendance_record.student.roll_number
                AppNotification.objects.create(
                    institution=institution or getattr(subj, 'institution', None),
                    recipient=user,
                    category='CORRECTION',
                    severity='INFO',
                    title=f"Correction Request {status_label}",
                    context_label=f"Student Roll {roll} · {subj.code}",
                    description=f"HOD has marked this request {corr.status.lower()}. {corr.review_remarks or ''}".strip(),
                    resource_type='CORRECTION',
                    resource_id=str(corr.id),
                    action_url="/faculty/corrections",
                    action_label='View corrections',
                    dedup_key=dedup_key,
                    is_read=False,
                    is_resolved=True,
                )

    @classmethod
    def _sync_hod_notifications(cls, user, institution):
        from apps.corrections.models import CorrectionRequest

        dept = getattr(user, 'department', None)
        query = CorrectionRequest.objects.filter(status='PENDING').select_related(
            'requested_by', 'attendance_record__student', 'attendance_record__session__subject'
        )
        if dept:
            query = query.filter(attendance_record__session__subject__department=dept)

        active_corr_ids = set()
        for corr in query[:20]:
            active_corr_ids.add(corr.id)
            dedup_key = f"hod_corr_pending_{corr.id}_{user.id}"
            subj = corr.attendance_record.session.subject
            roll = corr.attendance_record.student.roll_number
            existing = AppNotification.objects.filter(recipient=user, dedup_key=dedup_key).first()
            if existing:
                if existing.is_resolved:
                    existing.is_resolved = False
                    existing.resolved_at = None
                    existing.save(update_fields=['is_resolved', 'resolved_at'])
            else:
                AppNotification.objects.create(
                    institution=institution or getattr(subj, 'institution', None),
                    recipient=user,
                    category='ACTION_REQUIRED',
                    severity='WARNING',
                    title='Correction awaiting approval',
                    context_label=f"Roll {roll} · {subj.name}",
                    description=f"Faculty {corr.requested_by.full_name} requested mark adjustment to {corr.new_status}. Reason: {corr.reason}",
                    resource_type='CORRECTION',
                    resource_id=str(corr.id),
                    action_url='/hod/approvals',
                    action_label='Review request',
                    dedup_key=dedup_key,
                    is_read=False,
                    is_resolved=False,
                )

        # Resolve corrections that are no longer pending
        AppNotification.objects.filter(
            recipient=user,
            resource_type='CORRECTION',
            category='ACTION_REQUIRED',
            is_resolved=False,
        ).exclude(resource_id__in=[str(cid) for cid in active_corr_ids]).update(
            is_resolved=True, resolved_at=timezone.now()
        )

    @classmethod
    def _sync_admin_notifications(cls, user, institution):
        from apps.operations.models import DataImportJob

        query = DataImportJob.objects.filter(status='FAILED')
        if institution:
            query = query.filter(institution=institution)

        for job in query[:10]:
            dedup_key = f"admin_import_failed_{job.id}_{user.id}"
            if not AppNotification.objects.filter(recipient=user, dedup_key=dedup_key).exists():
                AppNotification.objects.create(
                    institution=institution,
                    recipient=user,
                    category='IMPORT_JOB',
                    severity='CRITICAL',
                    title='Data Import Job Failed',
                    context_label=f"Job #{job.id} · {job.source_filename}",
                    description=f"File extraction halted with errors: {job.error_message or 'Data validation errors detected.'}",
                    resource_type='IMPORT_JOB',
                    resource_id=str(job.id),
                    action_url=f"/admin/jobs",
                    action_label='Inspect errors',
                    dedup_key=dedup_key,
                    is_read=False,
                    is_resolved=False,
                )

    @classmethod
    def _sync_principal_notifications(cls, user, institution):
        dedup_key = f"principal_defaulters_alert_{user.id}"
        if not AppNotification.objects.filter(recipient=user, dedup_key=dedup_key).exists():
            short_name = getattr(institution, 'short_name', 'GCOE') if institution else 'GCOE'
            AppNotification.objects.create(
                institution=institution,
                recipient=user,
                category='ATTENDANCE',
                severity='INFO',
                title='Institutional Defaulter Monitoring',
                context_label=f"{short_name} Attendance Ledger",
                description="Review departmental analytics and statutory student compliance lists for the current semester.",
                resource_type='DEFAULTERS',
                resource_id='ledger',
                action_url='/principal/defaulters',
                action_label='Review defaulters',
                dedup_key=dedup_key,
                is_read=False,
                is_resolved=False,
            )

    @classmethod
    def _sync_office_notifications(cls, user, institution):
        from apps.timetable.models import LectureSession

        incomplete_count = LectureSession.objects.filter(lifecycle_state__status='INCOMPLETE_RECORDS').count()
        dedup_key = f"office_incomplete_followup_{user.id}"
        if incomplete_count > 0:
            existing = AppNotification.objects.filter(recipient=user, dedup_key=dedup_key).first()
            if not existing:
                AppNotification.objects.create(
                    institution=institution,
                    recipient=user,
                    category='ACTION_REQUIRED',
                    severity='WARNING',
                    title='Pending lecture filings follow-up',
                    context_label=f"{incomplete_count} incomplete record(s)",
                    description=f"Currently {incomplete_count} lecture session(s) require faculty attendance completion before register finalization.",
                    resource_type='OFFICE_INCOMPLETE',
                    resource_id='all',
                    action_url='/office/incomplete',
                    action_label='Follow-up entries',
                    dedup_key=dedup_key,
                    is_read=False,
                    is_resolved=False,
                )
        else:
            AppNotification.objects.filter(recipient=user, dedup_key=dedup_key).update(
                is_resolved=True, resolved_at=timezone.now()
            )
