from django.db import migrations

def seed_gcoek_institution(apps, schema_editor):
    Institution = apps.get_model('institutions', 'Institution')
    if not Institution.objects.filter(code='GCOEK').exists():
        Institution.objects.create(
            id=1,
            name='Government College of Engineering, Kolhapur',
            code='GCOEK',
            slug='gcoek',
            status='ACTIVE',
            contact_email='principal@gcoek.ac.in',
            contact_phone='+91 231 2605858',
            address='Vidyanagar, Old Pune-Bangalore Road, Kolhapur, Maharashtra 416004',
            website='https://gcoek.ac.in',
            logo_url='/static/branding/gcoek_seal.png',
            brand_color='#1E3A8A',
            statutory_attendance_threshold=75.00,
            faculty_correction_window_hours=24,
            academic_calendar_type='SEMESTER',
            settings={'state': 'Maharashtra', 'university': 'Shivaji University, Kolhapur'}
        )

def reverse_seed_gcoek(apps, schema_editor):
    Institution = apps.get_model('institutions', 'Institution')
    Institution.objects.filter(code='GCOEK').delete()

class Migration(migrations.Migration):

    dependencies = [
        ('institutions', '0001_initial'),
    ]

    operations = [
        migrations.RunPython(seed_gcoek_institution, reverse_seed_gcoek),
    ]
