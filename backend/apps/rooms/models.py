from django.db import models
from django.conf import settings
from apps.common.models import TimeStampedModel

class Room(TimeStampedModel):
    TYPE_CHOICES = [
        ('CLASSROOM', 'Classroom / Lecture Hall'),
        ('LAB', 'Laboratory / Practical Room'),
        ('SEMINAR_HALL', 'Seminar Hall / Auditorium'),
    ]

    institution = models.ForeignKey(
        'institutions.Institution',
        on_delete=models.PROTECT,
        blank=True,
        related_name='rooms'
    )
    name = models.CharField(max_length=100, db_index=True)
    room_type = models.CharField(max_length=20, choices=TYPE_CHOICES, default='CLASSROOM')
    capacity = models.PositiveSmallIntegerField(default=60)
    building = models.CharField(max_length=100, blank=True)
    floor = models.CharField(max_length=50, blank=True)
    facilities = models.JSONField(default=list, blank=True, help_text="Equipment and amenities (e.g. Projector, Smart Board, AC, Computers)")
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ['name']
        unique_together = [('institution', 'name')]

    def __str__(self):
        return f"{self.name} ({self.get_room_type_display()})"

    def save(self, *args, **kwargs):
        if self.institution_id is None:
            from apps.institutions.utils import resolve_default_institution_id
            self.institution_id = resolve_default_institution_id()
        super().save(*args, **kwargs)


class RoomClosure(TimeStampedModel):
    """
    Tracks temporary closures or maintenance periods where a room cannot be allocated.
    """
    room = models.ForeignKey(Room, on_delete=models.CASCADE, related_name='closures')
    start_date = models.DateField(db_index=True)
    end_date = models.DateField(db_index=True)
    start_time = models.TimeField(null=True, blank=True, help_text="Null denotes full day closure")
    end_time = models.TimeField(null=True, blank=True)
    reason = models.CharField(max_length=255, help_text="Reason for temporary room unavailability")
    closed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='room_closures_initiated'
    )
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ['-start_date']

    def __str__(self):
        return f"Closure: {self.room.name} ({self.start_date} to {self.end_date}) - {self.reason}"
