from datetime import date, time
from rest_framework import viewsets, permissions, status
from rest_framework.decorators import action
from rest_framework.response import Response
from apps.common.permissions import IsHODOrAdminRole
from apps.academics.views import MasterDataCacheHeaderMixin
from apps.institutions.middleware import get_current_institution
from .models import Room, RoomClosure
from .serializers import RoomSerializer, RoomClosureSerializer
from .services import (
    check_room_availability,
    get_room_inventory_and_utilization,
    validate_proposed_rooms
)

class RoomViewSet(MasterDataCacheHeaderMixin, viewsets.ModelViewSet):
    queryset = Room.objects.all()
    serializer_class = RoomSerializer
    filterset_fields = ['room_type', 'is_active', 'building']
    search_fields = ['name']

    def get_queryset(self):
        user = getattr(self.request, 'user', None)
        qs = Room.objects.all()
        if user and getattr(user, 'institution', None):
            qs = qs.filter(institution=user.institution)
        elif self.request.headers.get('X-Institution-Context'):
            inst = get_current_institution(self.request)
            if inst:
                qs = qs.filter(institution=inst)
        return qs

    def perform_create(self, serializer):
        inst = get_current_institution(self.request)
        serializer.save(institution=inst)

    def get_permissions(self):
        if self.action in ['create', 'update', 'partial_update', 'destroy', 'add_closure']:
            return [IsHODOrAdminRole()]
        return [permissions.IsAuthenticated()]

    @action(detail=False, methods=['get'], url_path='availability')
    def availability(self, request):
        """
        GET /api/v1/rooms/rooms/availability/
        Live room availability inspector.
        Parameters:
        - day_of_week: 0..6
        - start_time: HH:MM
        - end_time: HH:MM
        - date: YYYY-MM-DD
        - room_type: CLASSROOM / LAB
        - min_capacity: integer
        """
        inst = getattr(request.user, 'institution', None) or get_current_institution(request)
        inst_id = inst.id if inst else None

        day_param = request.query_params.get('day_of_week')
        day_of_week = int(day_param) if day_param is not None and day_param != '' else None

        date_param = request.query_params.get('date')
        session_date = None
        if date_param:
            try:
                session_date = date.fromisoformat(date_param)
            except ValueError:
                pass

        start_time = None
        start_str = request.query_params.get('start_time')
        if start_str:
            try:
                start_time = time.fromisoformat(start_str[:5])
            except ValueError:
                pass

        end_time = None
        end_str = request.query_params.get('end_time')
        if end_str:
            try:
                end_time = time.fromisoformat(end_str[:5])
            except ValueError:
                pass

        room_type = request.query_params.get('room_type')
        cap_param = request.query_params.get('min_capacity')
        min_capacity = int(cap_param) if cap_param and cap_param.isdigit() else None

        result = check_room_availability(
            day_of_week=day_of_week,
            start_time=start_time,
            end_time=end_time,
            session_date=session_date,
            room_type=room_type,
            min_capacity=min_capacity,
            institution_id=inst_id,
        )
        return Response(result)

    @action(detail=False, methods=['get'], url_path='dashboard')
    def dashboard(self, request):
        """
        GET /api/v1/rooms/rooms/dashboard/
        Institutional room capacity, weekly utilization, and cross-department sharing.
        """
        inst = getattr(request.user, 'institution', None) or get_current_institution(request)
        inst_id = inst.id if inst else None
        data = get_room_inventory_and_utilization(institution_id=inst_id)
        return Response(data)

    @action(detail=False, methods=['post'], url_path='validate_proposal_rooms')
    def validate_proposal_rooms(self, request):
        """
        POST /api/v1/rooms/rooms/validate_proposal_rooms/
        Validates proposed slots for room availability, capacity, and collisions.
        Body: { "proposed_slots": [ ... ] }
        """
        inst = getattr(request.user, 'institution', None) or get_current_institution(request)
        inst_id = inst.id if inst else None
        proposed_slots = request.data.get('proposed_slots', [])
        report = validate_proposed_rooms(proposed_slots, institution_id=inst_id)
        return Response(report)
