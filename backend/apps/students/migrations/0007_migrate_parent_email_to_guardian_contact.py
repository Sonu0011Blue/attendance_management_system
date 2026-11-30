from django.db import migrations


def migrate_legacy_guardians(apps, schema_editor):
    Student = apps.get_model('students', 'Student')
    GuardianContact = apps.get_model('students', 'GuardianContact')

    for student in Student.objects.all().iterator():
        email = (student.parent_email or '').strip()
        phone = (student.parent_phone or '').strip()
        if not email and not phone:
            continue
        if GuardianContact.objects.filter(student_id=student.id, email=email, phone=phone).exists():
            continue
        GuardianContact.objects.create(
            institution_id=student.institution_id,
            student_id=student.id,
            relationship='GUARDIAN',
            full_name=(student.parent_name or '').strip(),
            email=email,
            phone=phone,
            source='MIGRATED_PARENT_EMAIL',
            is_verified=False,
            consent_given=False,
            is_primary=True,
        )


def reverse_noop(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('students', '0006_guardiancontact'),
    ]

    operations = [
        migrations.RunPython(migrate_legacy_guardians, reverse_noop),
    ]
