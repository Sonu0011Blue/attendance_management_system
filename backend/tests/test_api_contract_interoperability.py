"""
Framework-Agnostic API Contract & Interoperability Test Suite.
Validates that the HTTP API surface adheres strictly to the machine-readable
contract and uniform JSON representation required by frontend clients and
future backend implementations (e.g. PHP/Laravel).
"""

import pytest
import json
from django.urls import reverse
from django.test import Client
from rest_framework import status
from apps.accounts.models import User
from apps.academics.models import Department, Semester, Division
from apps.timetable.models import LectureSession
from apps.attendance.models import AttendanceRecord


@pytest.fixture
def auth_client():
    user = User.objects.create(
        email='contract_faculty@gcoek.ac.in',
        full_name='Contract Test Faculty',
        role='FACULTY',
        is_active=True
    )
    client = Client()
    client.force_login(user)
    return client, user


@pytest.mark.django_db
class TestApiContractInteroperability:
    """Validates uniform JSON representation and cross-framework contract compatibility."""

    def test_health_check_contract_schema(self):
        client = Client()
        response = client.get('/api/v1/health/')
        assert response.status_code == status.HTTP_200_OK
        assert response['Content-Type'].startswith('application/json')
        data = response.json()
        assert data.get('status') == 'healthy'
        assert data.get('database') == 'connected'
        assert 'version' in data

    def test_openapi_schema_endpoint_contract(self):
        client = Client()
        response = client.get('/api/v1/schema/?format=json')
        assert response.status_code == status.HTTP_200_OK
        data = response.json()
        assert data.get('openapi', '').startswith('3.')
        assert 'paths' in data
        assert 'components' in data

    def test_uniform_json_404_error_envelope(self):
        client = Client()
        response = client.get('/api/v1/unknown-endpoint-contract-verification/')
        assert response.status_code == status.HTTP_404_NOT_FOUND
        assert 'application/json' in response['Content-Type']
        data = response.json()
        assert 'error' in data or 'detail' in data
        assert data.get('status_code') == 404

    def test_auth_otp_request_contract_envelope(self):
        client = Client()
        # Invalid email format
        response = client.post(
            '/api/v1/auth/otp/request/',
            data=json.dumps({'email': 'not-an-email'}),
            content_type='application/json'
        )
        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert 'application/json' in response['Content-Type']
        data = response.json()
        assert 'email' in data or 'error' in data or 'detail' in data

    def test_master_data_cache_control_headers_contract(self, auth_client):
        client, user = auth_client
        dept = Department.objects.create(name='Contract Engineering', code='CENT')
        response = client.get('/api/v1/academics/departments/')
        assert response.status_code == status.HTTP_200_OK
        cache_control = response.get('Cache-Control', '')
        assert 'private' in cache_control
        assert 'max-age=3600' in cache_control

    def test_offline_sync_409_conflict_structured_contract(self, academic_setup, faculty_user):
        client = Client()
        client.force_login(faculty_user)
        div = academic_setup['division']
        subject = academic_setup['subject_theory']
        room = academic_setup['room_class']

        session = LectureSession.objects.create(
            division=div,
            subject=subject,
            faculty=faculty_user,
            room=room,
            session_date='2026-10-22',
            start_time='09:00:00',
            end_time='10:00:00',
            status='CONDUCTED'
        )

        idempotency_key = "33333333-4444-5555-6666-777777777777"
        initial_payload = {
            "idempotency_key": idempotency_key,
            "session_id": session.id,
            "records": [
                {"student_id": academic_setup['students'][0].id, "status": "PRESENT"}
            ],
            "structured_topic": "Original Topic",
            "finalize": True
        }
        resp1 = client.post(
            '/api/v1/sync/attendance/',
            data=json.dumps(initial_payload),
            content_type='application/json'
        )
        assert resp1.status_code == status.HTTP_200_OK

        # Tampered retry with same idempotency key triggers 409 conflict
        tampered_payload = dict(initial_payload)
        tampered_payload["structured_topic"] = "Tampered Conflicting Topic"

        resp2 = client.post(
            '/api/v1/sync/attendance/',
            data=json.dumps(tampered_payload),
            content_type='application/json'
        )
        assert resp2.status_code == status.HTTP_409_CONFLICT
        data = resp2.json()
        assert data.get('success') is False
        assert data.get('error', {}).get('code') == 'SYNC_CONFLICT'
        assert 'details' in data.get('error', {})
