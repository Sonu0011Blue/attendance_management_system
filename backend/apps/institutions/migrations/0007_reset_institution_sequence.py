from django.db import migrations


def reset_institution_sequence(apps, schema_editor):
    if schema_editor.connection.vendor != 'postgresql':
        return
    schema_editor.execute("""
        SELECT setval(
            pg_get_serial_sequence('institutions_institution', 'id'),
            COALESCE((SELECT MAX(id) FROM institutions_institution), 1),
            true
        );
    """)


class Migration(migrations.Migration):

    dependencies = [
        ('institutions', '0006_institution_default_attendance_status'),
    ]

    operations = [
        migrations.RunPython(reset_institution_sequence, migrations.RunPython.noop),
    ]
