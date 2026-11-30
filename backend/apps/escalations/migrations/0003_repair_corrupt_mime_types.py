import ast
from django.db import migrations


def repair_corrupt_mime_types(apps, schema_editor):
    EscalationAttachment = apps.get_model('escalations', 'EscalationAttachment')
    for att in EscalationAttachment.objects.filter(mime_type__startswith="('").iterator():
        try:
            parsed = ast.literal_eval(att.mime_type)
            if isinstance(parsed, tuple) and parsed and isinstance(parsed[0], str):
                att.mime_type = parsed[0][:128]
                att.save(update_fields=['mime_type'])
        except Exception:
            pass


def reverse_noop(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('escalations', '0002_alter_escalationattachment_file'),
    ]

    operations = [
        migrations.RunPython(repair_corrupt_mime_types, reverse_noop),
    ]
