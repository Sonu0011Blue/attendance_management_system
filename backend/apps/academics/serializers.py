from rest_framework import serializers
from .models import (
    Department, Program, AcademicYear, Semester, Division, Subject,
    FacultyAdviserAssignment, TimeSlotDefinition, AcademicCalendarEvent,
)

class DepartmentSerializer(serializers.ModelSerializer):
    class Meta:
        model = Department
        fields = '__all__'
        read_only_fields = ['institution']

class ProgramSerializer(serializers.ModelSerializer):
    department_name = serializers.CharField(source='department.name', read_only=True)

    class Meta:
        model = Program
        fields = '__all__'

class AcademicYearSerializer(serializers.ModelSerializer):
    class Meta:
        model = AcademicYear
        fields = '__all__'
        read_only_fields = ['institution']

class SemesterSerializer(serializers.ModelSerializer):
    program_name = serializers.CharField(source='program.name', read_only=True)
    academic_year_name = serializers.CharField(source='academic_year.name', read_only=True)

    class Meta:
        model = Semester
        fields = '__all__'

class DivisionSerializer(serializers.ModelSerializer):
    semester_info = serializers.CharField(source='semester.__str__', read_only=True)

    class Meta:
        model = Division
        fields = '__all__'

class SubjectSerializer(serializers.ModelSerializer):
    department_name = serializers.CharField(source='department.name', read_only=True)
    semester_info = serializers.CharField(source='semester.__str__', read_only=True)

    class Meta:
        model = Subject
        fields = '__all__'
        read_only_fields = ['institution']


class FacultyAdviserAssignmentSerializer(serializers.ModelSerializer):
    division_name = serializers.CharField(source='division.name', read_only=True)
    faculty_name = serializers.CharField(source='faculty.full_name', read_only=True)

    class Meta:
        model = FacultyAdviserAssignment
        fields = '__all__'
        read_only_fields = ['institution', 'assigned_by']


class TimeSlotDefinitionSerializer(serializers.ModelSerializer):
    class Meta:
        model = TimeSlotDefinition
        fields = '__all__'
        read_only_fields = ['institution']


class AcademicCalendarEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = AcademicCalendarEvent
        fields = '__all__'
        read_only_fields = ['institution']
