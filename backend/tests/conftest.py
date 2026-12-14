import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.accounts.models import Profile

PWD = "a-long-enough-test-password"


def make_user(username, role, org=None):
    """Usuario con rol en una empresa (por defecto, la "Empresa A" de las pruebas)."""
    from apps.orgs.models import Membership, Organization

    u = get_user_model().objects.create_user(username=username, password=PWD)
    Profile.objects.filter(user=u).update(role=role)
    org = org or Organization.objects.get_or_create(slug="empresa-a", defaults={"name": "Empresa A"})[0]
    Membership.objects.create(organization=org, user=u, role=role)
    u.refresh_from_db()
    return u


@pytest.fixture
def users(db):
    return {r: make_user(r, r) for r in ("admin", "owner", "editor", "viewer")}


@pytest.fixture
def client_for():
    def _c(user=None):
        c = APIClient()
        if user:
            c.force_login(user)  # sesión real: el middleware de empresa la ve igual que en producción
        return c
    return _c
