"""
System Incident Tracking and Fail-Safe Incident Recording Service (RELIAB-INC-01).

Guarantees durable recording of system faults, database contention issues,
and unhandled service errors with sanitized diagnostic payloads.
Provides a resilient fallback to JSON storage if the primary database is unavailable or locked.
"""
import os
import json
import logging
from typing import Optional, Dict, Any, List
from django.utils import timezone
from django.conf import settings
from django.db import DatabaseError, OperationalError

logger = logging.getLogger('apps.incidents')
FALLBACK_INCIDENTS_PATH = settings.BASE_DIR / 'data' / 'incidents_fallback.json'


def _record_to_fallback_json(payload: Dict[str, Any]) -> None:
    """Appends an incident to the fallback JSON storage file if the database cannot be written."""
    try:
        os.makedirs(settings.BASE_DIR / 'data', exist_ok=True)
        items = []
        if os.path.exists(FALLBACK_INCIDENTS_PATH):
            try:
                with open(FALLBACK_INCIDENTS_PATH, 'r', encoding='utf-8') as f:
                    items = json.load(f)
            except Exception:
                items = []
        items.insert(0, payload)
        # Retain last 200 incidents in fallback storage
        items = items[:200]
        with open(FALLBACK_INCIDENTS_PATH, 'w', encoding='utf-8') as f:
            json.dump(items, f, indent=2, default=str)
    except Exception as e:
        logger.error("Failed to write incident to fallback JSON file: %s", str(e))


def record_system_incident(
    incident_id: str,
    error_code: str,
    summary: str,
    sanitized_message: str = "",
    traceback_summary: str = "",
    correlation_id: str = "",
    severity: str = "HIGH",
    component: str = "SYSTEM",
    user_context: str = "",
    notes: str = ""
) -> Dict[str, Any]:
    """
    Persists a system incident to the database. If the database is locked,
    unreachable, or the table is not present, saves to resilient JSON fallback.
    """
    payload = {
        'incident_id': incident_id,
        'severity': severity,
        'status': 'NEW',
        'component': component,
        'error_code': error_code,
        'summary': summary[:255],
        'sanitized_message': sanitized_message,
        'traceback_summary': traceback_summary,
        'correlation_id': correlation_id,
        'user_context': user_context,
        'notes': notes,
        'created_at': timezone.now().isoformat(),
        'updated_at': timezone.now().isoformat(),
        'occurrence_count': 1,
    }

    try:
        from apps.operations.models import SystemIncident
        incident, created = SystemIncident.objects.get_or_create(
            incident_id=incident_id,
            defaults={
                'severity': severity,
                'status': 'NEW',
                'component': component,
                'error_code': error_code,
                'summary': summary[:255],
                'sanitized_message': sanitized_message,
                'traceback_summary': traceback_summary,
                'correlation_id': correlation_id,
                'user_context': user_context,
                'notes': notes,
            }
        )
        if not created:
            incident.occurrence_count += 1
            incident.save(update_fields=['occurrence_count', 'updated_at'])
        return {
            'incident_id': incident.incident_id,
            'severity': incident.severity,
            'status': incident.status,
            'component': incident.component,
            'error_code': incident.error_code,
            'created_at': incident.created_at.isoformat(),
        }
    except (OperationalError, DatabaseError, Exception) as db_exc:
        logger.warning(
            "Database unavailable for incident recording (%s); saving to JSON fallback: %s",
            str(db_exc), incident_id
        )
        _record_to_fallback_json(payload)
        return payload


def list_system_incidents(
    status_filter: Optional[str] = None,
    severity_filter: Optional[str] = None,
    component_filter: Optional[str] = None,
    limit: int = 50
) -> List[Dict[str, Any]]:
    """Returns a list of recent system incidents from DB or fallback storage."""
    try:
        from apps.operations.models import SystemIncident
        qs = SystemIncident.objects.all()
        if status_filter:
            qs = qs.filter(status=status_filter)
        if severity_filter:
            qs = qs.filter(severity=severity_filter)
        if component_filter:
            qs = qs.filter(component=component_filter)
        incidents = qs[:limit]
        return [
            {
                'incident_id': inc.incident_id,
                'severity': inc.severity,
                'status': inc.status,
                'component': inc.component,
                'error_code': inc.error_code,
                'summary': inc.summary,
                'sanitized_message': inc.sanitized_message,
                'traceback_summary': inc.traceback_summary,
                'correlation_id': inc.correlation_id,
                'user_context': inc.user_context,
                'occurrence_count': inc.occurrence_count,
                'notes': inc.notes,
                'created_at': inc.created_at.isoformat(),
                'updated_at': inc.updated_at.isoformat(),
                'resolved_at': inc.resolved_at.isoformat() if inc.resolved_at else None,
                'resolved_by': getattr(inc.resolved_by, 'full_name', None) if inc.resolved_by else None,
            }
            for inc in incidents
        ]
    except Exception:
        # Fallback to JSON
        if os.path.exists(FALLBACK_INCIDENTS_PATH):
            try:
                with open(FALLBACK_INCIDENTS_PATH, 'r', encoding='utf-8') as f:
                    items = json.load(f)
                if status_filter:
                    items = [it for it in items if it.get('status') == status_filter]
                if severity_filter:
                    items = [it for it in items if it.get('severity') == severity_filter]
                if component_filter:
                    items = [it for it in items if it.get('component') == component_filter]
                return items[:limit]
            except Exception:
                return []
        return []


def update_system_incident(
    incident_id: str,
    status: Optional[str] = None,
    notes: Optional[str] = None,
    resolved_by: Optional[Any] = None
) -> Optional[Dict[str, Any]]:
    """Updates incident status or notes in database or JSON fallback storage."""
    try:
        from apps.operations.models import SystemIncident
        incident = SystemIncident.objects.get(incident_id=incident_id)
        if status:
            incident.status = status
            if status == 'RESOLVED':
                incident.resolved_at = timezone.now()
                incident.resolved_by = resolved_by
        if notes is not None:
            incident.notes = notes
        incident.save()
        return {
            'incident_id': incident.incident_id,
            'status': incident.status,
            'severity': incident.severity,
            'notes': incident.notes,
            'resolved_at': incident.resolved_at.isoformat() if incident.resolved_at else None,
            'resolved_by': getattr(incident.resolved_by, 'full_name', None) if incident.resolved_by else None,
            'updated_at': incident.updated_at.isoformat(),
        }
    except Exception:
        # Fallback to updating in JSON
        if os.path.exists(FALLBACK_INCIDENTS_PATH):
            try:
                with open(FALLBACK_INCIDENTS_PATH, 'r', encoding='utf-8') as f:
                    items = json.load(f)
                updated = None
                for it in items:
                    if it.get('incident_id') == incident_id:
                        if status:
                            it['status'] = status
                            if status == 'RESOLVED':
                                it['resolved_at'] = timezone.now().isoformat()
                                it['resolved_by'] = getattr(resolved_by, 'full_name', str(resolved_by)) if resolved_by else None
                        if notes is not None:
                            it['notes'] = notes
                        it['updated_at'] = timezone.now().isoformat()
                        updated = it
                        break
                if updated:
                    with open(FALLBACK_INCIDENTS_PATH, 'w', encoding='utf-8') as f:
                        json.dump(items, f, indent=2, default=str)
                    return updated
            except Exception:
                pass
        return None

