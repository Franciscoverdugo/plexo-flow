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


def test_un_agente_edita_pero_no_firma_ni_aprueba_ni_administra(users, client_for):
    """Un agente (Claude por MCP) con el token de un administrador Black Belt puede documentar, pero firmar,
    aprobar, publicar y administrar personas lo hace la persona en la app."""
    adm = users["admin"]
    Membership.objects.filter(user=adm).update(belt="black")
    token = TokenPersonal.emitir(adm, "Claude")[1]
    ag = con_token(token)
    f = ag.post("/api/v1/flujos/plantillas/", {"clave": "compras"}, format="json").data
    rid = ag.post(f"/api/v1/flujos/{f['id']}/revisiones/", {"descripcion_cambio": "Emisión"}, format="json")
    assert rid.status_code == 201  # mandarlo a revisión sí
    rid = rid.data["id"]
    for ruta in ("revisar", "aprobar", "rechazar"):
        r = ag.post(f"/api/v1/flujo-revisiones/{rid}/{ruta}/", {"password": "x", "comentario": "x"}, format="json")
        assert r.status_code == 403 and "agente" in r.data["detail"], ruta
    assert ag.post("/api/v1/departamentos/", {"nombre": "Calidad"}, format="json").status_code == 403
    assert ag.post("/api/v1/orgs/current/invitations/", {"email": "x@y.test", "role": "admin"}, format="json").status_code == 403
    assert ag.patch(f"/api/v1/orgs/current/members/{users['viewer'].id}/", {"role": "admin"}, format="json").status_code == 403
    assert ag.patch(f"/api/v1/users/{users['viewer'].id}/", {"belt": "black"}, format="json").status_code == 403
    assert ag.post("/api/v1/orgs/", {"name": "Otra"}, format="json").status_code == 403
    # la persona en la app sí aprueba
    from .conftest import PWD
    web = client_for(adm)
    r = web.post(f"/api/v1/flujo-revisiones/{rid}/aprobar/", {"password": PWD}, format="json")
    assert r.status_code != 403 and "agente" not in str(r.data)  # la persona no está bloqueada (aquí faltan otros pasos del flujo de firma)


def test_encabezado_de_empresa_invalido_no_truena(users):
    token = TokenPersonal.emitir(users["editor"], "t")[1]
    assert con_token(token, "abc").get("/api/v1/flujos/").status_code == 400
