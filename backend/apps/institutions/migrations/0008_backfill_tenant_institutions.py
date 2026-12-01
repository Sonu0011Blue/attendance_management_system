from django.db import migrations


def backfill_tenant_institutions(apps, schema_editor):
    Institution = apps.get_model('institutions', 'Institution')
    inst = Institution.objects.filter(code='GCOEK').first() or Institution.objects.order_by('id').first()
    if inst is None:
        return

    targets = [
        ('academics', 'Department'),
        ('academics', 'AcademicYear'),
        ('academics', 'Subject'),
        ('rooms', 'Room'),
        ('students', 'Student'),
        ('faculty', 'FacultyAssignment'),
        ('timetable', 'TimetableSlot'),
        ('timetable', 'LectureSession'),
    ]
    for app_label, model_name in targets:
        Model = apps.get_model(app_label, model_name)
        Model.objects.filter(institution__isnull=True).update(institution_id=inst.id)


def reverse_noop(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('institutions', '0007_reset_institution_sequence'),
        ('academics', '0003_academiccalendarevent_facultyadviserassignment_and_more'),
        ('rooms', '0003_room_facilities_roomclosure'),
        ('students', '0007_migrate_parent_email_to_guardian_contact'),
        ('faculty', '0002_alter_facultyassignment_unique_together_and_more'),
        ('timetable', '0009_timetableversion'),
    ]

    operations = [
        migrations.RunPython(backfill_tenant_institutions, reverse_noop),
    ]
