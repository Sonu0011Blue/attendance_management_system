from typing import List, Dict, Any, Optional
from datetime import date, time, datetime
from django.utils import timezone
from django.db.models import Q
from .models import Room, RoomClosure

def check_room_availability(
    day_of_week: Optional[int] = None,
    start_time: Optional[time] = None,
    end_time: Optional[time] = None,
    session_date: Optional[date] = None,
    room_type: Optional[str] = None,
    min_capacity: Optional[int] = None,
    institution_id: Optional[int] = None,
    exclude_slot_id: Optional[int] = None,
    exclude_session_id: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Authoritative room availability service.
    Examines recurring TimetableSlots, date-specific LectureSessions, and RoomClosures
    to detect collisions and capacity constraints.
    """
    from apps.timetable.models import TimetableSlot, LectureSession

    room_qs = Room.objects.filter(is_active=True)
    if institution_id:
        room_qs = room_qs.filter(institution_id=institution_id)

    if room_type:
        room_qs = room_qs.filter(room_type=room_type.upper())

    all_rooms = list(room_qs)

    # If timing is not provided, return the room inventory list
    if not start_time or not end_time:
        return {
            'total_rooms': len(all_rooms),
            'available_rooms': [
                {
                    'id': r.id,
                    'name': r.name,
                    'room_type': r.room_type,
                    'capacity': r.capacity,
                    'building': r.building,
                    'floor': r.floor,
                    'facilities': r.facilities or [],
                    'is_available': True,
                }
                for r in all_rooms
            ],
            'occupied_rooms': [],
            'capacity_shortage_rooms': [],
        }

    # Derive day_of_week if session_date is given
    if session_date and day_of_week is None:
        day_of_week = session_date.weekday()

    # 1. Inspect Active Room Closures / Maintenance
    closure_qs = RoomClosure.objects.filter(is_active=True)
    if session_date:
        closure_qs = closure_qs.filter(start_date__lte=session_date, end_date__gte=session_date)
    else:
        today = timezone.localdate()
        closure_qs = closure_qs.filter(end_date__gte=today)

    closure_room_map = {}
    for c in closure_qs:
        # Check time overlap if closure specifies times
        if c.start_time and c.end_time:
            if c.start_time < end_time and c.end_time > start_time:
                closure_room_map[c.room_id] = c.reason
        else:
            closure_room_map[c.room_id] = c.reason

    # 2. Inspect Recurring Timetable Slots
    slot_occupations = {}
    if day_of_week is not None:
        slots_qs = TimetableSlot.objects.filter(
            day_of_week=day_of_week,
            is_active=True,
            start_time__lt=end_time,
            end_time__gt=start_time,
        ).select_related('subject__department', 'division', 'faculty', 'room')

        if institution_id:
            slots_qs = slots_qs.filter(institution_id=institution_id)
        if exclude_slot_id:
            slots_qs = slots_qs.exclude(id=exclude_slot_id)

        for s in slots_qs:
            dept_code = s.subject.department.code if s.subject and s.subject.department else 'GEN'
            slot_occupations[s.room_id] = {
                'type': 'RECURRING_SLOT',
                'subject_code': s.subject.code if s.subject else 'N/A',
                'subject_name': s.subject.name if s.subject else 'N/A',
                'division_name': s.division.name if s.division else 'N/A',
                'department_code': dept_code,
                'faculty_name': s.faculty.full_name if s.faculty else 'N/A',
                'timing': f"{s.start_time.strftime('%H:%M')}-{s.end_time.strftime('%H:%M')}",
                'message': f"Occupied by {dept_code} ({s.subject.code if s.subject else 'Class'}) for {s.division.name if s.division else ''} with {s.faculty.full_name if s.faculty else ''}",
            }

    # 3. Inspect Date-Specific Lecture Sessions (Overrides & Exceptions)
    session_occupations = {}
    if session_date:
        sessions_qs = LectureSession.objects.filter(
            session_date=session_date,
            start_time__lt=end_time,
            end_time__gt=start_time,
        ).exclude(status='CANCELLED').select_related('subject__department', 'division', 'faculty', 'room')

        if institution_id:
            sessions_qs = sessions_qs.filter(institution_id=institution_id)
        if exclude_session_id:
            sessions_qs = sessions_qs.exclude(id=exclude_session_id)

        for sess in sessions_qs:
            dept_code = sess.subject.department.code if sess.subject and sess.subject.department else 'GEN'
            session_occupations[sess.room_id] = {
                'type': 'DATE_SESSION',
                'subject_code': sess.subject.code if sess.subject else 'N/A',
                'subject_name': sess.subject.name if sess.subject else 'N/A',
                'division_name': sess.division.name if sess.division else 'N/A',
                'department_code': dept_code,
                'faculty_name': sess.faculty.full_name if sess.faculty else 'N/A',
                'timing': f"{sess.start_time.strftime('%H:%M')}-{sess.end_time.strftime('%H:%M')}",
                'message': f"Occupied on {session_date} by {dept_code} ({sess.subject.code if sess.subject else ''}) for {sess.division.name if sess.division else ''}",
            }

    available_rooms = []
    occupied_rooms = []
    capacity_shortage_rooms = []

    for r in all_rooms:
        r_info = {
            'id': r.id,
            'name': r.name,
            'room_type': r.room_type,
            'capacity': r.capacity,
            'building': r.building,
            'floor': r.floor,
            'facilities': r.facilities or [],
        }

        # Check closures
        if r.id in closure_room_map:
            r_info['is_available'] = False
            r_info['reason'] = f"Room closed for maintenance: {closure_room_map[r.id]}"
            r_info['occupation_details'] = {'type': 'MAINTENANCE', 'message': r_info['reason']}
            occupied_rooms.append(r_info)
            continue

        # Check date-session occupation (priority on exact date)
        if r.id in session_occupations:
            r_info['is_available'] = False
            r_info['reason'] = session_occupations[r.id]['message']
            r_info['occupation_details'] = session_occupations[r.id]
            occupied_rooms.append(r_info)
            continue

        # Check recurring slot occupation
        if r.id in slot_occupations:
            r_info['is_available'] = False
            r_info['reason'] = slot_occupations[r.id]['message']
            r_info['occupation_details'] = slot_occupations[r.id]
            occupied_rooms.append(r_info)
            continue

        # Room is not occupied. Now check capacity constraint
        r_info['is_available'] = True
        if min_capacity and r.capacity < min_capacity:
            r_info['capacity_deficit'] = min_capacity - r.capacity
            r_info['warning'] = f"Room capacity ({r.capacity}) is below required enrollment ({min_capacity})."
            capacity_shortage_rooms.append(r_info)
        else:
            available_rooms.append(r_info)

    # Sort available rooms: rooms with closer capacity to min_capacity first
    if min_capacity:
        available_rooms.sort(key=lambda x: (x['capacity'] < min_capacity, x['capacity']))
    else:
        available_rooms.sort(key=lambda x: x['name'])

    return {
        'total_rooms': len(all_rooms),
        'available_count': len(available_rooms),
        'occupied_count': len(occupied_rooms),
        'capacity_shortage_count': len(capacity_shortage_rooms),
        'available_rooms': available_rooms,
        'occupied_rooms': occupied_rooms,
        'capacity_shortage_rooms': capacity_shortage_rooms,
    }


def get_room_inventory_and_utilization(institution_id: Optional[int] = None) -> Dict[str, Any]:
    """
    Computes room inventory status, classroom vs laboratory division,
    weekly slot count, and utilization percentage.
    """
    from apps.timetable.models import TimetableSlot

    qs = Room.objects.filter(is_active=True)
    if institution_id:
        qs = qs.filter(institution_id=institution_id)

    rooms = list(qs)
    total_slots = TimetableSlot.objects.filter(is_active=True)
    if institution_id:
        total_slots = total_slots.filter(institution_id=institution_id)

    slot_list = list(total_slots.select_related('subject__department', 'division'))

    # Group slots by room
    room_slots_map = {}
    for s in slot_list:
        room_slots_map.setdefault(s.room_id, []).append(s)

    # Standard college teaching week has approx 36 possible periods (6 days * 6 periods)
    MAX_WEEKLY_PERIODS = 36

    room_data = []
    classrooms_count = 0
    labs_count = 0

    for r in rooms:
        r_type = r.room_type.upper()
        if 'LAB' in r_type:
            labs_count += 1
        else:
            classrooms_count += 1

        assigned_slots = room_slots_map.get(r.id, [])
        slot_count = len(assigned_slots)
        util_pct = round(min(100.0, (slot_count / MAX_WEEKLY_PERIODS) * 100), 1)

        # Department shares
        dept_shares = {}
        for s in assigned_slots:
            d_code = s.subject.department.code if s.subject and s.subject.department else 'GEN'
            dept_shares[d_code] = dept_shares.get(d_code, 0) + 1

        room_data.append({
            'id': r.id,
            'name': r.name,
            'room_type': r.room_type,
            'capacity': r.capacity,
            'building': r.building,
            'floor': r.floor,
            'facilities': r.facilities or [],
            'weekly_slots_assigned': slot_count,
            'utilization_percentage': util_pct,
            'department_shares': dept_shares,
            'is_shared_cross_dept': len(dept_shares) > 1,
        })

    avg_util = round(sum(r['utilization_percentage'] for r in room_data) / max(len(room_data), 1), 1)

    return {
        'total_rooms': len(rooms),
        'usable_rooms': len([r for r in rooms if r.capacity > 0]),
        'classrooms_count': classrooms_count,
        'laboratories_count': labs_count,
        'average_utilization_percent': avg_util,
        'rooms': room_data,
    }


def validate_proposed_rooms(
    proposed_slots: List[Dict[str, Any]],
    institution_id: Optional[int] = None
) -> Dict[str, Any]:
    """
    Validates a list of proposed timetable slots against physical room inventory,
    checking capacity, room type, and cross-department collisions.
    """
    issues = []
    feasible_count = 0

    for slot in proposed_slots:
        slot_ref = slot.get('id') or f"{slot.get('day_of_week')}_{slot.get('start_time')}"
        room_id = slot.get('room_id')
        day_of_week = slot.get('day_of_week')
        start_time_str = slot.get('start_time')
        end_time_str = slot.get('end_time')
        enrollment = slot.get('enrollment', 0)
        req_type = slot.get('session_type', 'THEORY').upper()

        if not room_id or day_of_week is None or not start_time_str or not end_time_str:
            issues.append({
                'slot_ref': slot_ref,
                'issue_type': 'INCOMPLETE_DATA',
                'message': 'Slot is missing room, day, or timing specification.'
            })
            continue

        try:
            s_time = time.fromisoformat(start_time_str) if isinstance(start_time_str, str) else start_time_str
            e_time = time.fromisoformat(end_time_str) if isinstance(end_time_str, str) else end_time_str
        except Exception:
            issues.append({
                'slot_ref': slot_ref,
                'issue_type': 'INVALID_TIME',
                'message': f"Invalid time format: {start_time_str} - {end_time_str}"
            })
            continue

        try:
            room = Room.objects.get(id=room_id)
        except Room.DoesNotExist:
            issues.append({
                'slot_ref': slot_ref,
                'issue_type': 'ROOM_NOT_FOUND',
                'message': f"Selected room ID #{room_id} does not exist in inventory."
            })
            continue

        # Check room type compatibility (e.g. LAB session should be scheduled in LAB room)
        if req_type == 'LAB' and room.room_type.upper() != 'LAB':
            issues.append({
                'slot_ref': slot_ref,
                'room_id': room.id,
                'room_name': room.name,
                'issue_type': 'ROOM_TYPE_MISMATCH',
                'message': f"Practical / Lab session requires Laboratory room, but {room.name} is classified as {room.get_room_type_display()}."
            })

        # Check capacity
        if enrollment > 0 and room.capacity < enrollment:
            issues.append({
                'slot_ref': slot_ref,
                'room_id': room.id,
                'room_name': room.name,
                'issue_type': 'CAPACITY_DEFICIT',
                'message': f"Room {room.name} has capacity {room.capacity}, but class enrollment is {enrollment} students (deficit: {enrollment - room.capacity})."
            })

        # Check live availability
        avail_res = check_room_availability(
            day_of_week=day_of_week,
            start_time=s_time,
            end_time=e_time,
            institution_id=institution_id,
        )

        occupied_match = next((occ for occ in avail_res['occupied_rooms'] if occ['id'] == room.id), None)
        if occupied_match:
            # Suggest alternatives
            alt_rooms = [
                {'id': ar['id'], 'name': ar['name'], 'capacity': ar['capacity'], 'room_type': ar['room_type']}
                for ar in avail_res['available_rooms']
                if (req_type != 'LAB' or ar['room_type'] == 'LAB') and (not enrollment or ar['capacity'] >= enrollment)
            ][:3]

            issues.append({
                'slot_ref': slot_ref,
                'room_id': room.id,
                'room_name': room.name,
                'issue_type': 'ROOM_UNAVAILABLE',
                'message': f"Room {room.name} is unavailable on {slot.get('day_name', 'this day')} {start_time_str}-{end_time_str}. Reason: {occupied_match['reason']}",
                'suggested_alternatives': alt_rooms,
            })
        else:
            feasible_count += 1

    return {
        'is_feasible': len(issues) == 0,
        'total_evaluated': len(proposed_slots),
        'feasible_slots_count': feasible_count,
        'issues_count': len(issues),
        'issues': issues,
        'summary': "All proposed rooms satisfy capacity and availability constraints." if len(issues) == 0 else f"Found {len(issues)} room feasibility issue(s) requiring coordination."
    }
