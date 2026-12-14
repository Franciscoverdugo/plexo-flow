"""Lienzo de flujos: crear, mover, conectar, anotar; y separación entre empresas."""
import pytest

from apps.orgs.models import Organization

from .conftest import make_user

pytestmark = pytest.mark.django_db


def flujo(c, nombre="Tejido"):
    r = c.post("/api/v1/flujos/", {"nombre": nombre}, format="json")
    assert r.status_code == 201, r.data
    return r.data


def nodo(c, f, **kw):
    r = c.post("/api/v1/nodos/", {"flujo": f["id"], "tipo": "paso", "texto": "Paso", "x": 0, "y": 0, **kw}, format="json")
    assert r.status_code == 201, r.data
    return r.data


def test_armar_un_flujo(users, client_for):
    ed = client_for(users["editor"])
    f = flujo(ed)
    a = nodo(ed, f, tipo="inicio", texto="Inicio")
    b = nodo(ed, f, texto="Montar plegador", x=200)
    c = nodo(ed, f, tipo="decision", texto="¿Orden lista?", x=400)
    for o, d, et in ((a, b, ""), (b, c, ""), (c, b, "No")):
        assert ed.post("/api/v1/conexiones/", {"flujo": f["id"], "origen": o["id"], "destino": d["id"], "etiqueta": et}, format="json").status_code == 201
    p = nodo(ed, f, tipo="problema", texto="Orden llega incompleta", sobre=c["id"], x=420, y=-120)
    nodo(ed, f, tipo="documento", texto="Instructivo de liberación", sobre=c["id"], x=420, y=140)
    assert ed.patch(f"/api/v1/nodos/{b['id']}/", {"x": 250, "y": 40}, format="json").status_code == 200  # mover
    full = ed.get(f"/api/v1/flujos/{f['id']}/").data
    assert len(full["nodos"]) == 5 and len(full["conexiones"]) == 3 and full["problemas_abiertos"] == 1
    assert ed.delete(f"/api/v1/nodos/{p['id']}/").status_code == 204


def test_lector_no_edita(users, client_for):
    f = flujo(client_for(users["editor"]))
    v = client_for(users["viewer"])
    assert v.get(f"/api/v1/flujos/{f['id']}/").status_code == 200
    assert v.post("/api/v1/nodos/", {"flujo": f["id"], "texto": "x"}, format="json").status_code == 403
    assert v.patch(f"/api/v1/flujos/{f['id']}/", {"nombre": "x"}, format="json").status_code == 403


def test_no_se_mezclan_flujos(users, client_for):
    ed = client_for(users["editor"])
    f1, f2 = flujo(ed, "Uno"), flujo(ed, "Dos")
    a, b = nodo(ed, f1), nodo(ed, f2)
    r = ed.post("/api/v1/conexiones/", {"flujo": f1["id"], "origen": a["id"], "destino": b["id"]}, format="json")
    assert r.status_code == 400
    assert ed.post("/api/v1/nodos/", {"flujo": f1["id"], "tipo": "problema", "sobre": b["id"]}, format="json").status_code == 400
    assert ed.patch(f"/api/v1/nodos/{a['id']}/", {"flujo": f2["id"]}, format="json").status_code == 400


def test_otra_empresa_no_ve_ni_toca_el_lienzo(users, client_for):
    ed = client_for(users["editor"])
    f = flujo(ed, "Secreto de A")
    n = nodo(ed, f, texto="Paso secreto")
    b = client_for(make_user("b_editor", "editor", org=Organization.objects.create(name="B", slug="b")))
    assert b.get("/api/v1/flujos/").data == [] or "Secreto de A" not in str(b.get("/api/v1/flujos/").data)
    assert "Paso secreto" not in str(b.get("/api/v1/nodos/").data)
    assert b.get(f"/api/v1/flujos/{f['id']}/").status_code == 404
    assert b.patch(f"/api/v1/nodos/{n['id']}/", {"texto": "hackeado"}, format="json").status_code == 404
    assert b.delete(f"/api/v1/flujos/{f['id']}/").status_code == 404
    assert b.post("/api/v1/nodos/", {"flujo": f["id"], "texto": "intruso"}, format="json").status_code == 400
    fb = flujo(b, "De B")
    nb = nodo(b, fb)
    assert b.post("/api/v1/conexiones/", {"flujo": fb["id"], "origen": nb["id"], "destino": n["id"]}, format="json").status_code == 400
