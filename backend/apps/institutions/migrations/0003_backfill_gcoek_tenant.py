from django.db import migrations

def backfill_gcoek_tenant(apps, schema_editor):
    Institution = apps.get_model('institutions', 'Institution')
    gcoek = Institution.objects.filter(code='GCOEK').first()
    if not gcoek:
        return

    User = apps.get_model('accounts', 'User')
    Department = apps.get_model('academics', 'Department')
    AcademicYear = apps.get_model('academics', 'AcademicYear')
    Subject = apps.get_model('academics', 'Subject')
    Student = apps.get_model('students', 'Student')
    Room = apps.get_model('rooms', 'Room')
    TimetableSlot = apps.get_model('timetable', 'TimetableSlot')
    LectureSession = apps.get_model('timetable', 'LectureSession')
    DataImportJob = apps.get_model('operations', 'DataImportJob')
    DatabaseBackupRecord = apps.get_model('operations', 'DatabaseBackupRecord')
    AuditEntry = apps.get_model('audit', 'AuditEntry')

    User.objects.filter(institution__isnull=True).exclude(role='PLATFORM_ADMIN').update(institution=gcoek)
    Department.objects.filter(institution__isnull=True).update(institution=gcoek)
    AcademicYear.objects.filter(institution__isnull=True).update(institution=gcoek)
    Subject.objects.filter(institution__isnull=True).update(institution=gcoek)
    Student.objects.filter(institution__isnull=True).update(institution=gcoek)
    Room.objects.filter(institution__isnull=True).update(institution=gcoek)
    TimetableSlot.objects.filter(institution__isnull=True).update(institution=gcoek)
    LectureSession.objects.filter(institution__isnull=True).update(institution=gcoek)
    DataImportJob.objects.filter(institution__isnull=True).update(institution=gcoek)
    DatabaseBackupRecord.objects.filter(institution__isnull=True).update(institution=gcoek)
    AuditEntry.objects.filter(institution__isnull=True).update(institution=gcoek)

def noop_reverse(apps, schema_editor):
    pass

class Migration(migrations.Migration):

    dependencies = [
        ('institutions', '0002_seed_gcoek'),
        ('accounts', '0004_user_institution_alter_user_role'),
        ('academics', '0002_alter_subject_unique_together_and_more'),
        ('students', '0004_alter_student_unique_together_student_institution_and_more'),
        ('rooms', '0002_room_institution_alter_room_name_and_more'),
        ('timetable', '0004_lecturesession_institution_timetableslot_institution'),
        ('operations', '0002_databasebackuprecord_institution_and_more'),
        ('audit', '0002_auditentry_institution'),
    ]

    operations = [
        migrations.RunPython(backfill_gcoek_tenant, noop_reverse),
    ]
