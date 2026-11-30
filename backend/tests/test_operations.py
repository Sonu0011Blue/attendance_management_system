import io
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from rest_framework.test import APIClient
from rest_framework import status

from apps.accounts.models import User
from apps.academics.models import Department, AcademicYear, Semester, Division, Subject
from apps.students.models import Student
from apps.operations.models import DataImportJob, DatabaseBackupRecord
from apps.operations.services.extraction import extract_rows_from_file
from apps.operations.services.validation import validate_and_preview_data
from apps.operations.services.importer import execute_import_job
from apps.operations.services.data_quality import run_data_quality_audit
from apps.operations.services.backup import create_safe_database_snapshot, PROTECTED_DB_HASH, get_file_sha256
from django.conf import settings
import os

@pytest.mark.django_db
def test_extraction_service_csv():
    csv_content = b"prn,roll_number,full_name,email,division\n2024BCS001,1,Test Student,student@gcoek.ac.in,Division A\n"
    file_obj = SimpleUploadedFile("students.csv", csv_content, content_type="text/csv")
    rows, headers, mapping, file_hash = extract_rows_from_file(file_obj, 'STUDENTS')
    assert len(rows) == 1
    assert 'prn' in headers
    assert mapping.get('prn') == 'prn'
    assert len(file_hash) == 64

@pytest.mark.django_db
def test_validation_and_preview_new_and_duplicate(academic_setup):
    div_name = academic_setup['division'].name
    # Pre-existing student in database
    Student.objects.create(
        prn='2024BCS001',
        roll_number='IT-101',
        full_name='Existing Student',
        official_email='existing@gcoek.ac.in',
        division=academic_setup['division'],
    )

    raw_rows = [
        # Duplicate with updated name
        {'prn': '2024BCS001', 'roll': 'IT-101', 'name': 'Updated Name', 'email': 'existing@gcoek.ac.in', 'division': div_name},
        # Genuinely new student
        {'prn': '2024BCS002', 'roll': 'IT-102', 'name': 'New Student', 'email': 'new@gcoek.ac.in', 'division': div_name},
        # Invalid row (missing PRN & invalid email)
        {'prn': '', 'roll': 'IT-103', 'name': 'Bad Student', 'email': 'not-an-email', 'division': div_name},
    ]
    mapping = {'prn': 'prn', 'roll_number': 'roll', 'full_name': 'name', 'email': 'email', 'division': 'division'}

    preview = validate_and_preview_data('STUDENTS', raw_rows, mapping, import_policy='UPDATE_EXISTING')
    assert preview['total_rows'] == 3
    assert preview['valid_rows'] == 2
    assert preview['invalid_rows'] == 1
    assert preview['new_records'] == 1
    assert preview['updated_records'] == 1

@pytest.mark.django_db
def test_execute_import_job_transactional(admin_user, academic_setup):
    div_name = academic_setup['division'].name
    raw_rows = [
        {'prn': '2024BCS0501', 'roll': 'IT-501', 'name': 'Aarav Test', 'email': 'aarav@gcoek.ac.in', 'division': div_name, 'batch': 'A1'},
        {'prn': '2024BCS0502', 'roll': 'IT-502', 'name': 'Isha Test', 'email': 'isha@gcoek.ac.in', 'division': div_name, 'batch': 'A2'},
    ]
    mapping = {'prn': 'prn', 'roll_number': 'roll', 'full_name': 'name', 'email': 'email', 'division': 'division', 'batch': 'batch'}

    job = DataImportJob.objects.create(
        source_filename='test_import.csv',
        file_hash='abc123hash',
        dataset_type='STUDENTS',
        uploaded_by=admin_user,
        extracted_data=raw_rows,
        column_mapping=mapping,
        import_policy='UPDATE_EXISTING',
    )

    res = execute_import_job(job, actor_user=admin_user)
    assert res['imported'] == 2
    assert res['errors'] == 0
    assert job.status == 'COMPLETED'
    assert Student.objects.filter(prn='2024BCS0501').exists()
    assert Student.objects.filter(prn='2024BCS0502').exists()

@pytest.mark.django_db
def test_import_policy_reject_conflicts(admin_user, academic_setup):
    div_name = academic_setup['division'].name
    Student.objects.create(
        prn='2024BCS0601',
        roll_number='IT-601',
        full_name='Original Name',
        official_email='orig@gcoek.ac.in',
        division=academic_setup['division'],
    )
    raw_rows = [
        {'prn': '2024BCS0601', 'roll': 'IT-601', 'name': 'Conflicting Name', 'email': 'orig@gcoek.ac.in', 'division': div_name},
    ]
    mapping = {'prn': 'prn', 'roll_number': 'roll', 'full_name': 'name', 'email': 'email', 'division': 'division'}

    job = DataImportJob.objects.create(
        source_filename='conflict_test.csv',
        file_hash='hash601',
        dataset_type='STUDENTS',
        uploaded_by=admin_user,
        extracted_data=raw_rows,
        column_mapping=mapping,
        import_policy='REJECT_CONFLICTS',
    )

    with pytest.raises(ValueError):
        execute_import_job(job, actor_user=admin_user)

    assert job.status == 'FAILED'
    # Verify original name was not modified
    assert Student.objects.get(prn='2024BCS0601').full_name == 'Original Name'

@pytest.mark.django_db
def test_admin_rbac_protection(faculty_user, admin_user):
    client = APIClient()

    # Faculty should receive 403 Forbidden
    client.force_authenticate(user=faculty_user)
    res_forbidden = client.get('/api/v1/operations/overview/')
    assert res_forbidden.status_code == status.HTTP_403_FORBIDDEN

    # Admin should receive 200 OK
    client.force_authenticate(user=admin_user)
    res_admin = client.get('/api/v1/operations/overview/')
    assert res_admin.status_code == status.HTTP_200_OK
    assert res_admin.data['success'] is True

@pytest.mark.django_db
def test_data_quality_audit_diagnostics(db):
    res = run_data_quality_audit()
    assert 'summary' in res
    assert 'anomalies' in res
    assert 'status' in res

@pytest.mark.skipif(
    bool(__import__("os").getenv("CI")),
    reason="Protected db.sqlite3 is git-ignored in CI.",
)
@pytest.mark.django_db
def test_safe_backup_creation_and_baseline_protection(admin_user):
    record = create_safe_database_snapshot(user=admin_user, note="Test snapshot")
    assert record.id is not None
    assert record.is_verified is True
    assert record.size_bytes > 0

    # Verify baseline hash is intact
    baseline_path = settings.BASE_DIR / 'db.sqlite3'
    if os.path.exists(baseline_path):
        current_hash = get_file_sha256(baseline_path).upper()
        assert current_hash == PROTECTED_DB_HASH
