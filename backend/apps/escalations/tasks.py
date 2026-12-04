"""
Celery tasks for Escalation SLA monitoring & overdue scanning (R9.4).
"""

import logging
from celery import shared_task
from django.utils import timezone

logger = logging.getLogger(__name__)


@shared_task(name='apps.escalations.tasks.scan_overdue_escalations', ignore_result=True)
def scan_overdue_escalations() -> int:
    """
    Scans open EscalationCase records whose SLA due_at has passed.
    Logs an immutable SLA_OVERDUE audit entry (idempotently per case) and
    notifies the current owner via AppNotification.
    """
    from .models import EscalationCase, EscalationAuditLog, EscalationActionDirective
    from apps.notifications.models import AppNotification

    now = timezone.now()
    terminal_statuses = [
        EscalationCase.Status.RESOLVED,
        EscalationCase.Status.ARCHIVED,
    ]
    overdue_cases = EscalationCase.objects.filter(
        deadline__lt=now,
    ).exclude(status__in=terminal_statuses).select_related('current_owner', 'student', 'institution')

    flagged = 0
    for case in overdue_cases:
        already_flagged = EscalationAuditLog.objects.filter(
            case=case,
            action='SLA_OVERDUE',
        ).exists()
        if already_flagged:
            continue

        EscalationAuditLog.objects.create(
            case=case,
            actor=None,
            actor_role='SYSTEM',
            action='SLA_OVERDUE',
            from_status=case.status,
            to_status=case.status,
            details=f"Case {case.reference_number} exceeded SLA deadline ({case.deadline.isoformat()}).",
        )

        if case.current_owner:
            AppNotification.objects.get_or_create(
                institution=case.institution,
                recipient=case.current_owner,
                dedup_key=f"esc_sla_overdue_{case.id}",
                defaults={
                    'category': 'ESCALATION',
                    'severity': 'CRITICAL',
                    'title': f"Overdue Escalation SLA: {case.reference_number}",
                    'description': f"Escalation for {case.student.full_name} is past its SLA deadline.",
                    'context_label': case.severity,
                    'resource_type': 'ESCALATION_CASE',
                    'resource_id': str(case.id),
                    'action_url': f"/escalations?case_id={case.id}",
                    'action_label': 'Review Overdue Case',
                },
            )
        flagged += 1

    # Also mark overdue directives
    EscalationActionDirective.objects.filter(
        deadline__lt=now,
        status__in=[
            EscalationActionDirective.Status.PENDING,
            EscalationActionDirective.Status.IN_PROGRESS,
        ],
    ).update(status=EscalationActionDirective.Status.OVERDUE)

    logger.info("[ESCALATION-SLA] scan_overdue_escalations flagged %d cases.", flagged)
    return flagged
