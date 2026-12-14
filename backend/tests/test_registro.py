"""Registro con verificación de correo, invitaciones, varias empresas por persona."""
import re

import pytest
from django.core import mail

from apps.orgs.models import Invitation, Membership, Organization

from .conftest import PWD, make_user

pytestmark = pytest.mark.django_db
CLAVE = "una-clave-suficientemente-larga"


def enlace(texto, ruta):
    return re.search(rf"{ruta}/(\S+)", texto).group(1)


def registrar(client, email="ana@ejemplo.com", empresa="Taller Ana"):
    return client.post("/api/v1/auth/signup/", {"name": "Ana", "email": email, "password": CLAVE, "company": empresa}, format="json")


def test_registro_crea_empresa_y_pide_verificar(client_for):
    c = client_for()
    assert registrar(c).status_code == 201
    assert len(mail.outbox) == 1 and "Activa tu cuenta" in mail.outbox[0].subject
    # antes de verificar no puede entrar
    assert c.post("/api/v1/auth/login/", {"username": "ana@ejemplo.com", "password": CLAVE}, format="json").status_code == 400
    token = enlace(mail.outbox[0].body, "/verificar")
    r = c.post("/api/v1/auth/verify/", {"token": token}, format="json")
    assert r.status_code == 200 and r.data["organization"]["name"] == "Taller Ana" and r.data["role"] == "admin"
    from rest_framework.test import APIClient
    assert APIClient().post("/api/v1/auth/verify/", {"token": token}, format="json").status_code == 409  # el enlace no es de acceso
    # ya puede trabajar: crea un proceso en SU empresa
    assert c.post("/api/v1/processes/", {"name": "Mi primer proceso", "category": "core"}, format="json").status_code == 201


def test_registro_valida_y_no_revela_cuentas(client_for):
    c = client_for()
    r = c.post("/api/v1/auth/signup/", {"name": "", "email": "x", "password": "corta", "company": ""}, format="json")
    assert r.status_code == 400 and {"name", "email", "company"} <= set(r.data)
    registrar(c)
    mail.outbox.clear()
    r = registrar(c, empresa="Otra")  # mismo correo: misma respuesta, no crea otra empresa
    assert r.status_code == 201 and Organization.objects.filter(name="Otra").count() == 0
    assert "Ya tienes una cuenta" in mail.outbox[0].subject


def test_token_falso_no_sirve(client_for):
    assert client_for().post("/api/v1/auth/verify/", {"token": "1:abc:def"}, format="json").status_code == 400


def test_invitacion_a_persona_nueva(users, client_for):
    admin = client_for(users["admin"])
    r = admin.post("/api/v1/orgs/current/invitations/", {"email": "luis@ejemplo.com", "role": "editor"}, format="json")
    assert r.status_code == 201
    token = enlace(mail.outbox[-1].body, "/invitacion")
    nuevo = client_for()
    info = nuevo.get(f"/api/v1/invitations/{token}/").data
    assert info["organization"] == "Empresa A" and info["has_account"] is False
    r = nuevo.post(f"/api/v1/invitations/{token}/accept/", {"name": "Luis", "password": CLAVE}, format="json")
    assert r.status_code == 200 and r.data["organization"]["name"] == "Empresa A" and r.data["role"] == "editor"
    # ya ve los datos de la Empresa A y aparece en su equipo
    assert nuevo.get("/api/v1/processes/").status_code == 200
    assert "luis@ejemplo.com" in str(admin.get("/api/v1/orgs/current/").data["members"])
    # el enlace es de un solo uso
    assert client_for().get(f"/api/v1/invitations/{token}/").status_code == 404


def test_invitacion_solo_para_su_correo(users, client_for):
    admin = client_for(users["admin"])
    admin.post("/api/v1/orgs/current/invitations/", {"email": "otra@ejemplo.com"}, format="json")
    token = Invitation.objects.get(email="otra@ejemplo.com").token
    intruso = client_for(users["viewer"])  # sesión de otra persona
    assert intruso.post(f"/api/v1/invitations/{token}/accept/", {}, format="json").status_code == 403


def test_solo_admin_invita_y_gestiona(users, client_for):
    editor = client_for(users["editor"])
    assert editor.post("/api/v1/orgs/current/invitations/", {"email": "z@ejemplo.com"}, format="json").status_code == 403
    assert "invitations" not in editor.get("/api/v1/orgs/current/").data
    assert editor.delete(f"/api/v1/orgs/current/members/{users['viewer'].id}/").status_code == 403


