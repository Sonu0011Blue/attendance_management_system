import hashlib
from django.db import migrations


def hash_legacy_tokens(apps, schema_editor):
    UserToken = apps.get_model('accounts', 'UserToken')
    for tok in UserToken.objects.filter(key_hash__isnull=True).iterator():
        digest = hashlib.sha256(tok.key.encode('utf-8')).hexdigest()
        UserToken.objects.filter(pk=tok.pk).update(key_hash=digest)


def reverse_noop(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('accounts', '0006_usertoken_key_hash_usertoken_last_used_at'),
    ]

    operations = [
        migrations.RunPython(hash_legacy_tokens, reverse_noop),
    ]
