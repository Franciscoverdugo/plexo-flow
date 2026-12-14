"""Bandeja de calidad: estados, «Ya voy», cierre con aviso a quien reportó, confirmación, escalamiento y conteo por paso."""
from datetime import timedelta

import pytest
from django.utils import timezone

from apps.lienzo.calidad import escalar
from apps.lienzo.models import Aviso, Nodo
from apps.orgs.models import Membership

from .conftest import make_user

pytestmark = pytest.mark.django_db


def _reporte(cliente, op, sev="alta", tipo="problema"):
    f = cliente.post("/api/v1/flujos/plantillas/", {"clave": "compras"}, format="json").data
    Nodo.all_objects.filter(flujo_id=f["id"], tipo__in=["problema", "kaizen"]).delete()  # la plantilla trae ejemplos
    f = cliente.get(f"/api/v1/flujos/{f['id']}/").data
    paso = next(n for n in f["nodos"] if n["tipo"] == "paso")
    datos = {"paso": paso["id"], "tipo": tipo, "texto": "Falla de prueba"}
    if tipo == "problema":
        datos.update(categoria="paro", severidad=sev)
    r = op.post("/api/v1/reportes/", datos, format="multipart")
    assert r.status_code == 201, r.data
    return f, paso, r.data


def test_ciclo_en_la_bandeja(users, client_for):
    ed, owner = client_for(users["editor"]), client_for(users["owner"])
    op_user = make_user("operador", "reporta")
    op = client_for(op_user)
    f, paso, rep = _reporte(ed, op)

    b = owner.get("/api/v1/calidad/bandeja/").data
    assert b["conteos"]["abierto"] == 1 and b["items"][0]["folio"] == rep["folio"] and b["items"][0]["urgente"]
    assert b["tablero"]["abiertos"] == 1 and b["tablero"]["top_pasos"][0]["id"] == paso["id"]
    assert client_for(op_user).get("/api/v1/calidad/bandeja/").status_code == 403  # solo reporta no ve la bandeja

    viewer = client_for(users["viewer"])
    assert viewer.post(f"/api/v1/calidad/{rep['id']}/mover/", {"accion": "ya_voy"}, format="json").status_code == 403
    r = owner.post(f"/api/v1/calidad/{rep['id']}/mover/", {"accion": "ya_voy"}, format="json")
    assert r.status_code == 200 and r.data["estado"] == "atendido" and r.data["asignado_nombre"] == "owner"
    assert Aviso.all_objects.filter(usuario=op_user, texto__contains="ya va").exists()

    assert owner.post(f"/api/v1/calidad/{rep['id']}/mover/", {"accion": "cerrar"}, format="json").status_code == 400  # sin resultado
    assert owner.post(f"/api/v1/calidad/{rep['id']}/mover/", {"accion": "en_accion", "contramedida": "Afilar la sierra"}, format="json").data["accion"] == "Afilar la sierra"
    r = owner.post(f"/api/v1/calidad/{rep['id']}/mover/", {"accion": "cerrar", "resultado": "Se afiló la sierra"}, format="json")
    assert r.data["estado"] == "resuelto"
    assert Aviso.all_objects.filter(usuario=op_user, texto__contains="¿Quedó resuelto?").exists()

    # quien reportó dice que no: se reabre y se avisa a quien lo atendía
    assert viewer.post(f"/api/v1/reportes/{rep['id']}/confirmar/", {"resuelto": False}, format="json").status_code == 404
    r = op.post(f"/api/v1/reportes/{rep['id']}/confirmar/", {"resuelto": False}, format="json")
    assert r.data["estado"] == "en_proceso" and Nodo.all_objects.get(pk=rep["id"]).confirmado is False
    assert Aviso.all_objects.filter(usuario=users["owner"], texto__contains="NO quedó resuelto").exists()

    # vista de calidad: conteo por paso
    c = owner.get(f"/api/v1/calidad/flujo/{f['id']}/").data
    assert c[paso["id"]]["problemas"] == 1 and c[paso["id"]]["nivel"] == "alta"


def test_escalamiento(users, client_for):
    ed = client_for(users["editor"])
    op = client_for(make_user("operador", "reporta"))
    _, _, rep = _reporte(ed, op, sev="alta")
    _, _, idea = _reporte(ed, op, tipo="mejora")
    sup = make_user("supervisor", "viewer")
    Membership.objects.filter(user=sup).update(escala=1)
    ger = make_user("gerente", "viewer")
    Membership.objects.filter(user=ger).update(escala=2)

    ahora = timezone.now()
    assert escalar(ahora + timedelta(minutes=2)) == 0
    assert escalar(ahora + timedelta(minutes=6)) == 1
    assert Aviso.all_objects.filter(usuario=sup, texto__startswith="Sin «Ya voy»").count() == 1
    assert escalar(ahora + timedelta(minutes=7)) == 0  # no repite
    assert escalar(ahora + timedelta(minutes=16)) == 1
    assert Aviso.all_objects.filter(usuario=ger, texto__startswith="ESCALADO").exists()
    assert not Aviso.all_objects.filter(usuario=sup, texto__startswith="ESCALADO").exists()

    # la mejora vence a las 72 h; el supervisor con escala 1 puede atender aunque sea de solo lectura
    assert escalar(ahora + timedelta(hours=73)) == 1
    assert Aviso.all_objects.filter(usuario=sup, texto__contains=idea["folio"]).exists()
    r = client_for(sup).post(f"/api/v1/calidad/{idea['id']}/mover/", {"accion": "ya_voy"}, format="json")
    assert r.status_code == 200


def test_tiempos_por_empresa(users, client_for):
    admin = client_for(users["admin"])
    assert admin.patch("/api/v1/orgs/current/", {"escalar_1_min": 10, "escalar_2_min": 5}, format="json").status_code == 400
    r = admin.patch("/api/v1/orgs/current/", {"escalar_1_min": 10, "escalar_2_min": 30}, format="json")
    assert r.status_code == 200 and r.data["escalar_1_min"] == 10
    assert client_for(users["editor"]).patch("/api/v1/orgs/current/", {"escalar_1_min": 3}, format="json").status_code == 403
    uid = users["viewer"].id
    assert admin.patch(f"/api/v1/orgs/current/members/{uid}/", {"escala": 2}, format="json").status_code == 200
    assert Membership.objects.get(user_id=uid).escala == 2