def test_siempre_queda_un_admin(users, client_for):
    admin = client_for(users["admin"])
    yo = users["admin"].id
    assert admin.patch(f"/api/v1/orgs/current/members/{yo}/", {"role": "viewer"}, format="json").status_code == 400
    assert admin.delete(f"/api/v1/orgs/current/members/{yo}/").status_code == 400
    assert admin.patch(f"/api/v1/orgs/current/members/{users['viewer'].id}/", {"role": "editor"}, format="json").status_code == 200


def test_varias_empresas_y_cambio(users, client_for):
    c = client_for(users["editor"])
    r = c.post("/api/v1/orgs/", {"name": "Mi segundo negocio"}, format="json")
    assert r.status_code == 201 and r.data["organization"]["name"] == "Mi segundo negocio" and r.data["role"] == "admin"
    p = c.post("/api/v1/processes/", {"name": "Proceso del segundo", "category": "core"}, format="json").data
    a = Organization.objects.get(slug="empresa-a")
    r = c.post("/api/v1/orgs/switch/", {"organization": a.id}, format="json")
    assert r.data["organization"]["name"] == "Empresa A" and r.data["role"] == "editor"
    assert p["id"] not in {x["id"] for x in c.get("/api/v1/processes/").data}
    otra = Organization.objects.create(name="Ajena", slug="ajena")
    assert c.post("/api/v1/orgs/switch/", {"organization": otra.id}, format="json").status_code == 404


def test_admin_de_a_no_cambia_cuenta_de_alguien_en_otra_empresa(users, client_for):
    b = Organization.objects.create(name="Empresa B", slug="empresa-b")
    compartida = make_user("compartida", "viewer", org=b)
    Membership.objects.create(organization=Organization.objects.get(slug="empresa-a"), user=compartida, role="viewer")
    admin_a = client_for(users["admin"])
    r = admin_a.patch(f"/api/v1/users/{compartida.id}/", {"password": "otra-clave-larguisima-123"}, format="json")
    assert r.status_code == 400
    assert admin_a.patch(f"/api/v1/users/{compartida.id}/", {"role": "editor"}, format="json").status_code == 200
    compartida.refresh_from_db()
    assert compartida.check_password(PWD)


def test_registro_sin_verificar_correo(settings):
    from rest_framework.test import APIClient
    api_client = APIClient()
    """Sin envío de correo (LEANFLOW_VERIFICAR_CORREO=0): la cuenta queda activa y entra al momento; el correo repetido se rechaza."""
    settings.VERIFICAR_CORREO = False
    r = registrar(api_client)
    assert r.status_code == 201 and r.data["activa"] is True and r.data["authenticated"] is True
    assert len(mail.outbox) == 0
    assert api_client.get("/api/v1/auth/me/").data["organization"]["name"] == "Taller Ana"
    otro = registrar(APIClient(), empresa="Otra")
    assert otro.status_code == 400 and "email" in otro.data
    assert Organization.objects.filter(name="Otra").count() == 0


def test_logo_de_la_empresa(users, client_for):
    """El administrador sube el logo (PNG/JPG/WebP, sin SVG); cualquier miembro lo ve; otra empresa no."""
    import io

    from PIL import Image
    from django.core.files.uploadedfile import SimpleUploadedFile

    from .conftest import make_user
    buf = io.BytesIO(); Image.new("RGB", (40, 20), "navy").save(buf, "PNG")
    admin, viewer = client_for(users["admin"]), client_for(users["viewer"])
    assert viewer.post("/api/v1/orgs/current/logo/", {"logo": SimpleUploadedFile("l.png", buf.getvalue())}, format="multipart").status_code == 403
    svg = SimpleUploadedFile("l.svg", b"<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>")
    assert admin.post("/api/v1/orgs/current/logo/", {"logo": svg}, format="multipart").status_code == 400
    r = admin.post("/api/v1/orgs/current/logo/", {"logo": SimpleUploadedFile("l.png", buf.getvalue())}, format="multipart")
    assert r.status_code == 200 and r.data["logo"]
    g = viewer.get("/api/v1/orgs/current/logo/")
    assert g.status_code == 200 and g["Content-Type"] == "image/png"
    assert viewer.get("/api/v1/auth/me/").data["organization"]["logo"]
    ajeno = client_for(make_user("ajeno-logo", "admin", Organization.crear("Otra")))
    assert ajeno.get("/api/v1/orgs/current/logo/").status_code == 404
    assert admin.delete("/api/v1/orgs/current/logo/").status_code == 204
