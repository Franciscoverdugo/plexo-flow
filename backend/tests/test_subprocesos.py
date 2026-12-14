"""Subprocesos (3 niveles, código derivado, tiempo hacia la caja padre), rol Calidad y lista maestra de documentos."""
import pytest

from apps.lienzo.models import Flujo, Nodo

from .conftest import make_user

pytestmark = pytest.mark.django_db


def _proceso(ed):
    f = ed.post("/api/v1/flujos/", {"nombre": "Producción", "area": "Producción", "unidad_tiempo": "h"}, format="json").data
    c = ed.post("/api/v1/carriles/", {"flujo": f["id"], "nombre": "Corte"}, format="json").data
    url = f"/api/v1/flujos/{f['id']}/recorrido/"
    ini = ed.post(url, {"carril": c["id"], "texto": "Inicio", "tipo": "inicio", "primero": True}, format="json").data
    corte = ed.post(url, {"carril": c["id"], "texto": "Cortar tela", "tipo": "paso", "anterior": ini["id"]}, format="json").data
    return f, corte


def test_subproceso_niveles_codigo_y_tiempo(users, client_for):
    ed = client_for(users["editor"])
    f, corte = _proceso(ed)
    padre_codigo = ed.get(f"/api/v1/flujos/{f['id']}/").data["codigo_efectivo"]
    assert client_for(users["viewer"]).post(f"/api/v1/nodos/{corte['id']}/subproceso/").status_code == 403
    r = ed.post(f"/api/v1/nodos/{corte['id']}/subproceso/")
    assert r.status_code == 201 and r.data["codigo"] == f"{padre_codigo}.02"
    sid = r.data["id"]
    assert ed.post(f"/api/v1/nodos/{corte['id']}/subproceso/").data == {"id": sid, "nuevo": False}  # no duplica
    caja = Nodo.objects.get(pk=corte["id"])
    assert caja.tipo == "subproceso" and caja.subflujo_id == sid

    sub = ed.get(f"/api/v1/flujos/{sid}/").data
    assert str(sub["padre"]) == corte["id"] and sub["ruta"][0]["id"] == f["id"] and sub["ruta"][0]["paso"] == "Cortar tela"
    assert [n["tipo"] for n in sub["nodos"]] == ["inicio", "fin"]
    # el tiempo del subproceso (en minutos) sube a la caja padre (en horas)
    Flujo.objects.filter(pk=sid).update(unidad_tiempo="min")
    fin = next(n for n in sub["nodos"] if n["tipo"] == "fin")
    ed.post(f"/api/v1/flujos/{sid}/recorrido/", {"carril": sub["carriles"][0]["id"], "texto": "Tender", "tipo": "paso", "tiempo_min": 30}, format="json")
    ed.post(f"/api/v1/flujos/{sid}/recorrido/", {"carril": sub["carriles"][0]["id"], "texto": "Cortar", "tipo": "paso", "tiempo_min": 60}, format="json")
    assert Nodo.objects.get(pk=corte["id"]).tiempo_trabajo == 1.5
    # tercer nivel no: un paso del subproceso no se detalla
    paso_sub = Nodo.objects.filter(flujo_id=sid, tipo="paso").first()
    assert ed.post(f"/api/v1/nodos/{paso_sub.id}/subproceso/").status_code == 400
    # la lista principal muestra procesos, no subprocesos
    assert sid not in [x["id"] for x in ed.get("/api/v1/flujos/").data]
    assert fin  # (usado arriba)


