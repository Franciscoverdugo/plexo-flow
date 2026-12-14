"""Código de invitación con QR: rol limitado, vence, se revoca, y sirve para entrar o para registrarse."""
import pytest
from rest_framework.test import APIClient

from apps.orgs.models import CodigoInvitacion, Membership, Organization

from .conftest import PWD, make_user

pytestmark = pytest.mark.django_db


def test_codigo_completo(users, client_for, settings):
    settings.VERIFICAR_CORREO = False
    adm = client_for(users["admin"])
    assert client_for(users["editor"]).post("/api/v1/orgs/current/codigo/", {}, format="json").status_code == 403
    assert adm.post("/api/v1/orgs/current/codigo/", {"role": "admin"}, format="json").status_code == 400  # nunca admin
    c = adm.post("/api/v1/orgs/current/codigo/", {}, format="json").data
    assert c["role"] == "editor" and len(c["codigo"]) == 9 and c["enlace"].endswith(c["codigo"])
    assert adm.get("/api/v1/orgs/current/codigo/qr.svg").status_code == 200
    # alguien con cuenta en otra empresa se une (acepta el código sin guion y en minúsculas)
    otro = make_user("otro@x.test", "admin", Organization.objects.create(name="Suya", slug="suya"))
    co = client_for(otro)
    assert co.get(f"/api/v1/unirse/{c['codigo'].replace('-', '').lower()}/").data["organization"] == "Empresa A"
    r = co.post(f"/api/v1/unirse/{c['codigo']}/")
    assert r.status_code == 200 and r.data["nuevo"] is True
    assert Membership.objects.get(user=otro, organization__slug="empresa-a").role == "editor"
    # alguien nuevo se registra con el código: entra a la empresa, no crea otra
    nuevo = APIClient()
    r = nuevo.post("/api/v1/auth/signup/", {"name": "Nueva", "email": "nueva@x.test", "password": PWD, "codigo": c["codigo"]}, format="json")
    assert r.status_code == 201 and r.data["organization"]["name"] == "Empresa A"
    assert Organization.objects.filter(name="Nueva").count() == 0
    assert CodigoInvitacion.objects.get(codigo=c["codigo"]).usos == 2
    # uno nuevo revoca el anterior
    c2 = adm.post("/api/v1/orgs/current/codigo/", {"role": "viewer"}, format="json").data
    assert APIClient().get(f"/api/v1/unirse/{c['codigo']}/").status_code == 404
    assert adm.delete("/api/v1/orgs/current/codigo/").status_code == 204
    assert APIClient().get(f"/api/v1/unirse/{c2['codigo']}/").status_code == 404


def test_codigo_vencido_o_inventado():
    org = Organization.objects.create(name="E", slug="e")
    from datetime import timedelta

    from django.utils import timezone
    c = CodigoInvitacion.objects.create(organization=org, expires_at=timezone.now() - timedelta(minutes=1))
    assert APIClient().get(f"/api/v1/unirse/{c.codigo}/").status_code == 404
    assert APIClient().get("/api/v1/unirse/ZZZZ-ZZZZ/").status_code == 404
    r = APIClient().post("/api/v1/auth/signup/", {"name": "x", "email": "x@x.test", "password": PWD, "codigo": "AAAA-BBBB"}, format="json")
    assert r.status_code == 400 and "codigo" in r.data


def test_equipo_muestra_cinta_y_departamentos(users, client_for):
    adm = client_for(users["admin"])
    d = adm.post("/api/v1/departamentos/", {"nombre": "Calidad", "editores": [users["editor"].id]}, format="json").data
    assert adm.patch(f"/api/v1/orgs/current/members/{users['editor'].id}/", {"belt": "black"}, format="json").status_code == 200
    assert adm.patch(f"/api/v1/orgs/current/members/{users['editor'].id}/", {"belt": "purpura"}, format="json").status_code == 400
    m = next(x for x in adm.get("/api/v1/orgs/current/").data["members"] if x["user_id"] == users["editor"].id)
    assert m["belt"] == "black" and m["departamentos"][0]["id"] == d["id"]
    assert client_for(users["editor"]).get("/api/v1/auth/me/").data["is_ci_reviewer"] is True
