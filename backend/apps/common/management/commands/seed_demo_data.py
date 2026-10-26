"""
Demo environment seeder for College Attendance Management System (AMS).
SEEDS DISPOSABLE SYNTHETIC DATA FOR LOCAL MULTI-ROLE DEMONSTRATION ONLY.
Never run against production or protected baseline db.sqlite3.
"""
import os
import secrets
import hashlib
from datetime import date, time, timedelta
from django.utils import timezone
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.conf import settings
from apps.accounts.models import User, UserMFA, MFARecoveryCode
from apps.accounts.crypto import hash_recovery_code
from apps.academics.models import Department, Program, AcademicYear, Semester, Division, Subject
from apps.rooms.models import Room
from apps.students.models import Student
from apps.faculty.models import FacultyAssignment
from apps.timetable.models import TimetableSlot, LectureSession, LectureTopic
from apps.attendance.models import AttendanceRecord, AttendanceSessionState
from apps.corrections.models import CorrectionRequest
from apps.notifications.models import NotificationState, NotificationOutbox
from apps.audit.models import AuditEntry

PROTECTED_DB_SHA256 = "2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293"


class Command(BaseCommand):
    help = "Seeds synthetic demo data for multi-role demonstration on isolated disposable databases only."

    def add_arguments(self, parser):
        parser.add_argument(
            '--confirm-disposable-db',
            action='store_true',
            help='Explicitly acknowledge that this command is running against an isolated disposable database.'
        )

    def handle(self, *args, **options):
        # 1. Production Safety Gate
        if not getattr(settings, 'DEBUG', False):
            raise CommandError(
                "REFUSING TO EXECUTE: seed_demo_data is strictly forbidden in production environments (DEBUG=False)."
            )

        # 2. Protected Baseline SQLite Invariant Gate (AGENTS.md §2.1)
        db_conf = settings.DATABASES.get('default', {})
        db_path = str(db_conf.get('NAME', ''))

        baseline_path = os.path.normpath(os.path.join(settings.BASE_DIR, 'db.sqlite3'))
        target_path = os.path.normpath(db_path) if db_path else ''

        if target_path and (target_path == baseline_path or os.path.basename(target_path) == 'db.sqlite3'):
            raise CommandError(
                "PROTECTED DATABASE INVARIANT VIOLATION (AGENTS.md §2.1): Target database resolves directly to "
                "the protected baseline 'backend/db.sqlite3'. seed_demo_data will NEVER execute against this file. "
                "Please configure an isolated disposable database (e.g. SQLITE_DB_NAME=dev.sqlite3)."
            )

        if os.path.isfile(target_path):
            with open(target_path, 'rb') as f:
                content = f.read()
                current_hash = hashlib.sha256(content).hexdigest().upper()
                if current_hash == PROTECTED_DB_SHA256:
                    raise CommandError(
                        "PROTECTED DATABASE INVARIANT VIOLATION: Target database matches the SHA-256 fingerprint "
                        "of the protected baseline db.sqlite3. Execution halted immediately."
                    )

        # 3. Explicit Confirmation Gate
        is_automated_test = ':memory:' in db_path or 'test' in db_path
        if not options.get('confirm_disposable_db') and not is_automated_test:
            raise CommandError(
                "SAFETY CONFIRMATION REQUIRED: Please pass --confirm-disposable-db to verify you intend to seed "
                "synthetic test records into this disposable database."
            )

        self.stdout.write(self.style.NOTICE("================================================================="))
        self.stdout.write(self.style.NOTICE("SEEDING COMPREHENSIVE MULTI-ROLE DEMO ENVIRONMENT (SYNTHETIC ONLY)"))
        self.stdout.write(self.style.NOTICE("================================================================="))

        with transaction.atomic():
            demo_password = "Demo@AMS2026!"
            demo_mfa_secret = "JBSWY3DPEHPK3PXP"

            # -----------------------------------------------------------------
            # 1. ACADEMIC FOUNDATIONS & DEPARTMENT
            # -----------------------------------------------------------------
            dept_cse, _ = Department.objects.get_or_create(
                code='CSE',
                defaults={'name': 'Computer Science and Engineering'}
            )

            program, _ = Program.objects.get_or_create(
                code='BTECH-CSE',
                defaults={'department': dept_cse, 'name': 'Bachelor of Technology (CSE)', 'duration_years': 4}
            )

            ay, _ = AcademicYear.objects.get_or_create(
                name='2026-2027',
                defaults={'start_date': date(2026, 7, 1), 'end_date': date(2027, 5, 31), 'is_current': True}
            )

            sem3, _ = Semester.objects.get_or_create(
                program=program,
                academic_year=ay,
                semester_number=3,
                defaults={'term_type': 'ODD', 'is_current': True}
            )

            sem5, _ = Semester.objects.get_or_create(
                program=program,
                academic_year=ay,
                semester_number=5,
                defaults={'term_type': 'ODD', 'is_current': True}
            )

            sem7, _ = Semester.objects.get_or_create(
                program=program,
                academic_year=ay,
                semester_number=7,
                defaults={'term_type': 'ODD', 'is_current': True}
            )

            # Divisions (mapped to frontend ClassKey: TY-A, TY-B, SY-A, SY-B, BT-A, BT-B)
            div_a, _ = Division.objects.get_or_create(
                semester=sem5,
                name='Division A',
                defaults={'code': 'DIV-A'}
            )
            div_b, _ = Division.objects.get_or_create(
                semester=sem5,
                name='Division B',
                defaults={'code': 'DIV-B'}
            )
            div_sy_a, _ = Division.objects.get_or_create(
                semester=sem3,
                name='Division A',
                defaults={'code': 'DIV-SY-A'}
            )
            div_sy_b, _ = Division.objects.get_or_create(
                semester=sem3,
                name='Division B',
                defaults={'code': 'DIV-SY-B'}
            )
            div_bt_a, _ = Division.objects.get_or_create(
                semester=sem7,
                name='Division A',
                defaults={'code': 'DIV-BT-A'}
            )
            div_bt_b, _ = Division.objects.get_or_create(
                semester=sem7,
                name='Division B',
                defaults={'code': 'DIV-BT-B'}
            )

            # Multi-department academic hierarchy for institutional reporting
            dept_mech, _ = Department.objects.get_or_create(
                code='MECH',
                defaults={'name': 'Mechanical Engineering'}
            )
            dept_civil, _ = Department.objects.get_or_create(
                code='CIVIL',
                defaults={'name': 'Civil Engineering'}
            )
            dept_entc, _ = Department.objects.get_or_create(
                code='ENTC',
                defaults={'name': 'Electronics and Telecommunication'}
            )

            prog_mech, _ = Program.objects.get_or_create(
                code='BTECH-MECH',
                defaults={'department': dept_mech, 'name': 'Bachelor of Technology (MECH)', 'duration_years': 4}
            )
            prog_civil, _ = Program.objects.get_or_create(
                code='BTECH-CIVIL',
                defaults={'department': dept_civil, 'name': 'Bachelor of Technology (CIVIL)', 'duration_years': 4}
            )
            prog_entc, _ = Program.objects.get_or_create(
                code='BTECH-ENTC',
                defaults={'department': dept_entc, 'name': 'Bachelor of Technology (ENTC)', 'duration_years': 4}
            )

            sem5_mech, _ = Semester.objects.get_or_create(
                program=prog_mech,
                academic_year=ay,
                semester_number=5,
                defaults={'term_type': 'ODD', 'is_current': True}
            )
            sem5_civil, _ = Semester.objects.get_or_create(
                program=prog_civil,
                academic_year=ay,
                semester_number=5,
                defaults={'term_type': 'ODD', 'is_current': True}
            )
            sem5_entc, _ = Semester.objects.get_or_create(
                program=prog_entc,
                academic_year=ay,
                semester_number=5,
                defaults={'term_type': 'ODD', 'is_current': True}
            )

            div_mech_a, _ = Division.objects.get_or_create(
                semester=sem5_mech,
                name='Division A',
                defaults={'code': 'DIV-MECH-A'}
            )
            div_civil_a, _ = Division.objects.get_or_create(
                semester=sem5_civil,
                name='Division A',
                defaults={'code': 'DIV-CIVIL-A'}
            )
            div_entc_a, _ = Division.objects.get_or_create(
                semester=sem5_entc,
                name='Division A',
                defaults={'code': 'DIV-ENTC-A'}
            )

            # -----------------------------------------------------------------
            # 2. SYNTHETIC DEMO USERS (4 ROLES)
            # -----------------------------------------------------------------
            # Case 1: Faculty without MFA (for testing Email OTP flow)
            demo_nomfa, _ = User.objects.get_or_create(
                email='demo.nomfa@example.test',
                defaults={
                    'full_name': 'Demo Faculty (Email OTP Only)',
                    'role': 'FACULTY',
                    'department': dept_cse,
                    'is_staff': False,
                    'is_active': True
                }
            )
            demo_nomfa.set_password(demo_password)
            demo_nomfa.save()
            profile_nomfa, _ = UserMFA.objects.get_or_create(user=demo_nomfa)
            profile_nomfa.is_enabled = False
            profile_nomfa.encrypted_secret = ""
            profile_nomfa.clear_pending()
            profile_nomfa.save()

            # Case 2: Faculty with MFA Enrolled (for testing Authenticator flow)
            demo_faculty, _ = User.objects.get_or_create(
                email='demo.faculty@example.test',
                defaults={
                    'full_name': 'Demo Faculty (MFA Enrolled)',
                    'role': 'FACULTY',
                    'department': dept_cse,
                    'is_staff': False,
                    'is_active': True
                }
            )
            demo_faculty.set_password(demo_password)
            demo_faculty.save()
            profile_faculty, _ = UserMFA.objects.get_or_create(user=demo_faculty)
            profile_faculty.is_enabled = True
            profile_faculty.set_secret(demo_mfa_secret)
            profile_faculty.clear_pending()
            profile_faculty.failed_attempts = 0
            profile_faculty.locked_until = None
            profile_faculty.save()

            demo_recovery_codes = ['DEMO-RECV-0001', 'DEMO-RECV-0002', 'DEMO-RECV-0003', 'DEMO-RECV-0004']
            MFARecoveryCode.objects.filter(user=demo_faculty).delete()
            for rc in demo_recovery_codes:
                salt = secrets.token_hex(16)
                code_hash = hash_recovery_code(rc, salt)
                MFARecoveryCode.objects.create(
                    user=demo_faculty,
                    salt=salt,
                    code_hash=code_hash,
                    is_used=False
                )

            # Role: HOD with MFA Enrolled
            demo_hod, _ = User.objects.get_or_create(
                email='demo.hod@example.test',
                defaults={
                    'full_name': 'Demo HOD (MFA Enrolled)',
                    'role': 'HOD',
                    'department': dept_cse,
                    'is_staff': False,
                    'is_active': True
                }
            )
            demo_hod.set_password(demo_password)
            demo_hod.save()
            profile_hod, _ = UserMFA.objects.get_or_create(user=demo_hod)
            profile_hod.is_enabled = True
            profile_hod.set_secret(demo_mfa_secret)
            profile_hod.clear_pending()
            profile_hod.failed_attempts = 0
            profile_hod.locked_until = None
            profile_hod.save()

            MFARecoveryCode.objects.filter(user=demo_hod).delete()
            for rc in demo_recovery_codes:
                salt = secrets.token_hex(16)
                code_hash = hash_recovery_code(rc, salt)
                MFARecoveryCode.objects.create(
                    user=demo_hod,
                    salt=salt,
                    code_hash=code_hash,
                    is_used=False
                )

            # Role: ADMIN with MFA Enrolled
            demo_admin, _ = User.objects.get_or_create(
                email='demo.admin@example.test',
                defaults={
                    'full_name': 'Demo System Administrator',
                    'role': 'ADMIN',
                    'is_staff': True,
                    'is_superuser': True,
                    'is_active': True
                }
            )
            demo_admin.set_password(demo_password)
            demo_admin.save()
            profile_admin, _ = UserMFA.objects.get_or_create(user=demo_admin)
            profile_admin.is_enabled = True
            profile_admin.set_secret(demo_mfa_secret)
            profile_admin.clear_pending()
            profile_admin.failed_attempts = 0
            profile_admin.locked_until = None
            profile_admin.save()

            MFARecoveryCode.objects.filter(user=demo_admin).delete()
            for rc in demo_recovery_codes:
                salt = secrets.token_hex(16)
                code_hash = hash_recovery_code(rc, salt)
                MFARecoveryCode.objects.create(
                    user=demo_admin,
                    salt=salt,
                    code_hash=code_hash,
                    is_used=False
                )

            # Role: PRINCIPAL with MFA Enrolled
            demo_principal, _ = User.objects.get_or_create(
                email='demo.principal@example.test',
                defaults={
                    'full_name': 'Demo Principal (Dr. D. S. More)',
                    'role': 'PRINCIPAL',
                    'is_staff': False,
                    'is_superuser': False,
                    'is_active': True
                }
            )
            demo_principal.set_password(demo_password)
            demo_principal.save()
            profile_principal, _ = UserMFA.objects.get_or_create(user=demo_principal)
            profile_principal.is_enabled = True
            profile_principal.set_secret(demo_mfa_secret)
            profile_principal.clear_pending()
            profile_principal.failed_attempts = 0
            profile_principal.locked_until = None
            profile_principal.save()

            MFARecoveryCode.objects.filter(user=demo_principal).delete()
            for rc in demo_recovery_codes:
                salt = secrets.token_hex(16)
                code_hash = hash_recovery_code(rc, salt)
                MFARecoveryCode.objects.create(
                    user=demo_principal,
                    salt=salt,
                    code_hash=code_hash,
                    is_used=False
                )

            # Role: INSTITUTE_OFFICE with MFA Enrolled
            demo_office, _ = User.objects.get_or_create(
                email='demo.office@example.test',
                defaults={
                    'full_name': 'Demo Institute Office (Academic Operations)',
                    'role': 'INSTITUTE_OFFICE',
                    'is_staff': False,
                    'is_superuser': False,
                    'is_active': True
                }
            )
            demo_office.set_password(demo_password)
            demo_office.save()
            profile_office, _ = UserMFA.objects.get_or_create(user=demo_office)
            profile_office.is_enabled = True
            profile_office.set_secret(demo_mfa_secret)
            profile_office.clear_pending()
            profile_office.failed_attempts = 0
            profile_office.locked_until = None
            profile_office.save()

            MFARecoveryCode.objects.filter(user=demo_office).delete()
            for rc in demo_recovery_codes:
                salt = secrets.token_hex(16)
                code_hash = hash_recovery_code(rc, salt)
                MFARecoveryCode.objects.create(
                    user=demo_office,
                    salt=salt,
                    code_hash=code_hash,
                    is_used=False
                )

            # Departmental Teaching Faculty
            demo_mech_fac, _ = User.objects.get_or_create(
                email='demo.mech@example.test',
                defaults={
                    'full_name': 'Prof. S. R. Jadhav (MECH)',
                    'role': 'FACULTY',
                    'department': dept_mech,
                    'is_staff': False,
                    'is_active': True
                }
            )
            demo_mech_fac.set_password(demo_password)
            demo_mech_fac.save()

            demo_civil_fac, _ = User.objects.get_or_create(
                email='demo.civil@example.test',
                defaults={
                    'full_name': 'Prof. A. N. Shinde (CIVIL)',
                    'role': 'FACULTY',
                    'department': dept_civil,
                    'is_staff': False,
                    'is_active': True
                }
            )
            demo_civil_fac.set_password(demo_password)
            demo_civil_fac.save()

            demo_entc_fac, _ = User.objects.get_or_create(
                email='demo.entc@example.test',
                defaults={
                    'full_name': 'Prof. M. B. Patil (ENTC)',
                    'role': 'FACULTY',
                    'department': dept_entc,
                    'is_staff': False,
                    'is_active': True
                }
            )
            demo_entc_fac.set_password(demo_password)
            demo_entc_fac.save()

            # -----------------------------------------------------------------
            # 3. PHYSICAL ROOMS & LABORATORIES
            # -----------------------------------------------------------------
            room_204, _ = Room.objects.get_or_create(
                name='Room 204',
                defaults={'room_type': 'CLASSROOM', 'capacity': 75, 'building': 'Academic Block A', 'floor': '2nd Floor'}
            )
            room_206, _ = Room.objects.get_or_create(
                name='Room 206',
                defaults={'room_type': 'CLASSROOM', 'capacity': 75, 'building': 'Academic Block A', 'floor': '2nd Floor'}
            )
            lab_301, _ = Room.objects.get_or_create(
                name='Lab 301',
                defaults={'room_type': 'LABORATORY', 'capacity': 40, 'building': 'Computing Complex', 'floor': '3rd Floor'}
            )
            lab_302, _ = Room.objects.get_or_create(
                name='Lab 302',
                defaults={'room_type': 'LABORATORY', 'capacity': 40, 'building': 'Computing Complex', 'floor': '3rd Floor'}
            )

            # -----------------------------------------------------------------
            # 4. SUBJECTS (10 REALISTIC ACADEMIC COURSES)
            # -----------------------------------------------------------------
            sub_ml, _ = Subject.objects.get_or_create(
                semester=sem5,
                code='CS601',
                defaults={'department': dept_cse, 'name': 'Machine Learning', 'subject_type': 'THEORY', 'weekly_theory_hours': 3}
            )
            sub_cd, _ = Subject.objects.get_or_create(
                semester=sem5,
                code='CS602',
                defaults={'department': dept_cse, 'name': 'Compiler Design', 'subject_type': 'THEORY', 'weekly_theory_hours': 3}
            )
            sub_cn, _ = Subject.objects.get_or_create(
                semester=sem5,
                code='CS603',
                defaults={'department': dept_cse, 'name': 'Computer Networks', 'subject_type': 'THEORY', 'weekly_theory_hours': 3}
            )
            sub_se, _ = Subject.objects.get_or_create(
                semester=sem5,
                code='CS604',
                defaults={'department': dept_cse, 'name': 'Software Engineering', 'subject_type': 'THEORY', 'weekly_theory_hours': 3}
            )
            sub_mllab, _ = Subject.objects.get_or_create(
                semester=sem5,
                code='CS651',
                defaults={'department': dept_cse, 'name': 'Machine Learning Lab', 'subject_type': 'LAB', 'weekly_lab_hours': 2}
            )
            sub_cnlab, _ = Subject.objects.get_or_create(
                semester=sem5,
                code='CS653',
                defaults={'department': dept_cse, 'name': 'Computer Networks Lab', 'subject_type': 'LAB', 'weekly_lab_hours': 2}
            )
            sub_ds, _ = Subject.objects.get_or_create(
                semester=sem3,
                code='CS301',
                defaults={'department': dept_cse, 'name': 'Data Structures', 'subject_type': 'THEORY', 'weekly_theory_hours': 3}
            )
            sub_dm, _ = Subject.objects.get_or_create(
                semester=sem3,
                code='CS302',
                defaults={'department': dept_cse, 'name': 'Discrete Mathematics', 'subject_type': 'THEORY', 'weekly_theory_hours': 3}
            )
            sub_cloud, _ = Subject.objects.get_or_create(
                semester=sem7,
                code='CS701',
                defaults={'department': dept_cse, 'name': 'Cloud Computing', 'subject_type': 'THEORY', 'weekly_theory_hours': 3}
            )
            sub_sec, _ = Subject.objects.get_or_create(
                semester=sem7,
                code='CS702',
                defaults={'department': dept_cse, 'name': 'Information Security', 'subject_type': 'THEORY', 'weekly_theory_hours': 3}
            )

            # Subjects for other engineering departments
            sub_mech, _ = Subject.objects.get_or_create(
                semester=sem5_mech,
                code='ME501',
                defaults={'department': dept_mech, 'name': 'Heat & Mass Transfer', 'subject_type': 'THEORY', 'weekly_theory_hours': 3}
            )
            sub_civil, _ = Subject.objects.get_or_create(
                semester=sem5_civil,
                code='CE501',
                defaults={'department': dept_civil, 'name': 'Structural Mechanics', 'subject_type': 'THEORY', 'weekly_theory_hours': 3}
            )
            sub_entc, _ = Subject.objects.get_or_create(
                semester=sem5_entc,
                code='ET501',
                defaults={'department': dept_entc, 'name': 'Digital Signal Processing', 'subject_type': 'THEORY', 'weekly_theory_hours': 3}
            )

            # -----------------------------------------------------------------
            # 5. FACULTY WORKLOAD ASSIGNMENTS
            # -----------------------------------------------------------------
            assignments = [
                (demo_faculty, sub_ml, div_a),
                (demo_faculty, sub_mllab, div_a),
                (demo_faculty, sub_ds, div_sy_a),
                (demo_nomfa, sub_cn, div_a),
                (demo_nomfa, sub_cnlab, div_a),
                (demo_nomfa, sub_cd, div_b),
                (demo_nomfa, sub_se, div_b),
                (demo_mech_fac, sub_mech, div_mech_a),
                (demo_civil_fac, sub_civil, div_civil_a),
                (demo_entc_fac, sub_entc, div_entc_a),
            ]
            for fac, subj, div in assignments:
                FacultyAssignment.objects.get_or_create(
                    faculty=fac,
                    subject=subj,
                    division=div,
                    academic_year=ay,
                    defaults={'is_primary': True}
                )

            # -----------------------------------------------------------------
            # 6. SYNTHETIC STUDENTS (80 STUDENTS ACROSS DIV-A AND DIV-B)
            # -----------------------------------------------------------------
            first_names = [
                "Rahul", "Sneha", "Amit", "Pooja", "Rohan", "Priya", "Aniket", "Neha",
                "Siddharth", "Tanvi", "Vikram", "Aditi", "Omkar", "Sayali", "Pranav", "Shruti",
                "Harsh", "Gauri", "Karan", "Meera", "Yash", "Ritu", "Chinmay", "Isha",
                "Nikhil", "Kavita", "Saurabh", "Swati", "Mayur", "Pallavi", "Akash", "Ananya",
                "Tejas", "Deepali", "Abhishek", "Manasi", "Girish", "Komal", "Sanket", "Vidya"
            ]
            last_names = [
                "Sharma", "Patil", "Kulkarni", "Deshmukh", "Shinde", "Jadhav", "More", "Gaikwad",
                "Pawar", "Joshi", "Chavan", "Mane", "Sawant", "Kadam", "Bhosale", "Salunkhe",
                "Tambe", "Gore", "Bapat", "Kale", "Thorat", "Mohite", "Kharat", "Nalawade",
                "Gholap", "Vaidya", "Suryavanshi", "Ghatge", "Gondhali", "Raut", "Lohar", "Sutar",
                "Ingle", "Gawade", "Waghmare", "Kamble", "Lokhande", "Bhave", "Godbole", "Ranade"
            ]

            div_a_students = []
            for i in range(1, 41):
                fn = first_names[i - 1]
                ln = last_names[i - 1]
                prn = f"23060361241{i:03d}"
                roll = f"TY-A-{i:02d}"
                batch = 'A1' if i <= 20 else 'A2'
                st, _ = Student.objects.get_or_create(
                    prn=prn,
                    defaults={
                        'roll_number': roll,
                        'full_name': f"[DEMO] {fn} {ln}",
                        'official_email': f"demo.student{i:02d}@example.test",
                        'division': div_a,
                        'batch': batch,
                        'status': 'ACTIVE'
                    }
                )
                div_a_students.append(st)

            div_b_students = []
            for i in range(41, 81):
                fn = first_names[(i - 41) % len(first_names)]
                ln = last_names[(i - 1) % len(last_names)]
                prn = f"23060361241{i:03d}"
                roll = f"TY-B-{i - 40:02d}"
                batch = 'B1' if i <= 60 else 'B2'
                st, _ = Student.objects.get_or_create(
                    prn=prn,
                    defaults={
                        'roll_number': roll,
                        'full_name': f"[DEMO] {fn} {ln}",
                        'official_email': f"demo.student{i:02d}@example.test",
                        'division': div_b,
                        'batch': batch,
                        'status': 'ACTIVE'
                    }
                )
                div_b_students.append(st)

            # Departmental synthetic students for cross-department reporting
            dept_specs = [
                (div_mech_a, 'MECH', 81, 91),
                (div_civil_a, 'CIVIL', 91, 101),
                (div_entc_a, 'ENTC', 101, 111),
            ]
            dept_students_map = {}
            for div_target, code, start_idx, end_idx in dept_specs:
                dept_students_map[code] = []
                for i in range(start_idx, end_idx):
                    fn = first_names[(i - 1) % len(first_names)]
                    ln = last_names[(i - 1) % len(last_names)]
                    prn = f"23060361241{i:03d}"
                    roll = f"{code}-{i - start_idx + 1:02d}"
                    st, _ = Student.objects.get_or_create(
                        prn=prn,
                        defaults={
                            'roll_number': roll,
                            'full_name': f"[DEMO] {fn} {ln}",
                            'official_email': f"demo.{code.lower()}.student{i:02d}@example.test",
                            'division': div_target,
                            'batch': 'A1',
                            'status': 'ACTIVE'
                        }
                    )
                    dept_students_map[code].append(st)

            # -----------------------------------------------------------------
            # 7. WEEKLY TIMETABLE SLOTS (MONDAY TO SATURDAY)
            # -----------------------------------------------------------------
            # Slots schedule without conflicts (Faculty, Room, Division)
            slot_definitions = [
                # Monday (0)
                (0, time(9, 0), time(10, 0), demo_faculty, sub_ml, div_a, room_204, 'THEORY', ''),
                (0, time(10, 0), time(11, 0), demo_nomfa, sub_cn, div_a, room_206, 'THEORY', ''),
                (0, time(11, 0), time(12, 0), demo_nomfa, sub_cd, div_b, room_206, 'THEORY', ''),
                (0, time(14, 0), time(16, 0), demo_faculty, sub_mllab, div_a, lab_302, 'LAB', 'A1'),

                # Tuesday (1)
                (1, time(9, 0), time(10, 0), demo_nomfa, sub_cn, div_a, room_204, 'THEORY', ''),
                (1, time(10, 0), time(11, 0), demo_faculty, sub_ml, div_a, room_204, 'THEORY', ''),
                (1, time(11, 0), time(12, 0), demo_faculty, sub_ds, div_sy_a, room_206, 'THEORY', ''),
                (1, time(14, 0), time(16, 0), demo_nomfa, sub_cnlab, div_a, lab_301, 'LAB', 'A2'),

                # Wednesday (2)
                (2, time(9, 0), time(10, 0), demo_faculty, sub_ml, div_a, room_204, 'THEORY', ''),
                (2, time(10, 0), time(11, 0), demo_nomfa, sub_cd, div_b, room_206, 'THEORY', ''),
                (2, time(11, 0), time(12, 0), demo_nomfa, sub_cn, div_a, room_204, 'THEORY', ''),
                (2, time(14, 0), time(15, 0), demo_faculty, sub_ds, div_sy_a, room_206, 'THEORY', ''),

                # Thursday (3)
                (3, time(9, 0), time(10, 0), demo_nomfa, sub_cn, div_a, room_204, 'THEORY', ''),
                (3, time(10, 0), time(11, 0), demo_faculty, sub_ml, div_a, room_204, 'THEORY', ''),
                (3, time(11, 0), time(12, 0), demo_faculty, sub_ds, div_sy_a, room_206, 'THEORY', ''),
                (3, time(14, 0), time(16, 0), demo_faculty, sub_mllab, div_a, lab_302, 'LAB', 'A2'),

                # Friday (4)
                (4, time(9, 0), time(10, 0), demo_faculty, sub_ml, div_a, room_204, 'THEORY', ''),
                (4, time(10, 0), time(11, 0), demo_nomfa, sub_cn, div_a, room_204, 'THEORY', ''),
                (4, time(11, 0), time(12, 0), demo_nomfa, sub_cd, div_b, room_206, 'THEORY', ''),
                (4, time(14, 0), time(16, 0), demo_nomfa, sub_cnlab, div_a, lab_301, 'LAB', 'A1'),

                # Saturday (5)
                (5, time(9, 0), time(10, 0), demo_faculty, sub_ml, div_a, room_204, 'THEORY', ''),
                (5, time(10, 0), time(11, 0), demo_nomfa, sub_cn, div_a, room_204, 'THEORY', ''),
                (5, time(11, 0), time(12, 0), demo_faculty, sub_ds, div_sy_a, room_206, 'THEORY', ''),
            ]

            created_slots = {}
            for dow, st, et, fac, subj, div, rm, stype, bch in slot_definitions:
                slot = TimetableSlot.objects.filter(
                    academic_year=ay,
                    day_of_week=dow,
                    room=rm,
                    start_time=st
                ).first()
                if not slot:
                    # Also check by faculty to avoid unique_slot_faculty_timeslot clash
                    slot = TimetableSlot.objects.filter(
                        academic_year=ay,
                        day_of_week=dow,
                        faculty=fac,
                        start_time=st
                    ).first()

                if not slot:
                    slot = TimetableSlot.objects.create(
                        academic_year=ay,
                        day_of_week=dow,
                        room=rm,
                        start_time=st,
                        end_time=et,
                        faculty=fac,
                        division=div,
                        subject=subj,
                        session_type=stype,
                        batch=bch,
                        is_active=True
                    )
                else:
                    slot.room = rm
                    slot.faculty = fac
                    slot.division = div
                    slot.subject = subj
                    slot.end_time = et
                    slot.session_type = stype
                    slot.batch = bch
                    slot.is_active = True
                    slot.save()

                created_slots[(dow, st, fac.id)] = slot

            # -----------------------------------------------------------------
            # 8. DYNAMIC DATES & LECTURE SESSIONS
            # -----------------------------------------------------------------
            today_date = timezone.now().date()
            prototype_date = date(2026, 10, 20)
            target_dates = list({today_date, prototype_date})

            def get_or_update_session(sess_date, st_time, end_time, fac, subj, div, rm, stype, st_status, bch=''):
                s = LectureSession.objects.filter(session_date=sess_date, room=rm, start_time=st_time).first()
                if not s:
                    s = LectureSession.objects.filter(session_date=sess_date, faculty=fac, start_time=st_time).first()
                if not s:
                    s = LectureSession.objects.create(
                        session_date=sess_date,
                        start_time=st_time,
                        end_time=end_time,
                        faculty=fac,
                        subject=subj,
                        division=div,
                        room=rm,
                        session_type=stype,
                        status=st_status,
                        batch=bch,
                    )
                else:
                    s.session_date = sess_date
                    s.start_time = st_time
                    s.end_time = end_time
                    s.faculty = fac
                    s.subject = subj
                    s.division = div
                    s.room = rm
                    s.session_type = stype
                    s.status = st_status
                    s.batch = bch
                    s.save()
                return s

            for t_date in target_dates:
                # 1. demo_faculty: Conducted Session (09:00 - 10:00, CS601, Room 204)
                s1 = get_or_update_session(t_date, time(9, 0), time(10, 0), demo_faculty, sub_ml, div_a, room_204, 'THEORY', 'CONDUCTED')
                state1, _ = AttendanceSessionState.objects.get_or_create(session=s1)
                state1.status = 'FINALIZED'
                state1.finalized_by = demo_faculty
                state1.finalized_at = timezone.now()
                state1.save()

                topic1, _ = LectureTopic.objects.get_or_create(session=s1)
                topic1.structured_topic = "Unit 3: Support Vector Machines & Optimization"
                topic1.free_text_notes = "Derivation of maximal margin hyperplane; dual Lagrangian formulation."
                topic1.save()

                # Populate attendance: 32 Present, 8 Absent
                for idx, st in enumerate(div_a_students):
                    mark = 'ABSENT' if idx >= 32 else 'PRESENT'
                    AttendanceRecord.objects.get_or_create(
                        session=s1,
                        student=st,
                        defaults={'status': mark, 'marked_by': demo_faculty}
                    )

                # 2. demo_faculty: Scheduled Immediate Next Session (10:00 - 11:00, CS301, Room 206)
                s2 = get_or_update_session(t_date, time(10, 0), time(11, 0), demo_faculty, sub_ds, div_sy_a, room_206, 'THEORY', 'SCHEDULED')
                state2, _ = AttendanceSessionState.objects.get_or_create(session=s2)
                state2.status = 'DRAFT'
                state2.save()

                # 3. demo_faculty: Upcoming Lab (14:00 - 16:00, CS651, Lab 302, Batch A1)
                s3 = get_or_update_session(t_date, time(14, 0), time(16, 0), demo_faculty, sub_mllab, div_a, lab_302, 'LAB', 'SCHEDULED', bch='A1')
                state3, _ = AttendanceSessionState.objects.get_or_create(session=s3)
                state3.status = 'DRAFT'
                state3.save()

                # 4. demo_nomfa: Conducted Session (09:00 - 10:00, CS603, Room 206)
                s4 = get_or_update_session(t_date, time(9, 0), time(10, 0), demo_nomfa, sub_cn, div_a, room_206, 'THEORY', 'CONDUCTED')
                state4, _ = AttendanceSessionState.objects.get_or_create(session=s4)
                state4.status = 'FINALIZED'
                state4.finalized_by = demo_nomfa
                state4.finalized_at = timezone.now()
                state4.save()

                topic4, _ = LectureTopic.objects.get_or_create(session=s4)
                topic4.structured_topic = "Unit 4: Transport Layer Protocols (TCP vs UDP)"
                topic4.free_text_notes = "Sliding window flow control and three-way handshake."
                topic4.save()

                for idx, st in enumerate(div_a_students):
                    mark = 'ABSENT' if idx >= 32 else 'PRESENT'
                    AttendanceRecord.objects.get_or_create(
                        session=s4,
                        student=st,
                        defaults={'status': mark, 'marked_by': demo_nomfa}
                    )

                # 5. demo_nomfa: Incomplete Records Session (11:00 - 12:00, CS602, Room 206)
                s5 = get_or_update_session(t_date, time(11, 0), time(12, 0), demo_nomfa, sub_cd, div_b, room_206, 'THEORY', 'CONDUCTED')
                state5, _ = AttendanceSessionState.objects.get_or_create(session=s5)
                state5.status = 'INCOMPLETE_RECORDS'
                state5.save()

                # Mark only first 20 students in Div B (leaving 20 unmarked to justify INCOMPLETE)
                for st in div_b_students[:20]:
                    AttendanceRecord.objects.get_or_create(
                        session=s5,
                        student=st,
                        defaults={'status': 'PRESENT', 'marked_by': demo_nomfa}
                    )

                # 6. demo_nomfa: Upcoming Lab (14:00 - 16:00, CS653, Lab 301, Batch A2)
                s6 = get_or_update_session(t_date, time(14, 0), time(16, 0), demo_nomfa, sub_cnlab, div_a, lab_301, 'LAB', 'SCHEDULED', bch='A2')
                state6, _ = AttendanceSessionState.objects.get_or_create(session=s6)
                state6.status = 'DRAFT'
                state6.save()

            # -----------------------------------------------------------------
            # 9. HISTORICAL LECTURE SESSIONS (PAST 14 DAYS) & COMPLIANCE DATA
            # -----------------------------------------------------------------
            past_offsets = [1, 2, 3, 5, 7, 8, 9, 11, 12, 14]
            sample_records_for_corrections = []

            for offset in past_offsets:
                h_date = today_date - timedelta(days=offset)
                # ML History for demo_faculty
                h_s1 = get_or_update_session(h_date, time(9, 0), time(10, 0), demo_faculty, sub_ml, div_a, room_204, 'THEORY', 'CONDUCTED')
                h_state1, _ = AttendanceSessionState.objects.get_or_create(session=h_s1)
                h_state1.status = 'FINALIZED'
                h_state1.finalized_by = demo_faculty
                h_state1.finalized_at = timezone.now() - timedelta(days=offset)
                h_state1.save()

                for idx, st in enumerate(div_a_students):
                    # Ensure students 33-40 are defaulters (<75%), while 1-32 are compliant (>=85%)
                    is_absent = (idx >= 32 and (offset % 2 == 0 or offset % 3 == 0)) or (idx < 32 and offset == 14 and idx % 5 == 0)
                    rec, _ = AttendanceRecord.objects.get_or_create(
                        session=h_s1,
                        student=st,
                        defaults={
                            'status': 'ABSENT' if is_absent else 'PRESENT',
                            'marked_by': demo_faculty
                        }
                    )
                    if offset in [3, 5, 7] and is_absent:
                        sample_records_for_corrections.append(rec)

                # CN History for demo_nomfa
                h_s2 = get_or_update_session(h_date, time(10, 0), time(11, 0), demo_nomfa, sub_cn, div_a, room_206, 'THEORY', 'CONDUCTED')
                h_state2, _ = AttendanceSessionState.objects.get_or_create(session=h_s2)
                h_state2.status = 'FINALIZED'
                h_state2.finalized_by = demo_nomfa
                h_state2.finalized_at = timezone.now() - timedelta(days=offset)
                h_state2.save()

                for idx, st in enumerate(div_a_students):
                    is_absent = (idx >= 32 and (offset % 2 != 0)) or (idx < 32 and offset == 11 and idx % 7 == 0)
                    AttendanceRecord.objects.get_or_create(
                        session=h_s2,
                        student=st,
                        defaults={
                            'status': 'ABSENT' if is_absent else 'PRESENT',
                            'marked_by': demo_nomfa
                        }
                    )

                # Departmental conducted sessions for MECH, CIVIL, ENTC
                for dept_code, fac, subj, div_tgt, rm, hr in [
                    ('MECH', demo_mech_fac, sub_mech, div_mech_a, room_204, 11),
                    ('CIVIL', demo_civil_fac, sub_civil, div_civil_a, room_206, 9),
                    ('ENTC', demo_entc_fac, sub_entc, div_entc_a, lab_301, 14),
                ]:
                    d_sess = get_or_update_session(h_date, time(hr, 0), time(hr + 1, 0), fac, subj, div_tgt, rm, 'THEORY', 'CONDUCTED')
                    d_st, _ = AttendanceSessionState.objects.get_or_create(session=d_sess)
                    d_st.status = 'FINALIZED'
                    d_st.finalized_by = fac
                    d_st.finalized_at = timezone.now() - timedelta(days=offset)
                    d_st.save()

                    for idx, st in enumerate(dept_students_map.get(dept_code, [])):
                        # Make student 8 & 9 deficient (<75%)
                        is_absent = (idx >= 8 and offset % 2 == 0) or (idx < 8 and offset == 9 and idx % 3 == 0)
                        AttendanceRecord.objects.get_or_create(
                            session=d_sess,
                            student=st,
                            defaults={
                                'status': 'ABSENT' if is_absent else 'PRESENT',
                                'marked_by': fac
                            }
                        )

            # Incomplete past lecture sessions for Institute Office follow-up
            inc_sess1 = get_or_update_session(today_date - timedelta(days=1), time(14, 0), time(15, 0), demo_mech_fac, sub_mech, div_mech_a, room_204, 'THEORY', 'SCHEDULED')
            inc_st1, _ = AttendanceSessionState.objects.get_or_create(session=inc_sess1)
            inc_st1.status = 'DRAFT'
            inc_st1.save()

            inc_sess2 = get_or_update_session(today_date - timedelta(days=2), time(11, 0), time(12, 0), demo_civil_fac, sub_civil, div_civil_a, room_206, 'THEORY', 'SCHEDULED')
            inc_st2, _ = AttendanceSessionState.objects.get_or_create(session=inc_sess2)
            inc_st2.status = 'DRAFT'
            inc_st2.save()

            # Add 1 realistic CANCELLED session
            cancel_date = today_date - timedelta(days=4)
            c_sess = get_or_update_session(cancel_date, time(11, 0), time(12, 0), demo_faculty, sub_ml, div_a, room_204, 'THEORY', 'CANCELLED')
            c_sess.cancellation_reason = 'Department guest seminar on Quantum Computing in Central Auditorium; session rescheduled with HOD concurrence.'
            c_sess.cancelled_by = demo_hod
            c_sess.cancelled_at = timezone.now() - timedelta(days=4)
            c_sess.save()

            # -----------------------------------------------------------------
            # 10. REALISTIC CORRECTION REQUESTS (PENDING, APPROVED, REJECTED)
            # -----------------------------------------------------------------
            if len(sample_records_for_corrections) >= 4:
                # 1. PENDING Request 1 (demo_faculty requesting for Student 33)
                CorrectionRequest.objects.get_or_create(
                    attendance_record=sample_records_for_corrections[0],
                    requested_by=demo_faculty,
                    defaults={
                        'original_status': 'ABSENT',
                        'new_status': 'PRESENT',
                        'reason': '[DEMO] Student represented GCOEK in Smart India Hackathon finals; approved duty leave sanction order attached.',
                        'status': 'PENDING'
                    }
                )

                # 2. PENDING Request 2 (demo_nomfa requesting for Student 34)
                CorrectionRequest.objects.get_or_create(
                    attendance_record=sample_records_for_corrections[1],
                    requested_by=demo_nomfa,
                    defaults={
                        'original_status': 'ABSENT',
                        'new_status': 'PRESENT',
                        'reason': '[DEMO] Verified medical emergency; hospital admission summary and parent letter submitted to department office.',
                        'status': 'PENDING'
                    }
                )

                # 3. APPROVED Request
                cr_app, _ = CorrectionRequest.objects.get_or_create(
                    attendance_record=sample_records_for_corrections[2],
                    requested_by=demo_faculty,
                    defaults={
                        'original_status': 'ABSENT',
                        'new_status': 'PRESENT',
                        'reason': '[DEMO] University inter-college badminton tournament participation sanctioned by Sports Director.',
                        'status': 'APPROVED',
                        'reviewed_by': demo_hod,
                        'reviewed_at': timezone.now() - timedelta(days=1),
                        'review_remarks': 'Sanction verified with Sports In-charge. Approved for statutory duty leave adjustment.'
                    }
                )

                # 4. REJECTED Request
                cr_rej, _ = CorrectionRequest.objects.get_or_create(
                    attendance_record=sample_records_for_corrections[3],
                    requested_by=demo_nomfa,
                    defaults={
                        'original_status': 'ABSENT',
                        'new_status': 'PRESENT',
                        'reason': '[DEMO] Personal travel delay on national highway.',
                        'status': 'REJECTED',
                        'reviewed_by': demo_hod,
                        'reviewed_at': timezone.now() - timedelta(days=2),
                        'review_remarks': 'Statutory attendance adjustment criteria not satisfied for unexcused personal travel.'
                    }
                )

            # -----------------------------------------------------------------
            # 11. NOTIFICATIONS (STATE MACHINE & OUTBOX)
            # -----------------------------------------------------------------
            # Flag 8 defaulter students with active threshold warning state
            for st in div_a_students[32:]:
                ns, _ = NotificationState.objects.get_or_create(
                    student=st,
                    subject=sub_ml,
                    defaults={
                        'is_currently_deficient': True,
                        'last_percentage': 58.33,
                        'reminder_count': 2,
                        'first_notified_at': timezone.now() - timedelta(days=6),
                        'last_reminded_at': timezone.now() - timedelta(days=1)
                    }
                )

            # Synthetic Outbox Notices
            NotificationOutbox.objects.get_or_create(
                recipient_email=div_a_students[32].official_email,
                subject_line='[URGENT] Statutory Attendance Deficiency Notice (<75%) - CS601',
                defaults={
                    'student': div_a_students[32],
                    'body_text': f"Dear {div_a_students[32].full_name},\nYour cumulative attendance in Machine Learning (CS601) is 58.33%, falling below the statutory 75.0% threshold mandated by university ordinances. Please consult your academic mentor immediately.",
                    'notification_type': 'THRESHOLD_75_WARNING',
                    'status': 'SENT'
                }
            )
            NotificationOutbox.objects.get_or_create(
                recipient_email=div_a_students[33].official_email,
                subject_line='[URGENT] Statutory Attendance Deficiency Notice (<75%) - CS601',
                defaults={
                    'student': div_a_students[33],
                    'body_text': f"Dear {div_a_students[33].full_name},\nYour cumulative attendance in Machine Learning (CS601) is 61.50%, falling below the statutory 75.0% threshold. Regularization required.",
                    'notification_type': 'THRESHOLD_75_WARNING',
                    'status': 'PENDING'
                }
            )

            # -----------------------------------------------------------------
            # 12. IMMUTABLE AUDIT TRAIL ENTRIES
            # -----------------------------------------------------------------
            audit_events = [
                (demo_faculty, 'FINALIZE', 'LectureSession', str(s1.id), {}, {'status': 'FINALIZED', 'students_marked': 40}, 'Daily attendance entry submission'),
                (demo_nomfa, 'FINALIZE', 'LectureSession', str(s4.id), {}, {'status': 'FINALIZED', 'students_marked': 40}, 'Daily attendance entry submission'),
                (demo_hod, 'APPROVE_CORRECTION', 'CorrectionRequest', '3', {'status': 'PENDING'}, {'status': 'APPROVED'}, 'Approved duty leave adjustment'),
                (demo_hod, 'REJECT_CORRECTION', 'CorrectionRequest', '4', {'status': 'PENDING'}, {'status': 'REJECTED'}, 'Insufficient travel justification'),
                (demo_hod, 'CANCEL_SESSION', 'LectureSession', str(c_sess.id), {'status': 'SCHEDULED'}, {'status': 'CANCELLED'}, 'Institutional guest lecture reschedule'),
                (demo_admin, 'CREATE', 'TimetableSlot', '1', {}, {'subject': 'CS601', 'room': 'Room 204'}, 'Initial odd-semester timetable allocation'),
            ]

            for actor, act_type, ent_name, ent_id, old_v, new_v, rsn in audit_events:
                # Avoid duplicates by checking if exists
                if not AuditEntry.objects.filter(actor=actor, action_type=act_type, entity_name=ent_name, entity_id=ent_id).exists():
                    AuditEntry.objects.create(
                        actor=actor,
                        action_type=act_type,
                        entity_name=ent_name,
                        entity_id=ent_id,
                        old_values=old_v,
                        new_values=new_v,
                        reason=rsn,
                        client_ip='127.0.0.1'
                    )

        # -----------------------------------------------------------------
        # REPORTING & OUTPUT SUMMARY
        # -----------------------------------------------------------------
        self.stdout.write(self.style.SUCCESS("================================================================="))
        self.stdout.write(self.style.SUCCESS("DEMO DATABASE SEEDING COMPLETED SUCCESSFULLY!"))
        self.stdout.write(self.style.SUCCESS("================================================================="))
        self.stdout.write("SYNTHETIC DEMO CREDENTIALS (FOR DEVELOPMENT ONLY):")
        self.stdout.write(f"  Shared Password: {demo_password}")
        self.stdout.write(f"  TOTP Secret Key: {demo_mfa_secret} (Base32)")
        self.stdout.write(f"  Recovery Code:   {demo_recovery_codes[0]}")
        self.stdout.write("Synthetic Accounts:")
        self.stdout.write("  1. Faculty (MFA Enrolled):    demo.faculty@example.test   (Use Authenticator path)")
        self.stdout.write("  2. Faculty (No MFA Enrolled): demo.nomfa@example.test     (Use Email OTP path)")
        self.stdout.write("  3. Head of Dept (MFA):        demo.hod@example.test       (Role: HOD)")
        self.stdout.write("  4. Administrator (MFA):       demo.admin@example.test     (Role: ADMIN)")
        self.stdout.write("  5. Principal (MFA):           demo.principal@example.test (Role: PRINCIPAL)")
        self.stdout.write("  6. Institute Office (MFA):    demo.office@example.test    (Role: INSTITUTE_OFFICE)")
        self.stdout.write("Dataset Inventory:")
        self.stdout.write(f"  Synthetic Students:        {Student.objects.filter(official_email__endswith='@example.test').count()}")
        self.stdout.write(f"  Academic Subjects:         {Subject.objects.count()}")
        self.stdout.write(f"  Weekly Timetable Slots:    {TimetableSlot.objects.count()}")
        self.stdout.write(f"  Total Lecture Sessions:    {LectureSession.objects.count()}")
        self.stdout.write(f"  Attendance Records Marked: {AttendanceRecord.objects.count()}")
        self.stdout.write(f"  Correction Requests:       {CorrectionRequest.objects.count()}")
        self.stdout.write(f"  Compliance Outbox Notices: {NotificationOutbox.objects.count()}")
        self.stdout.write(f"  Immutable Audit Logs:      {AuditEntry.objects.count()}")
