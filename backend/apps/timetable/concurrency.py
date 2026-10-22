"""
Concurrency Synchronization Engine for Timetable & Lecture Sessions (DATA-03).

Provides deterministic resource-level mutual exclusion across both:
1. PostgreSQL: Transaction-scoped advisory locks (`pg_advisory_xact_lock`).
   Guarantees serialization of concurrent insertions and updates even when
   the target table or schedule has zero pre-existing rows (eliminating the
   TOCTOU gap inherent to empty-result `SELECT FOR UPDATE` queries).
2. SQLite (Dev / Test / Pytest): In-process thread-level mutual exclusion keyed
   on resource tuples to safely serialize concurrent worker threads.

Resources protected:
- (Faculty, Date) & (Room, Date) & (Division, Date) for dated LectureSessions.
- (Faculty, DayOfWeek) & (Room, DayOfWeek) & (Division, DayOfWeek) for TimetableSlots.
"""

import hashlib
import threading
from collections import defaultdict
from contextlib import contextmanager
from datetime import date
from typing import Optional, List, Any
from django.db import connection, transaction

# Thread-level locks for SQLite concurrency in multi-threaded test environments
_thread_lock_registry = defaultdict(threading.RLock)
_registry_guard = threading.RLock()


def compute_advisory_lock_id(resource_type: str, resource_id: int, scope: Any) -> int:
    """
    Computes a deterministic, collision-resistant 64-bit signed integer for
    PostgreSQL pg_advisory_xact_lock(bigint).

    PostgreSQL bigint range: -9,223,372,036,854,775,808 to +9,223,372,036,854,775,807.
    """
    raw_key = f"AMS_TIMETABLE:{resource_type}:{resource_id}:{scope}".encode("utf-8")
    digest = hashlib.sha256(raw_key).digest()
    return int.from_bytes(digest[:8], byteorder="big", signed=True)


@contextmanager
def lock_session_schedule(
    session_date: date,
    faculty_id: Optional[int] = None,
    room_id: Optional[int] = None,
    division_id: Optional[int] = None,
):
    """
    Acquires resource locks for dated LectureSession scheduling.
    Guarantees mutual exclusion for all creation, update, and reschedule operations
    affecting the specified faculty, room, or division on the given date.
    
    Locks are acquired in sorted order to mathematically prevent ABBA deadlocks.
    """
    resource_keys = []
    date_str = str(session_date)

    if faculty_id:
        resource_keys.append(("FACULTY", faculty_id, date_str))
    if room_id:
        resource_keys.append(("ROOM", room_id, date_str))
    if division_id:
        resource_keys.append(("DIVISION", division_id, date_str))

    # Deterministic lock ordering to prevent deadlocks
    lock_descriptors = []
    for r_type, r_id, scope in resource_keys:
        lock_id = compute_advisory_lock_id(r_type, r_id, scope)
        lock_descriptors.append((lock_id, f"{r_type}:{r_id}:{scope}"))

    lock_descriptors.sort(key=lambda item: item[0])

    # Thread locks for SQLite environments
    acquired_thread_locks = []
    if connection.vendor != "postgresql":
        with _registry_guard:
            for _, str_key in lock_descriptors:
                acquired_thread_locks.append(_thread_lock_registry[str_key])
        for t_lock in acquired_thread_locks:
            t_lock.acquire()

    try:
        with transaction.atomic():
            if connection.vendor == "postgresql":
                with connection.cursor() as cursor:
                    for lock_id, _ in lock_descriptors:
                        cursor.execute("SELECT pg_advisory_xact_lock(%s);", [lock_id])
            yield
    finally:
        for t_lock in reversed(acquired_thread_locks):
            t_lock.release()


@contextmanager
def lock_slot_schedule(
    academic_year_id: int,
    day_of_week: int,
    faculty_id: Optional[int] = None,
    room_id: Optional[int] = None,
    division_id: Optional[int] = None,
):
    """
    Acquires resource locks for recurring weekly TimetableSlot operations.
    """
    resource_keys = []
    scope = f"{academic_year_id}:{day_of_week}"

    if faculty_id:
        resource_keys.append(("SLOT_FACULTY", faculty_id, scope))
    if room_id:
        resource_keys.append(("SLOT_ROOM", room_id, scope))
    if division_id:
        resource_keys.append(("SLOT_DIVISION", division_id, scope))

    lock_descriptors = []
    for r_type, r_id, sc in resource_keys:
        lock_id = compute_advisory_lock_id(r_type, r_id, sc)
        lock_descriptors.append((lock_id, f"{r_type}:{r_id}:{sc}"))

    lock_descriptors.sort(key=lambda item: item[0])

    acquired_thread_locks = []
    if connection.vendor != "postgresql":
        with _registry_guard:
            for _, str_key in lock_descriptors:
                acquired_thread_locks.append(_thread_lock_registry[str_key])
        for t_lock in acquired_thread_locks:
            t_lock.acquire()

    try:
        with transaction.atomic():
            if connection.vendor == "postgresql":
                with connection.cursor() as cursor:
                    for lock_id, _ in lock_descriptors:
                        cursor.execute("SELECT pg_advisory_xact_lock(%s);", [lock_id])
            yield
    finally:
        for t_lock in reversed(acquired_thread_locks):
            t_lock.release()
