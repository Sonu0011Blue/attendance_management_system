"""Finds divisions, departments and semesters from the text people type in spreadsheets."""
import re

from .models import AcademicYear, Department, Division, Program, Semester

ROMAN = {'I': 1, 'II': 2, 'III': 3, 'IV': 4, 'V': 5, 'VI': 6, 'VII': 7, 'VIII': 8}


class LookupFailed(ValueError):
    """The text does not identify exactly one record. The message is shown to the person importing."""


def parse_semester_number(text) -> int:
    """Accepts 5, '5', '5.0', 'V', 'Sem 5' and 'Semester V'."""
    word = re.sub(r'^(SEMESTER|SEM)[\s.\-]*', '', str(text).strip().upper())
    word = re.sub(r'\.0$', '', word)
    number = ROMAN.get(word) or (int(word) if word.isdigit() else 0)
    if not 1 <= number <= 8:
        raise LookupFailed(f"'{text}' is not a semester number (1 to 8).")
    return number


def find_department(institution, text) -> Department:
    departments = Department.objects.filter(institution=institution) if institution else Department.objects.all()
    match = departments.filter(code__iexact=text).first() or departments.filter(name__iexact=text).first()
    if not match:
        known = ', '.join(departments.order_by('code').values_list('code', flat=True)[:15]) or 'none yet'
        raise LookupFailed(f"Department '{text}' does not exist. Departments: {known}.")
    return match


def _year_key(name):
    """'2026-27' and '2026-2027' are the same year."""
    parts = re.findall(r'\d+', name)
    return tuple(int(p) % 100 for p in parts[:2])


def find_academic_year(institution, text='') -> AcademicYear:
    years = AcademicYear.objects.filter(institution=institution) if institution else AcademicYear.objects.all()
    if not text:
        current = years.filter(is_current=True).first()
        if not current:
            raise LookupFailed('No academic year is marked as current. Add one, or fill in the academic_year column.')
        return current
    for year in years:
        if year.name.lower() == text.lower() or (_year_key(text) and _year_key(year.name) == _year_key(text)):
            return year
    raise LookupFailed(f"Academic year '{text}' does not exist. Years: {', '.join(y.name for y in years) or 'none yet'}.")


def get_or_create_semester(institution, department, semester_text, year_text='', program_text=''):
    """Returns (semester, notes). Notes say what had to be created."""
    year = find_academic_year(institution, year_text)
    number = parse_semester_number(semester_text)
    programs = department.programs.filter(is_active=True)
    notes = []
    if program_text:
        program = programs.filter(code__iexact=program_text).first() or programs.filter(name__iexact=program_text).first()
        if not program:
            raise LookupFailed(f"Programme '{program_text}' does not exist in {department.code}.")
    elif programs.count() > 1:
        raise LookupFailed(
            f"{department.code} has several programmes ({', '.join(p.code for p in programs)}). Add a program column.")
    else:
        program = programs.first()
    if not program:
        code = f"{department.institution.code}-{department.code}-BTECH"[:30]
        program = Program.objects.create(department=department, name=f"B.Tech {department.name}"[:150], code=code)
        notes.append(f"Programme {code} will be created.")
    semester, created = Semester.objects.get_or_create(
        program=program, academic_year=year, semester_number=number,
        defaults={'term_type': 'ODD' if number % 2 else 'EVEN', 'is_current': year.is_current})
    if created:
        notes.append(f"Semester {number} ({year.name}) will be created for {department.code}.")
    return semester, notes


class DivisionFinder:
    """
    Division names repeat across semesters and departments ("Division A"), so a name alone may match several classes.
    Never guesses: students or lectures in the wrong class corrupt attendance.
    """

    def __init__(self, institution=None):
        divisions = Division.objects.select_related('semester__academic_year', 'semester__program__department')
        if institution:
            divisions = divisions.filter(semester__academic_year__institution=institution)
        self.divisions = list(divisions)

    def find(self, name, department='', semester='', academic_year='') -> Division:
        wanted = name.strip().upper()
        matches = [d for d in self.divisions if wanted in (d.name.upper(), (d.code or '').upper())]
        if not matches:
            known = ', '.join(sorted({d.name for d in self.divisions})[:15]) or 'none yet'
            raise LookupFailed(f"Division '{name}' does not exist. Divisions: {known}.")
        if department:
            text = department.strip().upper()
            matches = [d for d in matches if text in (
                d.semester.program.department.code.upper(), d.semester.program.department.name.upper())]
        if semester:
            number = parse_semester_number(semester)
            matches = [d for d in matches if d.semester.semester_number == number]
        if academic_year:
            matches = [d for d in matches if _year_key(d.semester.academic_year.name) == _year_key(academic_year)]
        elif len(matches) > 1:
            matches = [d for d in matches if d.semester.academic_year.is_current] or matches
        if not matches:
            raise LookupFailed(f"No division '{name}' in that department, semester or year.")
        if len(matches) > 1:
            where = '; '.join(f"{d.semester.program.department.code} semester {d.semester.semester_number}" for d in matches[:6])
            raise LookupFailed(f"Division '{name}' exists more than once ({where}). Add department and semester columns.")
        return matches[0]
