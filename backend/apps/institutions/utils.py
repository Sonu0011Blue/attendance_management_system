def resolve_default_institution_id():
    from apps.institutions.models import Institution
    inst = Institution.objects.filter(code='GCOEK').first() or Institution.objects.order_by('id').first()
    if inst is None:
        inst = Institution.objects.create(
            name='Government College of Engineering, Kolhapur',
            code='GCOEK',
            slug='gcoek',
            short_name='GCOEK',
            status='ACTIVE',
        )
    return inst.id
