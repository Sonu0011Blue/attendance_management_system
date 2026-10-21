#!/usr/bin/env python
"""
Development Data Seeder Wrapper
Executes the Django management command to seed development fixtures.
"""
import os
import sys
from pathlib import Path

# Ensure backend directory is in python path
root_dir = Path(__file__).resolve().parent.parent.parent
backend_dir = root_dir / 'backend'
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')

try:
    import django
    django.setup()
    from django.core.management import call_command
    print("🌱 Seeding development data...")
    call_command('seed_development_data')
    print("✅ Development data successfully seeded!")
except Exception as e:
    print(f"❌ Failed to seed development data: {e}", file=sys.stderr)
    sys.exit(1)
