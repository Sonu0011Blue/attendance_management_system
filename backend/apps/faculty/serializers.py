from rest_framework import serializers
from .models import FacultyAssignment

class FacultyAssignmentSerializer(serializers.ModelSerializer):
    faculty_name = serializers.CharField(source='faculty.full_name', read_only=True)
    faculty_email = serializers.CharField(source='faculty.email', read_only=True)
    subject_name = serializers.CharField(source='subject.name', read_only=True)
    subject_code = serializers.CharField(source='subject.code', read_only=True)
    subject_type = serializers.CharField(source='subject.subject_type', read_only=True)
    division_name = serializers.CharField(source='division.name', read_only=True)
    academic_year_name = serializers.CharField(source='academic_year.name', read_only=True)

    department_id = serializers.SerializerMethodField()
    department_name = serializers.SerializerMethodField()
    department_code = serializers.SerializerMethodField()
    program_name = serializers.SerializerMethodField()
    program_code = serializers.SerializerMethodField()
    semester_number = serializers.SerializerMethodField()
    academic_year_level = serializers.SerializerMethodField()
    academic_term = serializers.SerializerMethodField()
    weekly_hours = serializers.SerializerMethodField()

    class Meta:
        model = FacultyAssignment
        fields = '__all__'

    def _get_dept(self, obj):
        if obj.department:
            return obj.department
        if obj.subject and obj.subject.department:
            return obj.subject.department
        if obj.division and hasattr(obj.division, 'semester') and obj.division.semester and hasattr(obj.division.semester, 'program'):
            return obj.division.semester.program.department
        return None

    def get_department_id(self, obj):
        dept = self._get_dept(obj)
        return dept.id if dept else None

    def get_department_name(self, obj):
        dept = self._get_dept(obj)
        return dept.name if dept else None

    def get_department_code(self, obj):
        dept = self._get_dept(obj)
        return dept.code if dept else None

    def get_program_name(self, obj):
        if obj.division and hasattr(obj.division, 'semester') and obj.division.semester and hasattr(obj.division.semester, 'program'):
            return obj.division.semester.program.name
        return None

    def get_program_code(self, obj):
        if obj.division and hasattr(obj.division, 'semester') and obj.division.semester and hasattr(obj.division.semester, 'program'):
            return obj.division.semester.program.code
        return None

    def get_semester_number(self, obj):
        if obj.division and hasattr(obj.division, 'semester') and obj.division.semester:
            return obj.division.semester.semester_number
        return None

    def get_academic_year_level(self, obj):
        sem = self.get_semester_number(obj)
        if not sem:
            return "General"
        if sem in (1, 2):
            return "First Year"
        if sem in (3, 4):
            return "Second Year"
        if sem in (5, 6):
            return "Third Year"
        if sem in (7, 8):
            return "Final Year"
        return f"Year {((sem - 1) // 2) + 1}"

    def get_academic_term(self, obj):
        if obj.division and hasattr(obj.division, 'semester') and obj.division.semester:
            return obj.division.semester.term_type
        return "ODD"

    def get_weekly_hours(self, obj):
        if not obj.subject:
            return 3
        if obj.assignment_type == 'LAB':
            return obj.subject.weekly_lab_hours or 2
        if obj.assignment_type == 'THEORY':
            return obj.subject.weekly_theory_hours or 3
        if obj.assignment_type == 'TUTORIAL':
            return 1
        return (obj.subject.weekly_theory_hours or 3) + (obj.subject.weekly_lab_hours or 2)
