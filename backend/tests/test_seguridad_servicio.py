"""Servicio compartido: sin lectura anónima y sin conexiones a bases externas (salvo que se activen a propósito)."""
from django.test import override_settings

from apps.metrics.engine import QueryError, run_query
from apps.metrics.models import DataSource


def test_modo_invitado_apagado_por_defecto(client_for, users):
    from django.conf import settings
    assert settings.GUEST_MODE_ENABLED is False
    r = client_for(None).get("/api/v1/processes/")
    assert r.status_code in (401, 403)


def test_no_se_pueden_crear_fuentes_externas(client_for, users):
    r = client_for(users["admin"]).post("/api/v1/datasources/", {"name": "x", "kind": "postgresql", "env_var": "PLEXO_DS_PRUEBA"}, format="json")
    assert r.status_code == 403
    assert DataSource.objects.count() == 0


def test_motor_no_conecta_a_bases_externas(db):
    ds = DataSource(name="x", kind="sqlite", env_var="PATH")
    try:
        run_query(ds, "SELECT date('now'), 1")
        assert False, "debió negarse"
    except QueryError as e:
        assert "desactivadas" in str(e)


@override_settings(EXTERNAL_DATASOURCES_ENABLED=True)
def test_se_pueden_activar_a_proposito(client_for, users):
    r = client_for(users["admin"]).post("/api/v1/datasources/", {"name": "x", "kind": "postgresql", "env_var": "PLEXO_DS_PRUEBA"}, format="json")
    assert r.status_code == 201
