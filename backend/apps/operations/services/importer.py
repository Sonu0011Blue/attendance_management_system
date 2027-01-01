from typing import Dict, Any, List, Optional
from django.db import transaction
from django.utils import timezone

from apps.students.models import Student
from apps.students.services import enroll_student_in_division
from apps.academics.lookup import DivisionFinder
from apps.accounts.models import User
from apps.audit.models import AuditEntry
from ..models import DataImportJob
from .structure_import import import_rows
from .validation import normalize_row_data, validate_and_preview_data

def execute_import_job(
    job: DataImportJob,
    approved_rows: Optional[List[Dict[str, Any]]] = None,
    override_policy: Optional[str] = None,
    actor_user: Optional[User] = None
) -> Dict[str, Any]:
    """
    Executes an approved DataImportJob transactionally.
    Guarantees rollback on unexpected exception and creates immutable SecurityAuditEvent.
    """
    if job.status in ('COMPLETED', 'COMPLETED_WITH_WARNINGS'):
        raise ValueError(f"Job #{job.id} has already been executed and cannot be re-imported.")

    policy = override_policy or job.import_policy
    rows_to_process = approved_rows if approved_rows is not None else job.extracted_data

    # Re-run validation preview to ensure clean state
    preview_res = validate_and_preview_data(
        dataset_type=job.dataset_type,
        raw_rows=rows_to_process,
        column_mapping=job.column_mapping,
        import_policy=policy,
        institution=job.institution
    )

    if preview_res['invalid_rows'] > 0 and policy == 'REJECT_CONFLICTS':
        job.status = 'FAILED'
        job.error_message = f"Import aborted: {preview_res['invalid_rows']} rows failed validation under REJECT_CONFLICTS policy."
        job.save()
        raise ValueError(job.error_message)

    success_imported = 0
    success_updated = 0
    skipped_count = 0
    error_count = 0

    job.status = 'IMPORTING'
    job.save(update_fields=['status', 'updated_at'])

    try:
        with transaction.atomic():
            if job.dataset_type == 'STUDENTS':
                divisions = DivisionFinder(job.institution)

                for item in preview_res['preview_rows']:
                    if item['action'] == 'ERROR':
                        error_count += 1
                        continue
                    if item['action'] == 'SKIPPED':
                        skipped_count += 1
                        continue

                    norm = item['normalized_data']
                    prn = norm.get('prn', '').strip()
                    roll = norm.get('roll_number', '').strip()
                    name = norm.get('full_name', '').strip()
                    email = norm.get('email', '').strip().lower()
                    div_name = norm.get('division', '').strip().upper()
                    batch = norm.get('batch', '').strip().upper()
                    # Validated above, so this cannot fail. An existing student without a division in the file stays put.
                    target_div = divisions.find(
                        div_name, norm.get('department', ''), norm.get('semester', ''), norm.get('academic_year', '')
                    ) if div_name else None

                    lookup_kwargs = {'prn': prn}
                    if job.institution:
                        lookup_kwargs['institution'] = job.institution

                    changes = {'roll_number': roll, 'full_name': name, 'official_email': email}
                    if target_div:
                        changes['division'] = target_div
                    if batch:
                        changes['batch'] = batch

                    # Status is set only for new students: an import must not reactivate someone who has left.
                    student, created = Student.objects.update_or_create(
                        **lookup_kwargs,
                        defaults=changes,
                        create_defaults={**changes, **lookup_kwargs, 'status': 'ACTIVE'},
                    )

                    if target_div:
                        enroll_student_in_division(student, target_div)

                    if created:
                        success_imported += 1
                    else:
                        success_updated += 1

            else:
                normalized = [normalize_row_data(raw, job.column_mapping) for raw in rows_to_process]
                results = import_rows(job.dataset_type, normalized, policy, job.institution)
                actions = [action for action, *_ in results]
                success_imported = actions.count('NEW')
                success_updated = actions.count('UPDATE')
                skipped_count = actions.count('SKIPPED') + actions.count('DUPLICATE')
                error_count = actions.count('ERROR')

            if rows_to_process and error_count == len(rows_to_process):
                first = next((item for item in preview_res['preview_rows'] if item['errors']), {'row_index': 1, 'errors': []})
                raise ValueError(f"No row could be imported. Row {first['row_index']}: {' '.join(first['errors'])}")

            # Update job statistics upon successful commit
            job.total_rows = len(rows_to_process)
            job.valid_rows = success_imported + success_updated
            job.invalid_rows = error_count
            job.new_records = success_imported
            job.updated_records = success_updated
            job.skipped_records = skipped_count
            job.status = 'COMPLETED_WITH_WARNINGS' if error_count > 0 or skipped_count > 0 else 'COMPLETED'
            job.completed_at = timezone.now()
            job.save()

            # Record immutable audit event
            actor = actor_user or job.uploaded_by
            AuditEntry.objects.create(
                actor=actor,
                action_type='CREATE',
                entity_name='DataImportJob',
                entity_id=str(job.id),
                new_values={
                    'dataset_type': job.dataset_type,
                    'source_filename': job.source_filename,
                    'imported_count': success_imported,
                    'updated_count': success_updated,
                    'skipped_count': skipped_count,
                    'error_count': error_count,
                    'policy': policy,
                },
                reason=f"Admin import job #{job.id} for {job.dataset_type} committed",
                client_ip='127.0.0.1'
            )

    except Exception as exc:
        job.status = 'FAILED'
        job.error_message = f"Transaction rolled back due to error: {str(exc)}"
        job.save()
        raise exc

    return {
        'job_id': job.id,
        'status': job.status,
        'imported': success_imported,
        'updated': success_updated,
        'skipped': skipped_count,
        'errors': error_count,
    }
