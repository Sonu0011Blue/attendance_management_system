"""
Multi-Institution Demo Environment Seeder.
Creates multiple synthetic, tenant-isolated institutions (GCOEK and SIT)
with distinct branding, policies, overlapping academic codes (CSE, CS301, 2024CS001),
and role accounts to demonstrate full institutional multi-tenancy.
"""
import os
import hashlib
from datetime import date, time, timedelta
from django.utils import timezone
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.conf import settings

from apps.institutions.models import Institution
from apps.accounts.models import User
from apps.academics.models import Department, Program, AcademicYear, Semester, Division, Subject
from apps.rooms.models import Room
from apps.students.models import Student
from apps.faculty.models import FacultyAssignment
from apps.timetable.models import TimetableSlot, LectureSession, LectureTopic
from apps.attendance.models import AttendanceSessionState

PROTECTED_DB_SHA256 = "2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293"
DEMO_PASSWORD = "Demo@AMS2026!"


class Command(BaseCommand):
    help = "Seeds synthetic demo data for multi-institution demonstration (GCOEK + SIT + Platform Admin)."

    def add_arguments(self, parser):
        parser.add_argument(
            '--confirm-disposable-db',
            action='store_true',
            help='Explicitly acknowledge that this command is running against an isolated disposable database.'
        )

    def handle(self, *args, **options):
        # 1. Safety Gate
        db_conf = settings.DATABASES.get('default', {})
        db_path = str(db_conf.get('NAME', ''))

        baseline_path = os.path.normpath(os.path.join(settings.BASE_DIR, 'db.sqlite3'))
        target_path = os.path.normpath(db_path) if db_path else ''

        if target_path and (target_path == baseline_path or os.path.basename(target_path) == 'db.sqlite3'):
            raise CommandError("PROTECTED DATABASE INVARIANT: Cannot seed against baseline db.sqlite3.")

        if os.path.isfile(target_path):
            with open(target_path, 'rb') as f:
                current_hash = hashlib.sha256(f.read()).hexdigest().upper()
                if current_hash == PROTECTED_DB_SHA256:
                    raise CommandError("Target database matches protected SHA-256 hash. Aborting.")

        is_automated_test = ':memory:' in db_path or 'test' in db_path
        if not options.get('confirm_disposable_db') and not is_automated_test:
            raise CommandError("Please provide --confirm-disposable-db to seed the database.")

        self.stdout.write(self.style.NOTICE("Seeding Multi-Institution Demonstration Data..."))

        with transaction.atomic():
            # -------------------------------------------------------------
            # 1. Institution 1: GCOEK (Government College of Engineering)
            # -------------------------------------------------------------
            gcoek, _ = Institution.objects.update_or_create(
                code='GCOEK',
                defaults={
                    'name': 'Government College of Engineering, Kolhapur',
                    'slug': 'gcoek',
                    'status': 'ACTIVE',
                    'contact_email': 'contact@gcoe.ac.in',
                    'contact_phone': '+91 231 2605800',
                    'address': 'Vidyanagar, Kolhapur, Maharashtra 416004',
                    'website': 'https://www.gcoek.ac.in',
                    'logo_url': '/brand/gcoek-logo.svg',
                    'brand_color': '#1E3A8A',
                    'statutory_attendance_threshold': 75.0,
                    'faculty_correction_window_hours': 24,
                    'settings': {
                        'session_durations_minutes': [60, 120],
                        'enable_sms_alerts': False,
                        'timezone': 'Asia/Kolkata',
                        'secondary_brand_color': '#0284C7',
                    }
                }
            )

            # Ensure GCOEK Demo Users have passwords & institution set
            gcoek_users = [
                ('admin@gcoe.ac.in', 'ADMIN', 'GCOEK College Administrator'),
                ('principal@gcoe.ac.in', 'PRINCIPAL', 'GCOEK Principal Office'),
                ('office@gcoe.ac.in', 'INSTITUTE_OFFICE', 'GCOEK Student Section Office'),
                ('hod.cse@gcoe.ac.in', 'HOD', 'Prof. HOD Computer Science (GCOEK)'),
                ('faculty.cse@gcoe.ac.in', 'FACULTY', 'Prof. Faculty Computer Science (GCOEK)'),
            ]
            for email, role, full_name in gcoek_users:
                u, created = User.objects.get_or_create(
                    email=email,
                    defaults={
                        'role': role,
                        'full_name': full_name,
                        'institution': gcoek,
                        'is_active': True,
                    }
                )
                u.institution = gcoek
                u.role = role
                u.set_password(DEMO_PASSWORD)
                u.save()

            # -------------------------------------------------------------
            # 2. Global Platform Administrator
            # -------------------------------------------------------------
            platform_admin, _ = User.objects.get_or_create(
                email='platform.admin@ams.platform.test',
                defaults={
                    'role': 'PLATFORM_ADMIN',
                    'full_name': 'Global Platform Administrator',
                    'institution': None,
                    'is_staff': True,
                    'is_superuser': True,
                    'is_active': True,
                }
            )
            platform_admin.role = 'PLATFORM_ADMIN'
            platform_admin.institution = None
            platform_admin.is_staff = True
            platform_admin.is_superuser = True
            platform_admin.set_password(DEMO_PASSWORD)
            platform_admin.save()

            # -------------------------------------------------------------
            # 3. Institution 2: SIT (Shivaji Institute of Technology)
            # -------------------------------------------------------------
            sit, _ = Institution.objects.update_or_create(
                code='SIT',
                defaults={
                    'name': 'Shivaji Institute of Technology',
                    'slug': 'sit',
                    'status': 'ACTIVE',
                    'contact_email': 'contact@sit.edu.test',
                    'contact_phone': '+91 231 2999000',
                    'address': 'Shivaji Technological Park, Kolhapur, Maharashtra 416008',
                    'website': 'https://www.sit.edu.test',
                    'logo_url': '/brand/sit-logo.svg',
                    'brand_color': '#059669',  # Emerald green theme
                    'statutory_attendance_threshold': 80.0,  # Stricter statutory threshold!
                    'faculty_correction_window_hours': 48,  # 48 hour window!
                    'settings': {
                        'session_durations_minutes': [50, 100],
                        'enable_sms_alerts': True,
                        'timezone': 'Asia/Kolkata',
                        'secondary_brand_color': '#10B981',
                    }
                }
            )

            # SIT Demo Users
            sit_users = [
                ('admin@sit.edu.test', 'ADMIN', 'SIT Institutional Administrator'),
                ('principal@sit.edu.test', 'PRINCIPAL', 'Dr. Ramesh Shinde (Principal SIT)'),
                ('office@sit.edu.test', 'INSTITUTE_OFFICE', 'SIT Academic Registrar Office'),
                ('hod.cse@sit.edu.test', 'HOD', 'Dr. Sunita Deshmukh (HOD CSE - SIT)'),
                ('faculty@sit.edu.test', 'FACULTY', 'Prof. Vikram Patil (Faculty CSE - SIT)'),
            ]
            sit_user_objs = {}
            for email, role, full_name in sit_users:
                u, created = User.objects.get_or_create(
                    email=email,
                    defaults={
                        'role': role,
                        'full_name': full_name,
                        'institution': sit,
                        'is_active': True,
                    }
                )
                u.institution = sit
                u.role = role
                u.set_password(DEMO_PASSWORD)
                u.save()
                sit_user_objs[role] = u

            # SIT Academic Hierarchy
            ay_sit, _ = AcademicYear.objects.get_or_create(
                institution=sit,
                name='2025-2026',
                defaults={
                    'start_date': date(2025, 7, 1),
                    'end_date': date(2026, 6, 30),
                    'is_current': True,
                }
            )

            # Notice duplicate Department code 'CSE' permitted because it's scoped to SIT!
            dept_cse_sit, _ = Department.objects.get_or_create(
                institution=sit,
                code='CSE',
                defaults={
                    'name': 'Computer Science & Engineering',
                }
            )
            dept_mech_sit, _ = Department.objects.get_or_create(
                institution=sit,
                code='MECH',
                defaults={
                    'name': 'Mechanical Engineering',
                }
            )

            prog_cse_sit, _ = Program.objects.get_or_create(
                department=dept_cse_sit,
                code='SIT-BTECH-CSE',
                defaults={
                    'name': 'B.Tech in Computer Science',
                    'duration_years': 4,
                }
            )

            sem_sit, _ = Semester.objects.get_or_create(
                program=prog_cse_sit,
                academic_year=ay_sit,
                semester_number=6,
                defaults={
                    'term_type': 'EVEN',
                    'is_current': True,
                }
            )

            div_sit, _ = Division.objects.get_or_create(
                semester=sem_sit,
                name='SIT-CSE-VI',
                defaults={
                    'code': 'VI-A',
                }
            )

            # SIT Rooms
            room_lab, _ = Room.objects.get_or_create(
                institution=sit,
                name='SIT-Lab-101',
                defaults={
                    'room_type': 'LAB',
                    'capacity': 40,
                    'building': 'SIT Main Building',
                }
            )
            room_hall, _ = Room.objects.get_or_create(
                institution=sit,
                name='SIT-Hall-201',
                defaults={
                    'room_type': 'CLASSROOM',
                    'capacity': 70,
                    'building': 'SIT Science Block',
                }
            )

            # Notice duplicate Subject code 'CS301' permitted because it's scoped to SIT!
            sub_dsa_sit, _ = Subject.objects.get_or_create(
                institution=sit,
                semester=sem_sit,
                code='CS301',
                defaults={
                    'name': 'Data Structures & Algorithms (SIT Syllabus)',
                    'department': dept_cse_sit,
                    'subject_type': 'THEORY',
                    'weekly_theory_hours': 4,
                }
            )
            sub_dbms_sit, _ = Subject.objects.get_or_create(
                institution=sit,
                semester=sem_sit,
                code='CS302',
                defaults={
                    'name': 'Relational Database Systems (SIT Syllabus)',
                    'department': dept_cse_sit,
                    'subject_type': 'THEORY',
                    'weekly_theory_hours': 4,
                }
            )

            # Assign faculty to SIT Division & Subject
            faculty_user = sit_user_objs['FACULTY']
            FacultyAssignment.objects.get_or_create(
                faculty=faculty_user,
                subject=sub_dsa_sit,
                division=div_sit,
                academic_year=ay_sit,
                defaults={
                    'is_primary': True,
                }
            )

            # SIT Students (Notice duplicate PRN '2024CS001' allowed per institution!)
            student_samples = [
                ('2024CS001', '01', 'Arjun Shinde', 'arjun.shinde@sit.edu.test', 'A1'),
                ('2024CS002', '02', 'Pooja Kulkarni', 'pooja.kulkarni@sit.edu.test', 'A1'),
                ('2024CS003', '03', 'Rohan More', 'rohan.more@sit.edu.test', 'A1'),
                ('2024CS004', '04', 'Sneha Chougule', 'sneha.chougule@sit.edu.test', 'A2'),
                ('2024CS005', '05', 'Aditya Jadhav', 'aditya.jadhav@sit.edu.test', 'A2'),
                ('2024CS006', '06', 'Tanvi Salunkhe', 'tanvi.salunkhe@sit.edu.test', 'A2'),
            ]
            for prn, roll, name, email, batch in student_samples:
                Student.objects.update_or_create(
                    institution=sit,
                    prn=prn,
                    defaults={
                        'roll_number': roll,
                        'full_name': name,
                        'official_email': email,
                        'division': div_sit,
                        'batch': batch,
                        'status': 'ACTIVE',
                    }
                )

            # SIT Timetable Slot
            today = timezone.localdate()
            slot_sit, _ = TimetableSlot.objects.get_or_create(
                institution=sit,
                division=div_sit,
                subject=sub_dsa_sit,
                faculty=faculty_user,
                academic_year=ay_sit,
                day_of_week=today.weekday(),
                start_time=time(9, 0),
                end_time=time(10, 0),
                defaults={
                    'room': room_hall,
                    'session_type': 'THEORY',
                    'is_active': True,
                }
            )

            # SIT Today's Lecture Session
            sess_sit, _ = LectureSession.objects.get_or_create(
                institution=sit,
                division=div_sit,
                subject=sub_dsa_sit,
                faculty=faculty_user,
                session_date=today,
                start_time=time(9, 0),
                defaults={
                    'end_time': time(10, 0),
                    'room': room_hall,
                    'slot': slot_sit,
                    'session_type': 'THEORY',
                    'status': 'SCHEDULED',
                }
            )
            AttendanceSessionState.objects.get_or_create(session=sess_sit, defaults={'status': 'DRAFT'})

        self.stdout.write(self.style.SUCCESS("Multi-Institution Demo Dataset successfully initialized!"))
        self.stdout.write(self.style.SUCCESS(f"- GCOEK: Institution #{gcoek.id} (5 accounts, Blue theme)"))
        self.stdout.write(self.style.SUCCESS(f"- SIT: Institution #{sit.id} (5 accounts, Emerald theme, overlapping codes)"))
        self.stdout.write(self.style.SUCCESS("- Platform Admin: platform.admin@ams.platform.test (Global scope)"))
