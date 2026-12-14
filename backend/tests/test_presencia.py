"""Presencia en vivo: quién más tiene abierto el flujo, sin cruzar empresas."""
import pytest

from apps.orgs.models import Organization

from .conftest import make_user

pytestmark = pytest.mark.django_db


def test_presencia(users, client_for):
    from django.core.cache import cache
    cache.clear()
    ed, viewer = client_for(users["editor"]), client_for(users["viewer"])
    f = ed.post("/api/v1/flujos/", {"nombre": "X"}, format="json").data
    assert ed.post(f"/api/v1/flujos/{f['id']}/presencia/", {"modo": "editando"}, format="json").data["otros"] == []
    otros = viewer.post(f"/api/v1/flujos/{f['id']}/presencia/", {}, format="json").data["otros"]
    assert [o["modo"] for o in otros] == ["editando"] and otros[0]["id"] == users["editor"].id
    ajeno = client_for(make_user("ajeno3", "admin", Organization.objects.create(name="O3", slug="o3")))
    assert ajeno.post(f"/api/v1/flujos/{f['id']}/presencia/", {}, format="json").status_code == 404
