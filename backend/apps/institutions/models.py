from django.db import models
from apps.common.models import TimeStampedModel

class Institution(TimeStampedModel):
    STATUS_CHOICES = [
        ('PENDING', 'Pending Setup'),
        ('ACTIVE', 'Active'),
        ('SUSPENDED', 'Suspended'),
        ('ARCHIVED', 'Archived'),
    ]

    name = models.CharField(max_length=200, help_text="Official institutional display name (e.g. Government College of Engineering, Kolhapur)")
    code = models.CharField(max_length=30, unique=True, db_index=True, help_text="Institutional acronym / short code (e.g. GCOEK)")
    slug = models.SlugField(max_length=50, unique=True, db_index=True, help_text="URL-safe unique institutional slug (e.g. gcoek)")
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='ACTIVE', db_index=True)
    
    # Contact Details
    contact_email = models.EmailField(blank=True, help_text="Primary institutional office / admin contact email")
    contact_phone = models.CharField(max_length=30, blank=True)
    address = models.TextField(blank=True)
    website = models.URLField(blank=True)

    # Dynamic Branding
    logo_url = models.CharField(max_length=500, blank=True, default='', help_text="URL or path to college crest / logo")
    brand_color = models.CharField(max_length=20, default='#1E3A8A', help_text="Primary institutional theme color hex code")
    short_name = models.CharField(max_length=50, blank=True, default='', help_text="Short institutional acronym / display abbreviation (e.g. GCOE)")
    app_display_name = models.CharField(
        max_length=100,
        blank=True,
        default='GCOEK AMS',
        help_text="Application display title in header and titles (e.g. GCOEK AMS)"
    )
    status_badge = models.CharField(
        max_length=50,
        blank=True,
        default='AUTONOMOUS',
        help_text="Institution status or affiliation badge (e.g. AUTONOMOUS, AFFILIATED)"
    )
    active_department = models.CharField(
        max_length=150,
        blank=True,
        default='Computer Science & Engineering',
        help_text="Default/primary department or programme display name"
    )
    semester_type = models.CharField(
        max_length=20,
        blank=True,
        default='Odd',
        help_text="Current academic term type (e.g. Odd, Even, Annual)"
    )
    semester_number = models.CharField(
        max_length=30,
        blank=True,
        default='',
        help_text="Current semester number or label (e.g. Sem V or 5)"
    )
    academic_year = models.CharField(
        max_length=50,
        blank=True,
        default='2026–27',
        help_text="Current institutional academic year (e.g. 2026–27)"
    )
    session_start_date = models.DateField(
        null=True,
        blank=True,
        help_text="Current academic session start date"
    )
    session_end_date = models.DateField(
        null=True,
        blank=True,
        help_text="Current academic session end date"
    )
    footer_text = models.CharField(
        max_length=300,
        blank=True,
        default='',
        help_text="Optional custom institutional footer line"
    )
    
    # Statutory & Governance Policies
    DEFAULT_ATTENDANCE_STATUS_CHOICES = [
        ('PRESENT', 'Present by Default (Mark Absentees)'),
        ('UNMARKED', 'Unmarked by Default (Explicit Entry)'),
        ('ABSENT', 'Absent by Default (Mark Attendees)'),
    ]
    default_attendance_status = models.CharField(
        max_length=20,
        choices=DEFAULT_ATTENDANCE_STATUS_CHOICES,
        default='PRESENT',
        help_text="Mandatory institutional policy governing initial attendance status for new sessions (RULE-ATT-001)"
    )
    statutory_attendance_threshold = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=75.00,
        help_text="Mandatory statutory minimum attendance percentage (RULE-ATT-001)"
    )
    faculty_correction_window_hours = models.PositiveIntegerField(
        default=24,
        help_text="Self-correction window for faculty before requiring HOD escalation (RULE-CORR-001)"
    )
    academic_calendar_type = models.CharField(
        max_length=30,
        default='SEMESTER',
        help_text="Academic organization (e.g. SEMESTER, TRIMESTER, ANNUAL)"
    )
    
    # Arbitrary safe settings (extensible per college)
    settings = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ['name']
        verbose_name = 'Institution'
        verbose_name_plural = 'Institutions'

    def __str__(self):
        return f"{self.name} ({self.code})"
