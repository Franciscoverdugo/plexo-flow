"""La cinta (Black Belt) es por empresa: ser admin de tu propia empresa no te da derecho a aprobar en otra."""
import pytest

from apps.orgs.models import Membership, Organization

from .conftest import make_user

pytestmark = pytest.mark.django_db


def test_cinta_propia_no_vale_en_otra_empresa(users, client_for):
    b = Organization.objects.get(slug="empresa-a")
    atacante = make_user("atacante", "viewer", b)
    a = Organization.objects.create(name="Mi empresa", slug="mi-empresa")
    Membership.objects.create(organization=a, user=atacante, role="admin")
    c = client_for(atacante)
    assert c.post("/api/v1/orgs/switch/", {"organization": a.id}, format="json").status_code == 200
    r = c.patch(f"/api/v1/users/{atacante.id}/", {"belt": "black"}, format="json")
    assert r.status_code == 200 and r.data["belt"] == "black"
    assert c.get("/api/v1/auth/me/").data["is_ci_reviewer"] is True  # en SU empresa sí
    assert c.post("/api/v1/orgs/switch/", {"organization": b.id}, format="json").status_code == 200
    me = c.get("/api/v1/auth/me/").data
    assert me["is_ci_reviewer"] is False and me["belt"] == ""  # en la otra, no
    assert Membership.objects.get(user=atacante, organization=b).belt == ""
