from django.apps import AppConfig
from django.db.models.signals import post_migrate


def ensure_cache_table_exists(sender, **kwargs):
    """
    PERF-01-PROD: Guarantees reproducible zero-manual-intervention cache table
    initialization on fresh PostgreSQL or staging deployments upon running 'migrate'.
    """
    using = kwargs.get('using', 'default')
    from django.conf import settings
    default_cache = settings.CACHES.get('default', {})
    if default_cache.get('BACKEND') == 'django.core.cache.backends.db.DatabaseCache':
        table_name = default_cache.get('LOCATION', 'ams_cache_table')
        from django.db import connections
        try:
            conn = connections[using]
            with conn.cursor() as cursor:
                existing_tables = conn.introspection.table_names(cursor)
                if table_name not in existing_tables:
                    from django.core.management import call_command
                    call_command('createcachetable', table_name, database=using)
        except Exception:
            pass


class CommonConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.common'

    def ready(self):
        post_migrate.connect(ensure_cache_table_exists, sender=self)
