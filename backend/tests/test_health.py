import pytest
from rest_framework.test import APIClient
from rest_framework import status
from unittest.mock import patch


@pytest.mark.django_db
def test_health_check_endpoint_success():
    """
    Public health check endpoint (/api/v1/health/) should return HTTP 200,
    status healthy, and database connected without requiring authentication.
    """
    client = APIClient()
    response = client.get('/api/v1/health/')

    assert response.status_code == status.HTTP_200_OK
    assert response.data.get('status') == 'healthy'
    assert response.data.get('database') == 'connected'
    assert response.data.get('version') == '1.0.0'


@pytest.mark.django_db
def test_health_check_endpoint_db_failure():
    """
    If database connectivity fails, health check should return HTTP 503
    with status unhealthy and database disconnected.
    """
    client = APIClient()
    with patch('django.db.connection.ensure_connection', side_effect=Exception('DB connection failed')):
        response = client.get('/api/v1/health/')

        assert response.status_code == status.HTTP_503_SERVICE_UNAVAILABLE
        assert response.data.get('status') == 'unhealthy'
        assert response.data.get('database') == 'disconnected'
        assert 'DB connection failed' in response.data.get('error')
