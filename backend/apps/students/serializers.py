from rest_framework import serializers
from .models import Student, StudentImportLog

def compute_student_summary(obj, metrics=None):
    try:
        if metrics is None:
            from apps.attendance.services import calculate_student_attendance
            metrics = calculate_student_attendance(obj, use_cache=True)
        pct = metrics.get('overall_percentage')
        cond = metrics.get('total_conducted', 0)
        th = metrics.get('statutory_threshold', 75.0)
        if cond == 0 or pct is None:
            risk = 'NEUTRAL'
        elif metrics.get('is_deficient', False):
            risk = 'DEFAULTER'
        elif pct < 80.0:
            risk = 'WARNING'
        else:
            risk = 'COMPLIANT'
        return {
            'overall_percentage': pct,
            'total_conducted': cond,
            'total_attended': metrics.get('total_attended', 0),
            'total_absent': metrics.get('total_absent', 0),
            'statutory_threshold': th,
            'is_deficient': metrics.get('is_deficient', False),
            'risk_category': risk,
        }
    except Exception:
        return {
            'overall_percentage': None,
            'total_conducted': 0,
            'total_attended': 0,
            'total_absent': 0,
            'statutory_threshold': 75.0,
            'is_deficient': False,
            'risk_category': 'NEUTRAL',
        }

class ClassroomStudentSerializer(serializers.ModelSerializer):
    """
    Roster-optimized serializer protecting full PRN privacy in the classroom.
    Exposes only last-4 digits + Student Name (e.g. '1234 — Rahul Sharma').
    """
    classroom_display = serializers.CharField(read_only=True)
    last_4_prn = serializers.CharField(read_only=True)
    division_name = serializers.CharField(source='division.name', read_only=True)
    attendance_summary = serializers.SerializerMethodField(read_only=True)

    class Meta:
        model = Student
        fields = [
            'id', 'roll_number', 'classroom_display', 'last_4_prn', 'full_name',
            'division', 'division_name', 'batch', 'status', 'attendance_summary'
        ]

    def get_attendance_summary(self, obj):
        return compute_student_summary(obj, self.context.get('attendance_metrics', {}).get(obj.id))

class AdminStudentSerializer(serializers.ModelSerializer):
    """
    Full administrative serializer exposing university PRN and full profile.
    """
    classroom_display = serializers.CharField(read_only=True)
    division_name = serializers.CharField(source='division.name', read_only=True)
    department_id = serializers.IntegerField(source='division.semester.program.department.id', read_only=True, default=None)
    department_name = serializers.CharField(source='division.semester.program.department.name', read_only=True, default='')
    department_code = serializers.CharField(source='division.semester.program.department.code', read_only=True, default='')
    program_id = serializers.IntegerField(source='division.semester.program.id', read_only=True, default=None)
    program_name = serializers.CharField(source='division.semester.program.name', read_only=True, default='')
    semester_id = serializers.IntegerField(source='division.semester.id', read_only=True, default=None)
    semester_number = serializers.IntegerField(source='division.semester.semester_number', read_only=True, default=None)
    academic_year_id = serializers.IntegerField(source='division.semester.academic_year.id', read_only=True, default=None)
    academic_year_name = serializers.CharField(source='division.semester.academic_year.name', read_only=True, default='')
    attendance_summary = serializers.SerializerMethodField(read_only=True)

    class Meta:
        model = Student
        fields = '__all__'
        read_only_fields = ['institution']

    def get_attendance_summary(self, obj):
        return compute_student_summary(obj, self.context.get('attendance_metrics', {}).get(obj.id))

class StudentImportSerializer(serializers.Serializer):
    file = serializers.FileField()
    division_id = serializers.IntegerField(required=False, allow_null=True)
    dry_run = serializers.BooleanField(required=False, default=False)

class StudentImportLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = StudentImportLog
        fields = '__all__'


class GuardianContactSerializer(serializers.ModelSerializer):
    class Meta:
        from .models import GuardianContact
        model = GuardianContact
        fields = '__all__'
        read_only_fields = ['institution', 'is_verified', 'verified_at', 'verified_by', 'consent_recorded_at']
