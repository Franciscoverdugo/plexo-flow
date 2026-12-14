"""Empresa grande: departamentos con sus editores, categoría del mapa de procesos, responsable y estado calculado."""
import pytest

from apps.lienzo.models import Departamento, Flujo

from .conftest import make_user

pytestmark = pytest.mark.django_db


def test_departamentos_y_permisos(users, client_for):
    adm, ed = client_for(users["admin"]), client_for(users["editor"])
    ed2_user = make_user("editor2", "editor")
    ed2 = client_for(ed2_user)
    assert ed.post("/api/v1/departamentos/", {"nombre": "Producción"}, format="json").status_code == 403  # solo dueño/admin
    prd = adm.post("/api/v1/departamentos/", {"nombre": "Producción", "color": "#0f766e"}, format="json")
    assert prd.status_code == 201 and prd.data["abreviatura"] == "PRD"
    cmp_ = adm.post("/api/v1/departamentos/", {"nombre": "Compras"}, format="json").data
    assert adm.post("/api/v1/departamentos/", {"nombre": "producción"}, format="json").status_code == 400  # repetido

    f = ed.post("/api/v1/flujos/", {"nombre": "Corte", "departamento": prd.data["id"], "categoria": "clave",
                                    "responsable": users["editor"].id}, format="json")
    assert f.status_code == 201
    d = ed.get(f"/api/v1/flujos/{f.data['id']}/").data
    assert d["codigo_efectivo"] == "PRO-PRD-001" and d["area"] == "Producción" and d["estado"] == "borrador"
    assert d["departamento_info"]["nombre"] == "Producción" and d["responsable_nombre"] and d["puede_editar"] is True

    # Producción solo la editan sus editores
    adm.patch(f"/api/v1/departamentos/{prd.data['id']}/", {"editores": [users["editor"].id]}, format="json")
    assert ed2.patch(f"/api/v1/flujos/{f.data['id']}/", {"nombre": "x"}, format="json").status_code == 403
    assert ed2.post("/api/v1/carriles/", {"flujo": f.data["id"], "nombre": "Corte"}, format="json").status_code == 403
    assert ed2.get(f"/api/v1/flujos/{f.data['id']}/").data["puede_editar"] is False  # pero lo ve
    assert ed.patch(f"/api/v1/flujos/{f.data['id']}/", {"proyecto": "Línea 2"}, format="json").status_code == 200
    assert ed2.post("/api/v1/flujos/", {"nombre": "Y", "departamento": prd.data["id"]}, format="json").status_code == 403
    assert ed2.post("/api/v1/flujos/", {"nombre": "Y", "departamento": cmp_["id"]}, format="json").status_code == 201  # sin editores: cualquiera
    assert adm.patch(f"/api/v1/flujos/{f.data['id']}/", {"nombre": "Corte de tela"}, format="json").status_code == 200

    # renombrar no cambia el código; borrar con flujos no se deja
    adm.patch(f"/api/v1/departamentos/{prd.data['id']}/", {"nombre": "Manufactura"}, format="json")
    assert ed.get(f"/api/v1/flujos/{f.data['id']}/").data["codigo_efectivo"] == "PRO-PRD-001"
    assert adm.delete(f"/api/v1/departamentos/{prd.data['id']}/").status_code == 400
    lista = ed.get("/api/v1/departamentos/").data
    assert {x["nombre"]: x["flujos"] for x in lista} == {"Manufactura": 1, "Compras": 1}


def test_editores_de_otra_empresa_no_se_aceptan(users, client_for):
    from apps.orgs.models import Organization

    otra = make_user("ajeno", "editor", Organization.objects.create(name="Otra", slug="otra"))
    r = client_for(users["admin"]).post("/api/v1/departamentos/", {"nombre": "Calidad", "editores": [otra.id]}, format="json")
    assert r.status_code == 400


def test_backfill_de_areas():
    import importlib

    from apps.orgs.models import Organization

    org = Organization.objects.create(name="E", slug="e")
    Flujo.all_objects.create(organization=org, nombre="a", area="Almacén ")
    Flujo.all_objects.create(organization=org, nombre="b", area="almacén")
    mig = importlib.import_module("apps.lienzo.migrations.0019_departamentos")
    from django.apps import apps
    mig.desde_areas(apps, None)
    deps = list(Departamento.all_objects.filter(organization=org))
    assert len(deps) == 1 and deps[0].codigo == "ALM"
    assert Flujo.all_objects.filter(organization=org, departamento=deps[0]).count() == 2
