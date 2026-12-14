"""Tokens personales: dan acceso solo a las empresas de la persona, con su rol, y se pueden revocar."""
import pytest
from rest_framework.test import APIClient

from apps.orgs.models import Membership, Organization, TokenPersonal

from .conftest import make_user

pytestmark = pytest.mark.django_db


def con_token(token, empresa=None):
    c = APIClient()
    c.credentials(HTTP_AUTHORIZATION=f"Bearer {token}", **({"HTTP_X_PLEXO_EMPRESA": str(empresa)} if empresa else {}))
    return c


def test_crear_usar_y_revocar(users, client_for):
    web = client_for(users["editor"])
    r = web.post("/api/v1/auth/tokens/", {"nombre": "Claude"}, format="json")
    assert r.status_code == 201 and r.data["token"].startswith("plx_")
    token = r.data["token"]
    assert TokenPersonal.objects.get().huella != token  # no se guarda el token en claro
    assert "token" not in str(web.get("/api/v1/auth/tokens/").data[0].keys())
    c = con_token(token)
    f = c.post("/api/v1/flujos/", {"nombre": "Desde Claude"}, format="json")
    assert f.status_code == 201
    assert c.post("/api/v1/auth/tokens/", {}, format="json").status_code == 403  # un token no crea tokens
    assert web.delete(f"/api/v1/auth/tokens/{r.data['id']}/").status_code == 204
    assert con_token(token).get("/api/v1/flujos/").status_code in (401, 403)


def test_token_respeta_empresa_y_rol(users, client_for):
    b = Organization.objects.create(name="B", slug="b")
    u = make_user("varias", "viewer")  # lectura en A
    Membership.objects.create(organization=b, user=u, role="editor")  # editor en B
    token = TokenPersonal.emitir(u, "t")[1]
    en_a = con_token(token, Organization.objects.get(slug="empresa-a").id)
    assert en_a.post("/api/v1/flujos/", {"nombre": "x"}, format="json").status_code == 403  # lector en A
    en_b = con_token(token, b.id)
    assert en_b.post("/api/v1/flujos/", {"nombre": "De B"}, format="json").status_code == 201
    assert "De B" not in str(en_a.get("/api/v1/flujos/").data)
    ajena = Organization.objects.create(name="Ajena", slug="ajena")
    assert con_token(token, ajena.id).get("/api/v1/flujos/").status_code == 403


def test_token_falso(users):
    assert con_token("plx_inventado").get("/api/v1/flujos/").status_code in (401, 403)