def test_rol_calidad(users, client_for):
    ed = client_for(users["editor"])
    f, corte = _proceso(ed)
    cal = client_for(make_user("calidad1", "calidad"))
    assert cal.get(f"/api/v1/flujos/{f['id']}/").status_code == 200  # ve todo
    assert cal.patch(f"/api/v1/nodos/{corte['id']}/", {"texto": "x"}, format="json").status_code == 403  # no cambia el flujo
    assert cal.post("/api/v1/nodos/", {"flujo": f["id"], "tipo": "paso", "texto": "x", "x": 0, "y": 0}, format="json").status_code == 403
    fnd = cal.post("/api/v1/nodos/", {"flujo": f["id"], "tipo": "problema", "texto": "Corte desviado", "sobre": corte["id"], "x": 0, "y": 0}, format="json")
    assert fnd.status_code == 201
    from .test_reportes import _foto as _f
    cal.post(f"/api/v1/nodos/{fnd.data['id']}/fotos/", {"fotos": [_f()], "despues": "1"}, format="multipart")
    r = cal.patch(f"/api/v1/nodos/{fnd.data['id']}/", {"estado": "resuelto", "resultado": "Se recalibró"}, format="json")
    assert r.data["estado"] == "resuelto" and r.data["resuelto_por_nombre"] == "calidad1" and r.data["creado_por_nombre"] == "calidad1"
    assert cal.patch(f"/api/v1/nodos/{fnd.data['id']}/", {"tipo": "paso"}, format="json").status_code == 403
    from .test_reportes import _foto
    assert cal.post(f"/api/v1/nodos/{corte['id']}/fotos/", {"fotos": [_foto()]}, format="multipart").status_code == 201  # evidencia sí
    assert cal.post(f"/api/v1/nodos/{corte['id']}/subproceso/").status_code == 201  # Calidad documenta pasos de trabajo en piso
    rid = ed.post(f"/api/v1/flujos/{f['id']}/revisiones/", {"descripcion_cambio": "Emisión"}, format="json").data["id"]
    assert cal.post(f"/api/v1/flujo-revisiones/{rid}/aprobar/", {"password": "x"}, format="json").status_code == 403  # no aprueba


def test_lista_maestra(users, client_for):
    ed = client_for(users["editor"])
    f, corte = _proceso(ed)
    ed.post(f"/api/v1/nodos/{corte['id']}/subproceso/")
    filas = client_for(users["viewer"]).get("/api/v1/lista-maestra/").data
    tipos = {x["tipo"] for x in filas}
    assert tipos == {"Procedimiento", "Subproceso", "Hoja de proceso"} and all(x["estado"] == "Borrador" for x in filas)
    sub = next(x for x in filas if x["tipo"] == "Subproceso")
    assert sub["padre"]["id"] == f["id"] and sub["codigo"].endswith(".02")


def test_pasos_de_trabajo_antes_del_fin(users, client_for):
    from apps.lienzo import analisis
    from apps.lienzo.models import Flujo, Nodo

    ed = client_for(users["editor"])
    f, corte = _proceso(ed)
    sid = ed.post(f"/api/v1/nodos/{corte['id']}/subproceso/").data["id"]
    sub = ed.get(f"/api/v1/flujos/{sid}/").data
    c = sub["carriles"][0]["id"]
    for t in ("Colocar la tela en la mesa", "Ejecutar el corte en la máquina 2"):
        ed.post(f"/api/v1/flujos/{sid}/recorrido/", {"carril": c, "texto": t, "tipo": "paso", "tiempo_min": 3}, format="json")
    flujo = Flujo.objects.get(pk=sid)
    num = analisis.numerar(list(flujo.nodos.all()), list(flujo.conexiones.all()))
    assert [n.texto for n in sorted(Nodo.objects.filter(flujo=flujo), key=lambda n: num[n.id])] == ["Inicio", "Colocar la tela en la mesa", "Ejecutar el corte en la máquina 2", "Fin"]


def test_lista_maestra_obsoletos_y_aprobador(users, client_for):
    from apps.orgs.models import Membership
    from .conftest import PWD
    ed, dueno, adm = client_for(users["editor"]), client_for(users["owner"]), client_for(users["admin"])
    f = ed.post("/api/v1/flujos/plantillas/", {"clave": "compras"}, format="json").data
    for cambio in ("Emisión", "Segunda"):
        rid = ed.post(f"/api/v1/flujos/{f['id']}/revisiones/", {"descripcion_cambio": cambio}, format="json").data["id"]
        dueno.post(f"/api/v1/flujo-revisiones/{rid}/revisar/", {"password": PWD}, format="json")
        assert adm.post(f"/api/v1/flujo-revisiones/{rid}/aprobar/", {"password": PWD}, format="json").status_code == 200
    filas = ed.get("/api/v1/lista-maestra/").data
    pro = next(x for x in filas if x["tipo"] == "Procedimiento" and x["id"] == f["id"])
    assert pro["revision"] == 2 and pro["aprobado_por"] and pro["ultimo_cambio"] == "Segunda"
    obs = ed.get("/api/v1/lista-maestra/?obsoletos=1").data
    assert [(x["revision"], x["estado"]) for x in obs if x["id"] == f["id"]] == [(1, "Obsoleto")]
