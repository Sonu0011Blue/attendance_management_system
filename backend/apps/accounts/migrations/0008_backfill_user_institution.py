from django.db import migrations


def backfill_user_institution(apps, schema_editor):
    """
    Non-platform users must belong to an institution (object-level RBAC fails closed otherwise).
    Backfill users created before institution was enforced, but only when the target is unambiguous:
    exactly one institution exists. With several institutions, nothing is guessed; the rows are left
    for an administrator to assign explicitly.
    """
    User = apps.get_model('accounts', 'User')
    Institution = apps.get_model('institutions', 'Institution')

    institutions = list(Institution.objects.order_by('id')[:2])
    if len(institutions) != 1:
        return

    User.objects.filter(institution__isnull=True).exclude(role='PLATFORM_ADMIN').update(
        institution=institutions[0]
    )


class Migration(migrations.Migration):

    dependencies = [
        ('accounts', '0007_hash_existing_user_tokens'),
        ('institutions', '0008_backfill_tenant_institutions'),
    ]

    operations = [
        migrations.RunPython(backfill_user_institution, migrations.RunPython.noop),
    ]
