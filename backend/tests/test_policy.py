"""
Unit tests for centralized fail-closed authorization policy (R1.2 / apps.common.policy).
"""

import pytest
from apps.academics.models import Department
from apps.accounts.models import User
from apps.common.policy import can, resolve_object_institution_id, user_scope
from apps.institutions.models import Institution


@pytest.mark.django_db
def test_policy_fail_closed_when_institution_missing():
    """Non-PLATFORM_ADMIN users or objects missing institution must fail closed."""
    inst, _ = Institution.objects.get_or_create(
        code="GCOEK",
        defaults={"name": "GCOEK", "slug": "gcoek"},
    )
    dept_with_inst = Department.objects.create(name="CSE", code="CSE", institution=inst)
    dept_no_inst = Department.objects.create(name="MECH", code="MECH", institution=None)

    hod_no_inst = User.objects.create_user(
        email="hod_noinst@college.edu",
        full_name="HOD NoInst",
        role="HOD",
        department=dept_with_inst,
        institution=None,
    )
    hod_with_inst = User.objects.create_user(
        email="hod_inst@college.edu",
        full_name="HOD Inst",
        role="HOD",
        department=dept_with_inst,
        institution=inst,
    )

    # Actor missing institution -> denied even for object with institution
    assert can(hod_no_inst, "write_master_data", dept_with_inst) is False
    # Object missing institution -> denied even for actor with institution
    assert can(hod_with_inst, "write_master_data", dept_no_inst) is False
    # Both present & matching -> allowed
    assert can(hod_with_inst, "write_master_data", dept_with_inst) is True


@pytest.mark.django_db
def test_policy_cross_department_and_cross_institution_isolation():
    inst1 = Institution.objects.create(name="Inst 1", code="I1", slug="i1")
    inst2 = Institution.objects.create(name="Inst 2", code="I2", slug="i2")
    dept_cse = Department.objects.create(name="CSE", code="CSE", institution=inst1)
    dept_civil = Department.objects.create(name="Civil", code="CIV", institution=inst1)
    dept_other = Department.objects.create(name="CSE2", code="CSE2", institution=inst2)

    hod_cse = User.objects.create_user(
        email="hod.cse@i1.edu", full_name="HOD CSE", role="HOD",
        institution=inst1, department=dept_cse,
    )
    admin_i1 = User.objects.create_user(
        email="admin@i1.edu", full_name="Admin I1", role="ADMIN",
        institution=inst1,
    )
    p_admin = User.objects.create_user(
        email="padmin@platform.edu", full_name="Platform Admin", role="PLATFORM_ADMIN",
    )

    assert can(hod_cse, "write_master_data", dept_cse) is True
    assert can(hod_cse, "write_master_data", dept_civil) is False
    assert can(hod_cse, "write_master_data", dept_other) is False

    assert can(admin_i1, "write_master_data", dept_civil) is True
    assert can(admin_i1, "write_master_data", dept_other) is False

    assert can(admin_i1, "assign_role", extra={"target_role": "HOD"}) is True
    assert can(admin_i1, "assign_role", extra={"target_role": "PLATFORM_ADMIN"}) is False
    assert can(p_admin, "assign_role", extra={"target_role": "PLATFORM_ADMIN"}) is True
    assert resolve_object_institution_id(dept_other) == inst2.id
    assert user_scope(p_admin).is_platform_admin is True
