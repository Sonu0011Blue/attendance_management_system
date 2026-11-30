from django.db import migrations


def create_postgres_audit_immutability_trigger(apps, schema_editor):
    if schema_editor.connection.vendor != 'postgresql':
        return
    schema_editor.execute("""
        CREATE OR REPLACE FUNCTION prevent_auditentry_mutation()
        RETURNS trigger AS $$
        BEGIN
            RAISE EXCEPTION 'AuditEntry records are immutable at the database level (R2.8).';
        END;
        $$ LANGUAGE plpgsql;

        DROP TRIGGER IF EXISTS trg_auditentry_immutable ON audit_auditentry;
        CREATE TRIGGER trg_auditentry_immutable
        BEFORE UPDATE OR DELETE ON audit_auditentry
        FOR EACH ROW
        EXECUTE FUNCTION prevent_auditentry_mutation();
    """)


def drop_postgres_audit_immutability_trigger(apps, schema_editor):
    if schema_editor.connection.vendor != 'postgresql':
        return
    schema_editor.execute("""
        DROP TRIGGER IF EXISTS trg_auditentry_immutable ON audit_auditentry;
        DROP FUNCTION IF EXISTS prevent_auditentry_mutation();
    """)


class Migration(migrations.Migration):

    dependencies = [
        ('audit', '0004_alter_auditentry_action_type'),
    ]

    operations = [
        migrations.RunPython(
            create_postgres_audit_immutability_trigger,
            drop_postgres_audit_immutability_trigger,
        ),
    ]
