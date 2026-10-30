from rest_framework import serializers
from .models import Institution
from apps.accounts.models import User
from apps.academics.models import Department, AcademicYear

class PublicInstitutionConfigSerializer(serializers.ModelSerializer):
    """Safe public branding and statutory policy metadata for frontend consumption."""
    class Meta:
        model = Institution
        fields = [
            'id',
            'name',
            'code',
            'slug',
            'short_name',
            'app_display_name',
            'status_badge',
            'active_department',
            'semester_type',
            'semester_number',
            'academic_year',
            'session_start_date',
            'session_end_date',
            'footer_text',
            'logo_url',
            'brand_color',
            'contact_email',
            'contact_phone',
            'website',
            'default_attendance_status',
            'statutory_attendance_threshold',
            'faculty_correction_window_hours',
            'academic_calendar_type',
            'status',
        ]
        read_only_fields = fields


class InstitutionSettingsSerializer(serializers.ModelSerializer):
    """Comprehensive serializer for Admin managing branding and academic settings."""
    class Meta:
        model = Institution
        fields = [
            'id',
            'name',
            'code',
            'slug',
            'short_name',
            'app_display_name',
            'status_badge',
            'active_department',
            'semester_type',
            'semester_number',
            'academic_year',
            'session_start_date',
            'session_end_date',
            'footer_text',
            'logo_url',
            'brand_color',
            'contact_email',
            'contact_phone',
            'address',
            'website',
            'default_attendance_status',
            'statutory_attendance_threshold',
            'faculty_correction_window_hours',
            'academic_calendar_type',
            'status',
            'updated_at',
        ]
        read_only_fields = ['id', 'code', 'slug', 'status', 'logo_url', 'updated_at']

    def validate_default_attendance_status(self, value):
        allowed = {'PRESENT', 'UNMARKED', 'ABSENT'}
        if value not in allowed:
            raise serializers.ValidationError(f"Default attendance policy must be one of {', '.join(allowed)}.")
        return value

    def validate_name(self, value):
        trimmed = value.strip()
        if not trimmed:
            raise serializers.ValidationError("Institution name cannot be blank.")
        return trimmed

    def validate_statutory_attendance_threshold(self, value):
        if value < 0 or value > 100:
            raise serializers.ValidationError("Statutory attendance threshold must be between 0.00% and 100.00%.")
        return value

    def validate_semester_type(self, value):
        allowed = {'Odd', 'Even', 'Annual'}
        if value and value not in allowed:
            raise serializers.ValidationError(f"Semester type must be one of {', '.join(allowed)}.")
        return value

    def validate(self, attrs):
        start = attrs.get('session_start_date', getattr(self.instance, 'session_start_date', None))
        end = attrs.get('session_end_date', getattr(self.instance, 'session_end_date', None))
        if start and end and start > end:
            raise serializers.ValidationError({"session_end_date": "Session end date must be after session start date."})
        return attrs


class InstitutionSerializer(serializers.ModelSerializer):
    """Authoritative administrative serializer for managing colleges."""
    users_count = serializers.SerializerMethodField()
    students_count = serializers.SerializerMethodField()
    departments_count = serializers.SerializerMethodField()

    class Meta:
        model = Institution
        fields = [
            'id',
            'name',
            'code',
            'slug',
            'short_name',
            'app_display_name',
            'status_badge',
            'active_department',
            'semester_type',
            'semester_number',
            'academic_year',
            'session_start_date',
            'session_end_date',
            'footer_text',
            'status',
            'contact_email',
            'contact_phone',
            'address',
            'website',
            'logo_url',
            'brand_color',
            'statutory_attendance_threshold',
            'faculty_correction_window_hours',
            'academic_calendar_type',
            'settings',
            'users_count',
            'students_count',
            'departments_count',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at', 'users_count', 'students_count', 'departments_count']

    def get_users_count(self, obj):
        return obj.users.count()

    def get_students_count(self, obj):
        return obj.students.count()

    def get_departments_count(self, obj):
        return obj.departments.count()


class DepartmentSetupInputSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=150)
    code = serializers.CharField(max_length=20)
    description = serializers.CharField(required=False, allow_blank=True, default='')


class InstitutionOnboardingSerializer(serializers.Serializer):
    """
    Comprehensive multi-step onboarding payload for registering an independent college.
    Atomic creation of Institution + Initial Departments + Academic Year + Admin/Principal accounts.
    """
    # 1. Profile & Identifiers
    name = serializers.CharField(max_length=200)
    code = serializers.CharField(max_length=30)
    slug = serializers.SlugField(max_length=50)
    contact_email = serializers.EmailField(required=False, allow_blank=True, default='')
    contact_phone = serializers.CharField(max_length=30, required=False, allow_blank=True, default='')
    address = serializers.CharField(required=False, allow_blank=True, default='')
    website = serializers.URLField(required=False, allow_blank=True, default='')

    # 2. Dynamic Branding
    brand_color = serializers.CharField(max_length=20, default='#1E3A8A')
    logo_url = serializers.CharField(max_length=500, required=False, allow_blank=True, default='')

    # 3. Governance Policies
    statutory_attendance_threshold = serializers.DecimalField(max_digits=5, decimal_places=2, default=75.00)
    faculty_correction_window_hours = serializers.IntegerField(default=24)
    academic_calendar_type = serializers.CharField(max_length=30, default='SEMESTER')

    # 4. Initial Key Accounts
    admin_full_name = serializers.CharField(max_length=255, default='Institutional Administrator')
    admin_email = serializers.EmailField()
    admin_password = serializers.CharField(required=False, allow_blank=True, default='')

    principal_full_name = serializers.CharField(max_length=255, required=False, allow_blank=True, default='Principal')
    principal_email = serializers.EmailField(required=False, allow_blank=True, default='')

    # 5. Core Structure
    departments = DepartmentSetupInputSerializer(many=True, required=False, default=list)
    academic_year_name = serializers.CharField(max_length=50, default='2026-2027')
    academic_year_start = serializers.DateField(default='2026-06-15')
    academic_year_end = serializers.DateField(default='2027-05-31')

    # 6. Status
    status = serializers.ChoiceField(choices=Institution.STATUS_CHOICES, default='ACTIVE')

    def validate_code(self, value):
        code_clean = value.strip().upper()
        if Institution.objects.filter(code=code_clean).exists():
            raise serializers.ValidationError(f"Institution with code '{code_clean}' already exists.")
        return code_clean

    def validate_slug(self, value):
        slug_clean = value.strip().lower()
        if Institution.objects.filter(slug=slug_clean).exists():
            raise serializers.ValidationError(f"Institution with slug '{slug_clean}' already exists.")
        return slug_clean
