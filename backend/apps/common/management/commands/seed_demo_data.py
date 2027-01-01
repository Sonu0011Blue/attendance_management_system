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
from apps.timetable.models import TimetableSlot, LectureSession, LectureTopic, TimetableChangeRequest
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
            # 1. ACADEMIC FOUNDATIONS & DEPARTMENT (GCOEK MULTI-TENANCY SCOPED)
            # -----------------------------------------------------------------
            from apps.institutions.models import Institution
            inst_gcoek = Institution.objects.filter(code='GCOEK').first()
            if not inst_gcoek:
                inst_gcoek, _ = Institution.objects.get_or_create(
                    code='GCOEK',
                    defaults={
                        'name': 'Government College of Engineering, Kolhapur (Autonomous)',
                        'slug': 'gcoek',
                        'status': 'ACTIVE',
                        'app_display_name': 'GCOEK AMS',
                        'active_department': 'Computer Science & Engineering',
                        'status_badge': 'AUTONOMOUS',
                        'statutory_attendance_threshold': 80.00,
                        'faculty_correction_window_hours': 24,
                    }
                )

            dept_cse = Department.objects.filter(code='CSE', institution=inst_gcoek).first()
            if not dept_cse:
                dept_cse, _ = Department.objects.get_or_create(
                    code='CSE',
                    institution=inst_gcoek,
                    defaults={'name': 'Computer Science and Engineering'}
                )

            program, _ = Program.objects.get_or_create(
                code='BTECH-CSE',
                defaults={'department': dept_cse, 'name': 'Bachelor of Technology (CSE)', 'duration_years': 4}
            )

            ay = AcademicYear.objects.filter(name='2026-2027', institution=inst_gcoek).first()
            if not ay:
                ay, _ = AcademicYear.objects.get_or_create(
                    name='2026-2027',
                    institution=inst_gcoek,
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
            dept_mech = Department.objects.filter(code='MECH', institution=inst_gcoek).first()
            if not dept_mech:
                dept_mech, _ = Department.objects.get_or_create(
                    code='MECH',
                    institution=inst_gcoek,
                    defaults={'name': 'Mechanical Engineering'}
                )
            dept_civil = Department.objects.filter(code='CIVIL', institution=inst_gcoek).first()
            if not dept_civil:
                dept_civil, _ = Department.objects.get_or_create(
                    code='CIVIL',
                    institution=inst_gcoek,
                    defaults={'name': 'Civil Engineering'}
                )
            dept_entc = Department.objects.filter(code='ENTC', institution=inst_gcoek).first()
            if not dept_entc:
                dept_entc, _ = Department.objects.get_or_create(
                    code='ENTC',
                    institution=inst_gcoek,
                    defaults={'name': 'Electronics and Telecommunication'}
                )
            dept_aids = Department.objects.filter(code='AIDS', institution=inst_gcoek).first()
            if not dept_aids:
                dept_aids, _ = Department.objects.get_or_create(
                    code='AIDS',
                    institution=inst_gcoek,
                    defaults={'name': 'Artificial Intelligence and Data Science'}
                )
            dept_fe = Department.objects.filter(code='FE', institution=inst_gcoek).first()
            if not dept_fe:
                dept_fe, _ = Department.objects.get_or_create(
                    code='FE',
                    institution=inst_gcoek,
                    defaults={'name': 'First Year Engineering & Basic Sciences'}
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
            prog_aids, _ = Program.objects.get_or_create(
                code='BTECH-AIDS',
                defaults={'department': dept_aids, 'name': 'Bachelor of Technology (AIDS)', 'duration_years': 4}
            )
            prog_fe, _ = Program.objects.get_or_create(
                code='FE-ENG',
                defaults={'department': dept_fe, 'name': 'First Year Engineering', 'duration_years': 1}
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
            sem5_aids, _ = Semester.objects.get_or_create(
                program=prog_aids,
                academic_year=ay,
                semester_number=5,
                defaults={'term_type': 'ODD', 'is_current': True}
            )
            sem1_fe, _ = Semester.objects.get_or_create(
                program=prog_fe,
                academic_year=ay,
                semester_number=1,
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
            div_aids_a, _ = Division.objects.get_or_create(
                semester=sem5_aids,
                name='Division A',
                defaults={'code': 'DIV-AIDS-A'}
            )
            div_fe_1, _ = Division.objects.get_or_create(
                semester=sem1_fe,
                name='Division 1',
                defaults={'code': 'DIV-FE-1'}
            )

            # -----------------------------------------------------------------
            # 2. SYNTHETIC DEMO USERS (4 ROLES)
            # -----------------------------------------------------------------
            # Case 1: Faculty without MFA (for testing Email OTP flow)
            demo_nomfa, _ = User.objects.get_or_create(
                email='demo.nomfa@example.test',
                defaults={
                    'institution': inst_gcoek,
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
                    'institution': inst_gcoek,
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
                    'institution': inst_gcoek,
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
                    'institution': inst_gcoek,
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
                    'institution': inst_gcoek,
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
                    'institution': inst_gcoek,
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
                    'institution': inst_gcoek,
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
                    'institution': inst_gcoek,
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
                    'institution': inst_gcoek,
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
            room_204 = Room.objects.filter(name='Room 204', institution=inst_gcoek).first()
            if not room_204:
                room_204, _ = Room.objects.get_or_create(
                    name='Room 204',
                    institution=inst_gcoek,
                    defaults={'room_type': 'CLASSROOM', 'capacity': 75, 'building': 'Academic Block A', 'floor': '2nd Floor'}
                )
            room_206 = Room.objects.filter(name='Room 206', institution=inst_gcoek).first()
            if not room_206:
                room_206, _ = Room.objects.get_or_create(
                    name='Room 206',
                    institution=inst_gcoek,
                    defaults={'room_type': 'CLASSROOM', 'capacity': 75, 'building': 'Academic Block A', 'floor': '2nd Floor'}
                )
            lab_301 = Room.objects.filter(name='Lab 301', institution=inst_gcoek).first()
            if not lab_301:
                lab_301, _ = Room.objects.get_or_create(
                    name='Lab 301',
                    institution=inst_gcoek,
                    defaults={'room_type': 'LABORATORY', 'capacity': 40, 'building': 'Computing Complex', 'floor': '3rd Floor'}
                )
            lab_302 = Room.objects.filter(name='Lab 302', institution=inst_gcoek).first()
            if not lab_302:
                lab_302, _ = Room.objects.get_or_create(
                    name='Lab 302',
                    institution=inst_gcoek,
                    defaults={'room_type': 'LABORATORY', 'capacity': 40, 'building': 'Computing Complex', 'floor': '3rd Floor'}
                )
            lab_303 = Room.objects.filter(name='Lab 303', institution=inst_gcoek).first()
            if not lab_303:
                lab_303, _ = Room.objects.get_or_create(
                    name='Lab 303',
                    institution=inst_gcoek,
                    defaults={'room_type': 'LABORATORY', 'capacity': 40, 'building': 'Computing Complex', 'floor': '3rd Floor'}
                )
            room_205 = Room.objects.filter(name='Room 205', institution=inst_gcoek).first()
            if not room_205:
                room_205, _ = Room.objects.get_or_create(
                    name='Room 205',
                    institution=inst_gcoek,
                    defaults={'room_type': 'CLASSROOM', 'capacity': 75, 'building': 'Academic Block A', 'floor': '2nd Floor'}
                )
            room_207 = Room.objects.filter(name='Room 207', institution=inst_gcoek).first()
            if not room_207:
                room_207, _ = Room.objects.get_or_create(
                    name='Room 207',
                    institution=inst_gcoek,
                    defaults={'room_type': 'CLASSROOM', 'capacity': 75, 'building': 'Academic Block A', 'floor': '2nd Floor'}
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

            # Subjects for other engineering departments & multi-department allocations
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
            sub_ai, _ = Subject.objects.get_or_create(
                semester=sem5_aids,
                code='AI501',
                defaults={'department': dept_aids, 'name': 'Machine Learning & Neural Systems', 'subject_type': 'THEORY', 'weekly_theory_hours': 3}
            )
            sub_ailab, _ = Subject.objects.get_or_create(
                semester=sem5_aids,
                code='AI551',
                defaults={'department': dept_aids, 'name': 'Machine Learning Lab', 'subject_type': 'LAB', 'weekly_lab_hours': 2}
            )
            sub_math, _ = Subject.objects.get_or_create(
                semester=sem1_fe,
                code='MA101',
                defaults={'department': dept_fe, 'name': 'Engineering Mathematics I', 'subject_type': 'THEORY', 'weekly_theory_hours': 3}
            )
            sub_mathtut, _ = Subject.objects.get_or_create(
                semester=sem1_fe,
                code='MA151',
                defaults={'department': dept_fe, 'name': 'Computational Mathematics Tutorial', 'subject_type': 'LAB', 'weekly_lab_hours': 1}
            )

            # -----------------------------------------------------------------
            # 5. FACULTY WORKLOAD ASSIGNMENTS (NORMALIZED MULTI-DEPARTMENT ALLOCATION)
            # -----------------------------------------------------------------
            assignments = [
                (demo_faculty, sub_ml, div_a, 'THEORY', '', dept_cse),
                (demo_faculty, sub_mllab, div_a, 'LAB', 'A1', dept_cse),
                (demo_faculty, sub_ds, div_sy_a, 'THEORY', '', dept_cse),
                # demo_nomfa teaches across 3 distinct departments (CSE, AIDS, FE)
                (demo_nomfa, sub_cn, div_a, 'THEORY', '', dept_cse),
                (demo_nomfa, sub_cnlab, div_a, 'LAB', 'A1', dept_cse),
                (demo_nomfa, sub_cnlab, div_a, 'LAB', 'A2', dept_cse),
                (demo_nomfa, sub_cd, div_b, 'THEORY', '', dept_cse),
                (demo_nomfa, sub_se, div_b, 'THEORY', '', dept_cse),
                (demo_nomfa, sub_ai, div_aids_a, 'THEORY', '', dept_aids),
                (demo_nomfa, sub_ailab, div_aids_a, 'LAB', 'B1', dept_aids),
                (demo_nomfa, sub_math, div_fe_1, 'THEORY', '', dept_fe),
                (demo_nomfa, sub_mathtut, div_fe_1, 'TUTORIAL', 'T1', dept_fe),
                # Departmental faculty
                (demo_mech_fac, sub_mech, div_mech_a, 'THEORY', '', dept_mech),
                (demo_civil_fac, sub_civil, div_civil_a, 'THEORY', '', dept_civil),
                (demo_entc_fac, sub_entc, div_entc_a, 'THEORY', '', dept_entc),
            ]
            assignment_map = {}
            for fac, subj, div, atype, bch, dep in assignments:
                fa, _ = FacultyAssignment.objects.get_or_create(
                    faculty=fac,
                    subject=subj,
                    division=div,
                    academic_year=ay,
                    batch=bch,
                    defaults={
                        'is_primary': True,
                        'department': dep,
                        'institution': inst_gcoek,
                        'assignment_type': atype,
                        'is_active': True,
                    }
                )
                fa.department = dep
                fa.institution = inst_gcoek
                fa.assignment_type = atype
                fa.is_active = True
                fa.save()
                assignment_map[(fac.id, subj.id, div.id, bch)] = fa
                if not bch:
                    assignment_map[(fac.id, subj.id, div.id)] = fa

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

            # Computer Science & Engineering - Second Year (SE / Sem 3)
            div_sy_a_students = []
            for i in range(1, 31):
                fn = first_names[(i + 2) % len(first_names)]
                ln = last_names[(i + 2) % len(last_names)]
                prn = f"24060361241{i:03d}"
                roll = f"SY-A-{i:02d}"
                batch = 'A1' if i <= 15 else 'A2'
                st, _ = Student.objects.get_or_create(
                    prn=prn,
                    defaults={
                        'roll_number': roll,
                        'full_name': f"[DEMO] {fn} {ln}",
                        'official_email': f"demo.sy.student{i:02d}@example.test",
                        'division': div_sy_a,
                        'batch': batch,
                        'status': 'ACTIVE'
                    }
                )
                div_sy_a_students.append(st)

            div_sy_b_students = []
            for i in range(1, 31):
                fn = first_names[(i + 7) % len(first_names)]
                ln = last_names[(i + 7) % len(last_names)]
                prn = f"24060361242{i:03d}"
                roll = f"SY-B-{i:02d}"
                batch = 'B1' if i <= 15 else 'B2'
                st, _ = Student.objects.get_or_create(
                    prn=prn,
                    defaults={
                        'roll_number': roll,
                        'full_name': f"[DEMO] {fn} {ln}",
                        'official_email': f"demo.sy.b.student{i:02d}@example.test",
                        'division': div_sy_b,
                        'batch': batch,
                        'status': 'ACTIVE'
                    }
                )
                div_sy_b_students.append(st)

            # Computer Science & Engineering - Final Year (BE / B.Tech / Sem 7)
            div_bt_a_students = []
            for i in range(1, 31):
                fn = first_names[(i + 12) % len(first_names)]
                ln = last_names[(i + 12) % len(last_names)]
                prn = f"21060361241{i:03d}"
                roll = f"BT-A-{i:02d}"
                batch = 'A1' if i <= 15 else 'A2'
                st, _ = Student.objects.get_or_create(
                    prn=prn,
                    defaults={
                        'roll_number': roll,
                        'full_name': f"[DEMO] {fn} {ln}",
                        'official_email': f"demo.bt.student{i:02d}@example.test",
                        'division': div_bt_a,
                        'batch': batch,
                        'status': 'ACTIVE'
                    }
                )
                div_bt_a_students.append(st)

            div_bt_b_students = []
            for i in range(1, 31):
                fn = first_names[(i + 17) % len(first_names)]
                ln = last_names[(i + 17) % len(last_names)]
                prn = f"21060361242{i:03d}"
                roll = f"BT-B-{i:02d}"
                batch = 'B1' if i <= 15 else 'B2'
                st, _ = Student.objects.get_or_create(
                    prn=prn,
                    defaults={
                        'roll_number': roll,
                        'full_name': f"[DEMO] {fn} {ln}",
                        'official_email': f"demo.bt.b.student{i:02d}@example.test",
                        'division': div_bt_b,
                        'batch': batch,
                        'status': 'ACTIVE'
                    }
                )
                div_bt_b_students.append(st)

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

            # Cross-department synthetic students for AIDS and FE
            div_aids_students = []
            for i in range(1, 21):
                fn = first_names[(i + 5) % len(first_names)]
                ln = last_names[(i + 5) % len(last_names)]
                prn = f"23060361242{i:03d}"
                roll = f"AIDS-A-{i:02d}"
                st, _ = Student.objects.get_or_create(
                    prn=prn,
                    defaults={
                        'roll_number': roll,
                        'full_name': f"[DEMO] {fn} {ln}",
                        'official_email': f"demo.aids.student{i:02d}@example.test",
                        'division': div_aids_a,
                        'batch': 'B1' if i <= 10 else 'B2',
                        'status': 'ACTIVE'
                    }
                )
                div_aids_students.append(st)

            div_fe_students = []
            for i in range(1, 21):
                fn = first_names[(i + 15) % len(first_names)]
                ln = last_names[(i + 15) % len(last_names)]
                prn = f"23060361243{i:03d}"
                roll = f"FE-1-{i:02d}"
                st, _ = Student.objects.get_or_create(
                    prn=prn,
                    defaults={
                        'roll_number': roll,
                        'full_name': f"[DEMO] {fn} {ln}",
                        'official_email': f"demo.fe.student{i:02d}@example.test",
                        'division': div_fe_1,
                        'batch': 'T1' if i <= 10 else 'T2',
                        'status': 'ACTIVE'
                    }
                )
                div_fe_students.append(st)

            # -----------------------------------------------------------------
            # 7. WEEKLY TIMETABLE SLOTS (MONDAY TO SATURDAY)
            # -----------------------------------------------------------------
            # Slots schedule without conflicts (Faculty, Room, Division)
            # demo_nomfa has cross-department teaching across CSE, AIDS, and FE
            slot_definitions = [
                # Monday (0)
                (0, time(9, 0), time(10, 0), demo_faculty, sub_ml, div_a, room_204, 'THEORY', ''),
                (0, time(10, 0), time(11, 0), demo_nomfa, sub_cn, div_a, room_206, 'THEORY', ''),
                (0, time(11, 0), time(12, 0), demo_nomfa, sub_cd, div_b, room_206, 'THEORY', ''),
                (0, time(14, 0), time(15, 0), demo_nomfa, sub_ai, div_aids_a, room_204, 'THEORY', ''),
                (0, time(14, 0), time(16, 0), demo_faculty, sub_mllab, div_a, lab_302, 'LAB', 'A1'),

                # Tuesday (1)
                (1, time(9, 0), time(10, 0), demo_nomfa, sub_cn, div_a, room_204, 'THEORY', ''),
                (1, time(10, 0), time(11, 0), demo_faculty, sub_ml, div_a, room_204, 'THEORY', ''),
                (1, time(11, 0), time(12, 0), demo_faculty, sub_ds, div_sy_a, room_206, 'THEORY', ''),
                (1, time(11, 0), time(12, 0), demo_nomfa, sub_math, div_fe_1, room_204, 'THEORY', ''),
                (1, time(14, 0), time(16, 0), demo_nomfa, sub_cnlab, div_a, lab_301, 'LAB', 'A2'),

                # Wednesday (2)
                (2, time(9, 0), time(10, 0), demo_faculty, sub_ml, div_a, room_204, 'THEORY', ''),
                (2, time(10, 0), time(11, 0), demo_nomfa, sub_cd, div_b, room_206, 'THEORY', ''),
                (2, time(11, 0), time(12, 0), demo_nomfa, sub_cn, div_a, room_204, 'THEORY', ''),
                (2, time(14, 0), time(15, 0), demo_faculty, sub_ds, div_sy_a, room_206, 'THEORY', ''),
                (2, time(14, 0), time(16, 0), demo_nomfa, sub_ailab, div_aids_a, lab_302, 'LAB', 'B1'),

                # Thursday (3)
                (3, time(9, 0), time(10, 0), demo_nomfa, sub_cn, div_a, room_204, 'THEORY', ''),
                (3, time(10, 0), time(11, 0), demo_faculty, sub_ml, div_a, room_204, 'THEORY', ''),
                (3, time(11, 0), time(12, 0), demo_faculty, sub_ds, div_sy_a, room_206, 'THEORY', ''),
                (3, time(11, 0), time(12, 0), demo_nomfa, sub_ai, div_aids_a, room_204, 'THEORY', ''),
                (3, time(14, 0), time(15, 0), demo_nomfa, sub_mathtut, div_fe_1, room_206, 'LAB', 'T1'),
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
                (5, time(11, 0), time(12, 0), demo_nomfa, sub_math, div_fe_1, room_204, 'THEORY', ''),
            ]

            created_slots = {}
            for dow, st, et, fac, subj, div, rm, stype, bch in slot_definitions:
                fa_slot = assignment_map.get((fac.id, subj.id, div.id, bch)) or assignment_map.get((fac.id, subj.id, div.id))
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
                        institution=inst_gcoek,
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
                        assignment=fa_slot,
                        is_active=True
                    )
                else:
                    slot.institution = inst_gcoek
                    slot.room = rm
                    slot.faculty = fac
                    slot.division = div
                    slot.subject = subj
                    slot.end_time = et
                    slot.session_type = stype
                    slot.batch = bch
                    slot.assignment = fa_slot
                    slot.is_active = True
                    slot.save()

                created_slots[(dow, st, fac.id)] = slot

            # -----------------------------------------------------------------
            # 8. DYNAMIC DATES & LECTURE SESSIONS (ALL OPERATIONAL STATES)
            # -----------------------------------------------------------------
            today_date = timezone.now().date()
            prototype_date = date(2026, 10, 20)
            target_dates = sorted(list({today_date, prototype_date}))

            def get_or_update_session(sess_date, st_time, end_time, fac, subj, div, rm, stype, st_status, bch=''):
                fa_sess = assignment_map.get((fac.id, subj.id, div.id, bch)) or assignment_map.get((fac.id, subj.id, div.id))
                s = LectureSession.objects.filter(session_date=sess_date, faculty=fac, start_time=st_time).first()
                if not s:
                    s = LectureSession.objects.filter(session_date=sess_date, room=rm, start_time=st_time, faculty=fac).first()
                if not s:
                    s = LectureSession.objects.create(
                        institution=inst_gcoek,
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
                        assignment=fa_sess,
                    )
                else:
                    s.institution = inst_gcoek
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
                    s.assignment = fa_sess
                    s.save()
                return s

            for t_date in target_dates:
                # 1. demo_faculty: Conducted Session (09:00 - 10:00, CS601, Room 204) - FINALIZED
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

                # 2. demo_faculty: Scheduled Immediate Next Session (10:00 - 11:00, CS301, Room 205) - DRAFT
                s2 = get_or_update_session(t_date, time(10, 0), time(11, 0), demo_faculty, sub_ds, div_sy_a, room_205, 'THEORY', 'SCHEDULED')
                state2, _ = AttendanceSessionState.objects.get_or_create(session=s2)
                state2.status = 'DRAFT'
                state2.save()

                # 3. demo_faculty: Upcoming Lab (14:00 - 16:00, CS651, Lab 302, Batch A1) - DRAFT
                s3 = get_or_update_session(t_date, time(14, 0), time(16, 0), demo_faculty, sub_mllab, div_a, lab_302, 'LAB', 'SCHEDULED', bch='A1')
                state3, _ = AttendanceSessionState.objects.get_or_create(session=s3)
                state3.status = 'DRAFT'
                state3.save()

                # 4. demo_nomfa: Conducted Session (09:00 - 10:00, CS603, Room 205) - FINALIZED
                s4 = get_or_update_session(t_date, time(9, 0), time(10, 0), demo_nomfa, sub_cn, div_a, room_205, 'THEORY', 'CONDUCTED')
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

                # 5. demo_nomfa: Incomplete Records Session (11:00 - 12:00, CS602, Room 206) - INCOMPLETE_RECORDS
                s5 = get_or_update_session(t_date, time(11, 0), time(12, 0), demo_nomfa, sub_cd, div_b, room_206, 'THEORY', 'CONDUCTED')
                state5, _ = AttendanceSessionState.objects.get_or_create(session=s5)
                state5.status = 'INCOMPLETE_RECORDS'
                state5.save()

                topic5, _ = LectureTopic.objects.get_or_create(session=s5)
                topic5.structured_topic = "Unit 2: Lexical Analysis & Finite Automata (DFA/NFA)"
                topic5.free_text_notes = "Constructing transition tables; 20 student roster marks recorded, remainder pending verification."
                topic5.save()

                # Mark only first 20 students in Div B (leaving 20 unmarked to justify INCOMPLETE)
                for st in div_b_students[:20]:
                    AttendanceRecord.objects.get_or_create(
                        session=s5,
                        student=st,
                        defaults={'status': 'PRESENT', 'marked_by': demo_nomfa}
                    )

                # 6. demo_nomfa: Upcoming Lab (14:00 - 16:00, CS653, Lab 303, Batch A2) - DRAFT
                s6 = get_or_update_session(t_date, time(14, 0), time(16, 0), demo_nomfa, sub_cnlab, div_a, lab_303, 'LAB', 'SCHEDULED', bch='A2')
                state6, _ = AttendanceSessionState.objects.get_or_create(session=s6)
                state6.status = 'DRAFT'
                state6.save()

                # 7. demo_nomfa: Conducted Cross-Dept Session in AIDS (12:00 - 13:00, AI501, Room 204) - FINALIZED
                s7 = get_or_update_session(t_date, time(12, 0), time(13, 0), demo_nomfa, sub_ai, div_aids_a, room_204, 'THEORY', 'CONDUCTED')
                state7, _ = AttendanceSessionState.objects.get_or_create(session=s7)
                state7.status = 'FINALIZED'
                state7.finalized_by = demo_nomfa
                state7.finalized_at = timezone.now()
                state7.save()

                topic7, _ = LectureTopic.objects.get_or_create(session=s7)
                topic7.structured_topic = "Unit 1: Mathematical Foundations of Neural Representation"
                topic7.free_text_notes = "Cross-department lecture delivered for TY AIDS students; full division present except 3 duty leaves."
                topic7.save()

                for idx, st in enumerate(div_aids_students):
                    mark = 'ABSENT' if idx >= 17 else 'PRESENT'
                    AttendanceRecord.objects.get_or_create(
                        session=s7,
                        student=st,
                        defaults={'status': mark, 'marked_by': demo_nomfa}
                    )

            # -----------------------------------------------------------------
            # 8b. RECENT OPERATIONAL REVIEWED SESSIONS (REVIEW WINDOW DEMO)
            # -----------------------------------------------------------------
            # Session yesterday reviewed by demo_nomfa (Compiler Design)
            yesterday_date = today_date - timedelta(days=1)
            rev_nomfa = get_or_update_session(
                yesterday_date, time(10, 0), time(11, 0), demo_nomfa, sub_cd, div_a, room_204, 'THEORY', 'CONDUCTED'
            )
            rev_state_nomfa, _ = AttendanceSessionState.objects.get_or_create(session=rev_nomfa)
            rev_state_nomfa.status = 'REVIEWED'
            rev_state_nomfa.save()

            rev_top_nomfa, _ = LectureTopic.objects.get_or_create(session=rev_nomfa)
            rev_top_nomfa.structured_topic = "Unit 3: Syntax Analysis & LR(1) Parsers"
            rev_top_nomfa.free_text_notes = "Shift-reduce parsing and handle pruning; marks reviewed within faculty 24h grace window."
            rev_top_nomfa.save()

            for idx, st in enumerate(div_a_students):
                AttendanceRecord.objects.get_or_create(
                    session=rev_nomfa,
                    student=st,
                    defaults={'status': 'ABSENT' if idx >= 36 else 'PRESENT', 'marked_by': demo_nomfa}
                )

            # Session yesterday reviewed by demo_faculty (Machine Learning)
            rev_fac = get_or_update_session(
                yesterday_date, time(11, 0), time(12, 0), demo_faculty, sub_ml, div_a, room_204, 'THEORY', 'CONDUCTED'
            )
            rev_state_fac, _ = AttendanceSessionState.objects.get_or_create(session=rev_fac)
            rev_state_fac.status = 'REVIEWED'
            rev_state_fac.save()

            rev_top_fac, _ = LectureTopic.objects.get_or_create(session=rev_fac)
            rev_top_fac.structured_topic = "Unit 4: Kernel Methods & Support Vector Regression"
            rev_top_fac.free_text_notes = "Mercer condition and radial basis functions; roster verified and submitted for peer review."
            rev_top_fac.save()

            for idx, st in enumerate(div_a_students):
                AttendanceRecord.objects.get_or_create(
                    session=rev_fac,
                    student=st,
                    defaults={'status': 'ABSENT' if idx >= 35 else 'PRESENT', 'marked_by': demo_faculty}
                )

            # -----------------------------------------------------------------
            # 9. HISTORICAL LECTURE SESSIONS (PAST 14 DAYS) & COMPLIANCE DATA
            # -----------------------------------------------------------------
            past_offsets = [2, 3, 5, 7, 8, 9, 11, 12, 14]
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

                h_topic1, _ = LectureTopic.objects.get_or_create(session=h_s1)
                topic_titles_ml = [
                    "Unit 1: Supervised Learning & Gradient Descent Convergence",
                    "Unit 2: Decision Trees, Entropy & Information Gain",
                    "Unit 3: Ensemble Learning & Gradient Boosted Trees",
                    "Unit 4: Neural Networks Backpropagation & Activation Functions",
                    "Unit 5: Unsupervised Clustering & K-Means Optimization"
                ]
                h_topic1.structured_topic = topic_titles_ml[offset % len(topic_titles_ml)]
                h_topic1.free_text_notes = f"Pedagogical syllabus unit covered thoroughly. Homework assigned on day {offset}."
                h_topic1.save()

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

                h_topic2, _ = LectureTopic.objects.get_or_create(session=h_s2)
                topic_titles_cn = [
                    "Unit 1: Network Layer Routing Protocols (OSPF & BGP)",
                    "Unit 2: Congestion Control, Leaky Bucket & Token Bucket",
                    "Unit 3: IP Addressing, Classless Subnetting (CIDR) & NAT",
                    "Unit 4: Application Layer Protocols: DNS, SMTP, HTTP/3",
                    "Unit 5: Network Security, Symmetric Ciphers & Public Key Infrastructure"
                ]
                h_topic2.structured_topic = topic_titles_cn[offset % len(topic_titles_cn)]
                h_topic2.free_text_notes = f"Curriculum milestone reached. Practical Wireshark traces examined."
                h_topic2.save()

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

                # FE Math History for demo_nomfa (cross-department)
                h_s3 = get_or_update_session(h_date, time(12, 0), time(13, 0), demo_nomfa, sub_math, div_fe_1, room_204, 'THEORY', 'CONDUCTED')
                h_state3, _ = AttendanceSessionState.objects.get_or_create(session=h_s3)
                h_state3.status = 'FINALIZED'
                h_state3.finalized_by = demo_nomfa
                h_state3.finalized_at = timezone.now() - timedelta(days=offset)
                h_state3.save()

                h_topic3, _ = LectureTopic.objects.get_or_create(session=h_s3)
                h_topic3.structured_topic = f"Unit {offset % 4 + 1}: Differential Calculus & Linear Algebra"
                h_topic3.free_text_notes = f"Cross-department foundational lecture for First Year Engineering students."
                h_topic3.save()

                for idx, st in enumerate(div_fe_students):
                    is_absent = (idx >= 16 and (offset % 2 != 0)) or (idx < 16 and offset == 14 and idx % 5 == 0)
                    AttendanceRecord.objects.get_or_create(
                        session=h_s3,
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

                # Computer Science & Engineering historical sessions for SE (Sem 3) and BE (Sem 7)
                for div_tgt, stud_list, fac, subj, rm, hr, def_thresh in [
                    (div_sy_a, div_sy_a_students, demo_faculty, sub_ds, room_205, 11, 26),
                    (div_sy_b, div_sy_b_students, demo_nomfa, sub_dm, room_205, 12, 24),
                    (div_bt_a, div_bt_a_students, demo_faculty, sub_cloud, room_207, 10, 23),
                    (div_bt_b, div_bt_b_students, demo_nomfa, sub_sec, room_207, 14, 27),
                ]:
                    cse_h_sess = get_or_update_session(h_date, time(hr, 0), time(hr + 1, 0), fac, subj, div_tgt, rm, 'THEORY', 'CONDUCTED')
                    cse_h_st, _ = AttendanceSessionState.objects.get_or_create(session=cse_h_sess)
                    cse_h_st.status = 'FINALIZED'
                    cse_h_st.finalized_by = fac
                    cse_h_st.finalized_at = timezone.now() - timedelta(days=offset)
                    cse_h_st.save()

                    cse_top, _ = LectureTopic.objects.get_or_create(session=cse_h_sess)
                    cse_top.structured_topic = f"Curriculum Unit #{offset % 5 + 1}: Core Principles & Implementations"
                    cse_top.free_text_notes = f"Department lecture delivered for {div_tgt.name} ({subj.name})."
                    cse_top.save()

                    for idx, st in enumerate(stud_list):
                        # Defaulters (idx >= def_thresh) absent on alternating sessions
                        is_absent = (idx >= def_thresh and (offset % 2 != 0 or offset % 3 == 0)) or (idx < def_thresh and offset == 7 and idx % 7 == 0)
                        AttendanceRecord.objects.get_or_create(
                            session=cse_h_sess,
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

            # Incomplete past lecture sessions in CSE for HOD follow-up
            inc_cse1 = get_or_update_session(today_date - timedelta(days=1), time(14, 0), time(15, 0), demo_faculty, sub_ds, div_sy_a, room_205, 'THEORY', 'SCHEDULED')
            inc_cse_st1, _ = AttendanceSessionState.objects.get_or_create(session=inc_cse1)
            inc_cse_st1.status = 'DRAFT'
            inc_cse_st1.save()

            inc_cse2 = get_or_update_session(today_date - timedelta(days=2), time(15, 0), time(16, 0), demo_nomfa, sub_cloud, div_bt_a, room_207, 'THEORY', 'SCHEDULED')
            inc_cse_st2, _ = AttendanceSessionState.objects.get_or_create(session=inc_cse2)
            inc_cse_st2.status = 'DRAFT'
            inc_cse_st2.save()

            # Add 1 realistic CANCELLED session
            cancel_date = today_date - timedelta(days=4)
            c_sess = get_or_update_session(cancel_date, time(11, 0), time(12, 0), demo_faculty, sub_ml, div_a, room_204, 'THEORY', 'CANCELLED')
            c_sess.cancellation_reason = 'Department guest seminar on Quantum Computing in Central Auditorium; session rescheduled with HOD concurrence.'
            c_sess.cancelled_by = demo_hod
            c_sess.cancelled_at = timezone.now() - timedelta(days=4)
            c_sess.save()

            # -----------------------------------------------------------------
            # 9B. 2025-2026 PRIOR ACADEMIC YEAR HISTORICAL DATA (FOR MULTI-YEAR COMPARISONS)
            # -----------------------------------------------------------------
            ay_prev = AcademicYear.objects.filter(name='2025-2026', institution=inst_gcoek).first()
            if not ay_prev:
                ay_prev, _ = AcademicYear.objects.get_or_create(
                    name='2025-2026',
                    institution=inst_gcoek,
                    defaults={'start_date': date(2025, 7, 1), 'end_date': date(2026, 5, 31), 'is_current': False}
                )

            sem5_prev, _ = Semester.objects.get_or_create(
                program=program,
                academic_year=ay_prev,
                semester_number=5,
                defaults={'term_type': 'ODD', 'is_current': False}
            )

            div_prev_a, _ = Division.objects.get_or_create(
                semester=sem5_prev,
                name='Division A',
                defaults={'code': 'DIV-2025-A'}
            )

            sub_ml_prev, _ = Subject.objects.get_or_create(
                semester=sem5_prev,
                code='CS601',
                defaults={'institution': inst_gcoek, 'department': dept_cse, 'name': 'Machine Learning', 'subject_type': 'THEORY', 'weekly_theory_hours': 3}
            )
            sub_cd_prev, _ = Subject.objects.get_or_create(
                semester=sem5_prev,
                code='CS602',
                defaults={'institution': inst_gcoek, 'department': dept_cse, 'name': 'Compiler Design', 'subject_type': 'THEORY', 'weekly_theory_hours': 3}
            )
            sub_cn_prev, _ = Subject.objects.get_or_create(
                semester=sem5_prev,
                code='CS603',
                defaults={'institution': inst_gcoek, 'department': dept_cse, 'name': 'Computer Networks', 'subject_type': 'THEORY', 'weekly_theory_hours': 3}
            )

            prev_students = []
            for i in range(1, 26):
                fn = first_names[(i + 4) % len(first_names)]
                ln = last_names[(i + 4) % len(last_names)]
                prn = f"22060361240{i:03d}"
                roll = f"2025-TY-A-{i:02d}"
                st, _ = Student.objects.get_or_create(
                    prn=prn,
                    defaults={
                        'roll_number': roll,
                        'full_name': f"[DEMO] {fn} {ln}",
                        'division': div_prev_a,
                        'batch': 'A1' if i <= 13 else 'A2',
                        'official_email': f"demo.prev.student{i:02d}@example.test",
                        'status': 'ACTIVE',
                        'institution': inst_gcoek,
                    }
                )
                prev_students.append(st)

            from datetime import datetime
            hist_dates_2025 = [
                date(2025, 10, 6), date(2025, 10, 13), date(2025, 10, 20),
                date(2025, 10, 27), date(2025, 11, 3)
            ]
            for h_idx, hd in enumerate(hist_dates_2025):
                # CS601 (Machine Learning in 2025: ~76.0% attendance)
                h_sess_ml = get_or_update_session(hd, time(9, 0), time(10, 0), demo_faculty, sub_ml_prev, div_prev_a, room_204, 'THEORY', 'CONDUCTED')
                h_st_ml, _ = AttendanceSessionState.objects.get_or_create(session=h_sess_ml)
                h_st_ml.status = 'FINALIZED'
                h_st_ml.finalized_by = demo_faculty
                h_st_ml.finalized_at = timezone.make_aware(datetime.combine(hd, time(10, 5)))
                h_st_ml.save()

                for s_idx, st in enumerate(prev_students):
                    is_abs = (s_idx >= 19 and h_idx % 2 == 0) or (s_idx < 19 and h_idx == 3 and s_idx % 6 == 0)
                    AttendanceRecord.objects.get_or_create(
                        session=h_sess_ml,
                        student=st,
                        defaults={'status': 'ABSENT' if is_abs else 'PRESENT', 'marked_by': demo_faculty}
                    )

                # CS602 (Compiler Design in 2025: ~84.0% attendance)
                h_sess_cd = get_or_update_session(hd, time(11, 0), time(12, 0), demo_nomfa, sub_cd_prev, div_prev_a, room_206, 'THEORY', 'CONDUCTED')
                h_st_cd, _ = AttendanceSessionState.objects.get_or_create(session=h_sess_cd)
                h_st_cd.status = 'FINALIZED'
                h_st_cd.finalized_by = demo_nomfa
                h_st_cd.finalized_at = timezone.make_aware(datetime.combine(hd, time(12, 5)))
                h_st_cd.save()

                for s_idx, st in enumerate(prev_students):
                    is_abs = (s_idx >= 21 and h_idx % 2 == 0) or (s_idx < 21 and h_idx == 2 and s_idx % 8 == 0)
                    AttendanceRecord.objects.get_or_create(
                        session=h_sess_cd,
                        student=st,
                        defaults={'status': 'ABSENT' if is_abs else 'PRESENT', 'marked_by': demo_nomfa}
                    )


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
            # 10b. REALISTIC TIMETABLE CHANGE REQUESTS (SUBMITTED, UNDER_REVIEW)
            # -----------------------------------------------------------------
            TimetableChangeRequest.objects.get_or_create(
                requester=demo_faculty,
                division=div_sy_a,
                subject=sub_ds,
                current_start_time=time(11, 0),
                current_end_time=time(12, 0),
                defaults={
                    'institution': inst_gcoek,
                    'department': dept_cse,
                    'academic_year': ay,
                    'request_type': 'CHANGE_SLOT',
                    'change_target': 'ROOM',
                    'urgency': 'NORMAL',
                    'status': 'SUBMITTED',
                    'current_room': room_206,
                    'current_faculty': demo_faculty,
                    'proposed_room': lab_301,
                    'proposed_faculty': demo_faculty,
                    'reason': '[DEMO] Requesting room reassignment from Room 206 to Computing Complex Lab 301 for interactive data structures visualizer demonstrations.'
                }
            )

            TimetableChangeRequest.objects.get_or_create(
                requester=demo_nomfa,
                division=div_bt_a,
                subject=sub_cloud,
                current_start_time=time(10, 0),
                current_end_time=time(11, 0),
                defaults={
                    'institution': inst_gcoek,
                    'department': dept_cse,
                    'academic_year': ay,
                    'request_type': 'SUGGEST_ALTERNATIVE',
                    'change_target': 'TIME',
                    'urgency': 'URGENT',
                    'status': 'UNDER_REVIEW',
                    'current_room': room_204,
                    'current_faculty': demo_nomfa,
                    'proposed_date': today_date + timedelta(days=2),
                    'proposed_start_time': time(14, 0),
                    'proposed_end_time': time(15, 0),
                    'proposed_room': room_204,
                    'proposed_faculty': demo_nomfa,
                    'reason': '[DEMO] Faculty deputed for Shivaji University Board of Studies meeting on Monday; proposing alternative slot on Thursday 14:00-15:00.'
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
