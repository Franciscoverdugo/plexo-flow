"""Entrar con Google: validación del ID token en el servidor, cuenta enlazada, cuenta nueva y rechazos."""
import pytest

from apps.accounts.models import Profile
from apps.orgs.models import Organization

from .conftest import make_user

pytestmark = pytest.mark.django_db
CID = "942430272037-prueba.apps.googleusercontent.com"


@pytest.fixture
def google(settings, monkeypatch):
    settings.GOOGLE_CLIENT_ID = CID
    tokens = {}

    def falso(token, request, audience):
        assert audience == CID
        if token not in tokens:
            raise ValueError("firma inválida")
        return tokens[token]
    monkeypatch.setattr("google.oauth2.id_token.verify_oauth2_token", falso)
    return tokens


def test_credencial_falsa_se_rechaza(settings):
    """Sin simulación: un JWT inventado no pasa la verificación real de Google."""
    from rest_framework.test import APIClient
    settings.GOOGLE_CLIENT_ID = CID
    falso = "eyJhbGciOiJSUzI1NiIsImtpZCI6ImZha2UifQ.eyJlbWFpbCI6Imp1YW5AZXhhbXBsZS5jb20iLCJhdWQiOiJ4In0.ZmlybWFmYWxzYQ"
    r = APIClient().post("/api/v1/auth/google/", {"credential": falso}, format="json")
    assert r.status_code == 400
    assert APIClient().post("/api/v1/auth/google/", {}, format="json").status_code == 400


def test_cuenta_enlazada_entra_como_su_usuario(google):
    from rest_framework.test import APIClient
    org = Organization.crear("Plexo")
    dueno = make_user("dueno@empresa.test", "admin", org)
    dueno.first_name = "Pat"; dueno.save()
    Profile.objects.filter(user=dueno).update(google_email="pat.personal@gmail.test")
    google["t1"] = {"iss": "https://accounts.google.com", "sub": "111", "email": "pat.personal@gmail.test", "email_verified": True, "name": "Pat V"}
    c = APIClient()
    r = c.post("/api/v1/auth/google/", {"credential": "t1"}, format="json")
    assert r.status_code == 200 and r.data["username"] == "dueno@empresa.test" and r.data["organization"]["name"] == "Plexo"
    assert r.data["role"] == "admin" and Profile.objects.get(user=dueno).google_sub == "111"
    # otra identidad de Google con el mismo correo enlazado ya no entra
    google["t2"] = {**google["t1"], "sub": "999"}
    assert APIClient().post("/api/v1/auth/google/", {"credential": "t2"}, format="json").status_code == 400


def test_cuenta_nueva_y_correo_sin_verificar(google):
    from rest_framework.test import APIClient
    google["n"] = {"iss": "accounts.google.com", "sub": "222", "email": "ana@gmail.test", "email_verified": True, "name": "Ana"}
    c = APIClient()
    r = c.post("/api/v1/auth/google/", {"credential": "n"}, format="json")
    assert r.status_code == 200 and r.data["nuevo"] is True and r.data["email"] == "ana@gmail.test"
    r = c.post("/api/v1/auth/google/", {"credential": "n", "company": "Taller Ana"}, format="json")
    assert r.status_code == 201 and r.data["organization"]["name"] == "Taller Ana" and r.data["role"] == "admin"
    google["x"] = {"iss": "accounts.google.com", "sub": "333", "email": "sin@gmail.test", "email_verified": False}
    assert APIClient().post("/api/v1/auth/google/", {"credential": "x"}, format="json").status_code == 400
    google["e"] = {"iss": "https://evil.example", "sub": "444", "email": "otro@gmail.test", "email_verified": True}
    assert APIClient().post("/api/v1/auth/google/", {"credential": "e"}, format="json").status_code == 400


def test_sin_client_id_no_hay_google(settings):
    from rest_framework.test import APIClient
    settings.GOOGLE_CLIENT_ID = ""
    assert APIClient().get("/api/v1/auth/me/").data["google_client_id"] is None
    assert APIClient().post("/api/v1/auth/google/", {"credential": "x"}, format="json").status_code == 400


def test_correo_registrado_por_otro_pierde_su_contrasena_al_entrar_con_google(google):
    """Alguien registró el correo de otra persona con su propia contraseña: cuando la dueña real entra con Google,
    esa contraseña, sus tokens y sus sesiones dejan de servir."""
    from rest_framework.test import APIClient

    from apps.orgs.models import TokenPersonal

    from .conftest import PWD
    victima = make_user("ceo@victima.test", "admin")
    TokenPersonal.objects.create(user=victima, nombre="x", inicio="plx_abc", huella="h" * 64)
    atacante = APIClient()
    assert atacante.post("/api/v1/auth/login/", {"username": "ceo@victima.test", "password": PWD}, format="json").status_code == 200
    google["g"] = {"iss": "accounts.google.com", "sub": "999", "email": "ceo@victima.test", "email_verified": True}
    assert APIClient().post("/api/v1/auth/google/", {"credential": "g"}, format="json").status_code == 200
    victima.refresh_from_db()
    assert not victima.has_usable_password()
    assert not TokenPersonal.objects.filter(user=victima, revocado__isnull=True).exists()
    assert atacante.get("/api/v1/flujos/").status_code in (401, 403)  # su sesión vieja ya no sirve
    assert APIClient().post("/api/v1/auth/login/", {"username": "ceo@victima.test", "password": PWD}, format="json").status_code != 200
