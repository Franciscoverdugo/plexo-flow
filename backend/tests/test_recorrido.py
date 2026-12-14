"""Fase 1 · recorrido: crear pasos en sitio (área, símbolo, minutos, VA/NNVA/NVA) conectados al anterior, y fotos por paso."""
import pytest

from apps.lienzo import analisis
from apps.lienzo.models import Conexion, Nodo

from .test_reportes import _foto

pytestmark = pytest.mark.django_db


def test_recorrido_y_fotos(users, client_for):
    ed = client_for(users["editor"])
    f = ed.post("/api/v1/flujos/", {"nombre": "Recibo de material", "unidad_tiempo": "h"}, format="json").data
    c1 = ed.post("/api/v1/carriles/", {"flujo": f["id"], "nombre": "Almacén"}, format="json").data
    c2 = ed.post("/api/v1/carriles/", {"flujo": f["id"], "nombre": "Calidad"}, format="json").data
    url = f"/api/v1/flujos/{f['id']}/recorrido/"
    assert ed.post(url, {"carril": c1["id"], "tipo": "paso"}, format="json").status_code == 400  # sin nombre
    a = ed.post(url, {"carril": c1["id"], "texto": "Descargar el camión", "tipo": "paso", "tiempo_min": 30, "valor": "necesario", "primero": True}, format="json").data
    b = ed.post(url, {"carril": c2["id"], "texto": "Revisar certificado", "tipo": "inspeccion", "tiempo_min": "15", "valor": "necesario", "anterior": a["id"]}, format="json").data
    c = ed.post(url, {"carril": c1["id"], "texto": "Acomodar en rack", "tipo": "almacen", "valor": "va"}, format="json").data  # anterior = último
    assert a["tiempo_trabajo"] == 0.5 and b["tiempo_trabajo"] == 0.25  # minutos → horas del flujo
    assert b["tipo"] == "inspeccion" and b["carril"] == c2["id"]
    assert Conexion.objects.filter(origen_id=a["id"], destino_id=b["id"]).exists()
    assert Conexion.objects.filter(origen_id=b["id"], destino_id=c["id"]).exists()
    assert a["x"] < b["x"] < c["x"]  # una columna a la derecha cada vez
    nodos = list(Nodo.objects.filter(flujo_id=f["id"]))
    assert analisis.numerar(nodos, list(Conexion.objects.filter(flujo_id=f["id"])))[Nodo.objects.get(pk=c["id"]).id] == 3

    r = ed.post(f"/api/v1/nodos/{a['id']}/fotos/", {"fotos": [_foto(), _foto("b.jpg")]}, format="multipart")
    assert r.status_code == 201 and len(r.data) == 2
    assert ed.post(f"/api/v1/nodos/{a['id']}/fotos/", {"fotos": [_foto(), _foto("c.jpg")]}, format="multipart").status_code == 400  # serían 4
    assert client_for(users["viewer"]).post(f"/api/v1/nodos/{a['id']}/fotos/", {"fotos": [_foto()]}, format="multipart").status_code == 403
    assert ed.delete(f"/api/v1/fotos/{r.data[0]['id']}/").status_code == 204
    assert len(ed.get(f"/api/v1/flujos/{f['id']}/").data["nodos"][0]["fotos"]) in (0, 1)


def test_decision_si_no_y_tipo_de_flecha(users, client_for):
    ed = client_for(users["editor"])
    f = ed.post("/api/v1/flujos/", {"nombre": "Decisiones"}, format="json").data
    mk = lambda t, tipo: ed.post("/api/v1/nodos/", {"flujo": f["id"], "tipo": tipo, "texto": t, "x": 0, "y": 0}, format="json").data  # noqa: E731
    d, a, b = mk("¿Cumple?", "decision"), mk("Aceptar", "paso"), mk("Rechazar", "paso")
    c1 = ed.post("/api/v1/conexiones/", {"flujo": f["id"], "origen": d["id"], "destino": a["id"]}, format="json").data
    c2 = ed.post("/api/v1/conexiones/", {"flujo": f["id"], "origen": d["id"], "destino": b["id"]}, format="json").data
    assert (c1["etiqueta"], c2["etiqueta"]) == ("Sí", "No")
    r = ed.patch(f"/api/v1/conexiones/{c2['id']}/", {"tipo": "retrabajo", "forma": "recta", "etiqueta": "No cumple"}, format="json").data
    assert (r["tipo"], r["forma"], r["etiqueta"]) == ("retrabajo", "recta", "No cumple")
    assert ed.patch(f"/api/v1/conexiones/{c2['id']}/", {"tipo": "rara"}, format="json").status_code == 400


def test_video_de_evidencia(users, client_for):
    from django.core.files.uploadedfile import SimpleUploadedFile

    ed = client_for(users["editor"])
    f = ed.post("/api/v1/flujos/", {"nombre": "Video"}, format="json").data
    n = ed.post("/api/v1/nodos/", {"flujo": f["id"], "tipo": "kaizen", "texto": "Idea", "x": 0, "y": 0}, format="json").data
    mp4 = b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 5000
    falso = SimpleUploadedFile("x.mp4", b"<html>no soy video</html>", content_type="video/mp4")
    assert ed.post(f"/api/v1/nodos/{n['id']}/video/", {"video": falso}, format="multipart").status_code == 400
    r = ed.post(f"/api/v1/nodos/{n['id']}/video/", {"video": SimpleUploadedFile("v.mp4", mp4, content_type="video/mp4")}, format="multipart")
    assert r.status_code == 201 and r.data[0]["tipo"] == "video"
    assert ed.post(f"/api/v1/nodos/{n['id']}/video/", {"video": SimpleUploadedFile("v.mp4", mp4)}, format="multipart").status_code == 400  # solo uno
    url = r.data[0]["url"]
    parcial = ed.get(url, HTTP_RANGE="bytes=0-99")
    assert parcial.status_code == 206 and parcial["Content-Range"] == f"bytes 0-99/{len(mp4)}" and len(parcial.content) == 100
    assert client_for().get(url).status_code in (401, 403)


def test_reordenar_y_encarrilar(users, client_for):
    from apps.lienzo import analisis
    from apps.lienzo.models import Conexion, Flujo, Nodo

    ed = client_for(users["editor"])
    f = ed.post("/api/v1/flujos/", {"nombre": "Orden", "unidad_tiempo": "min"}, format="json").data
    c1 = ed.post("/api/v1/carriles/", {"flujo": f["id"], "nombre": "A"}, format="json").data
    c2 = ed.post("/api/v1/carriles/", {"flujo": f["id"], "nombre": "B"}, format="json").data
    url = f"/api/v1/flujos/{f['id']}/recorrido/"
    ini = ed.post(url, {"carril": c1["id"], "texto": "Inicio", "tipo": "inicio", "primero": True}, format="json").data
    a = ed.post(url, {"carril": c1["id"], "texto": "A", "tipo": "paso", "anterior": ini["id"]}, format="json").data
    b = ed.post(url, {"carril": c1["id"], "texto": "B", "tipo": "paso", "anterior": a["id"]}, format="json").data
    c = ed.post(url, {"carril": c1["id"], "texto": "C", "tipo": "paso", "anterior": b["id"]}, format="json").data
    # mover C después de Inicio y a otro carril: Inicio → C → A → B
    r = ed.post(f"/api/v1/nodos/{c['id']}/reordenar/", {"despues_de": ini["id"], "carril": c2["id"]}, format="json")
    assert r.status_code == 200
    flujo = Flujo.objects.get(pk=f["id"])
    num = analisis.numerar(list(flujo.nodos.all()), list(flujo.conexiones.all()))
    orden = sorted(Nodo.objects.filter(flujo=flujo), key=lambda n: num[n.id])
    assert [n.texto for n in orden] == ["Inicio", "C", "A", "B"]
    assert Nodo.objects.get(pk=c["id"]).carril_id == c2["id"] and Conexion.objects.filter(flujo=flujo).count() == 3
    # una pieza fuera de carril regresa sola a su celda
    Nodo.objects.filter(pk=a["id"]).update(y=Nodo.objects.get(pk=a["id"]).y + 115, x=Nodo.objects.get(pk=a["id"]).x + 37)
    assert ed.post(f"/api/v1/flujos/{f['id']}/encarrilar/").data["movidos"] >= 1
    n = Nodo.objects.get(pk=a["id"]); carril = n.carril
    w, h = analisis.medida(n.tipo)
    assert carril.y <= n.y and n.y + h <= carril.y + carril.alto
    assert ed.post(f"/api/v1/flujos/{f['id']}/encarrilar/").data["movidos"] == 0  # ya está bien


def test_mover_carril(users, client_for):
    from apps.lienzo.models import Carril, Nodo

    ed = client_for(users["editor"])
    f = ed.post("/api/v1/flujos/", {"nombre": "Carriles"}, format="json").data
    a = ed.post("/api/v1/carriles/", {"flujo": f["id"], "nombre": "A"}, format="json").data
    b = ed.post("/api/v1/carriles/", {"flujo": f["id"], "nombre": "B"}, format="json").data
    url = f"/api/v1/flujos/{f['id']}/recorrido/"
    pa = ed.post(url, {"carril": a["id"], "texto": "En A", "tipo": "paso", "primero": True}, format="json").data
    pb = ed.post(url, {"carril": b["id"], "texto": "En B", "tipo": "paso"}, format="json").data
    assert ed.post(f"/api/v1/carriles/{a['id']}/mover/", {"direccion": -1}, format="json").status_code == 400  # ya arriba
    r = ed.post(f"/api/v1/carriles/{b['id']}/mover/", {"direccion": -1}, format="json")
    assert r.status_code == 200 and [x["nombre"] for x in r.data] == ["B", "A"]
    cb, ca = Carril.objects.get(pk=b["id"]), Carril.objects.get(pk=a["id"])
    nb, na = Nodo.objects.get(pk=pb["id"]), Nodo.objects.get(pk=pa["id"])
    assert cb.y < ca.y and cb.y <= nb.y < cb.y + cb.alto and ca.y <= na.y < ca.y + ca.alto  # los pasos se fueron con su carril


def test_nota_documento_pdf(users, client_for):
    from django.core.files.uploadedfile import SimpleUploadedFile

    ed = client_for(users["editor"])
    f = ed.post("/api/v1/flujos/", {"nombre": "Docs"}, format="json").data
    d = ed.post("/api/v1/nodos/", {"flujo": f["id"], "tipo": "documento", "texto": "Formato F-01", "x": 0, "y": 0}, format="json").data
    assert ed.post(f"/api/v1/nodos/{d['id']}/archivo/", {"archivo": SimpleUploadedFile("x.pdf", b"<html>")}, format="multipart").status_code == 400
    r = ed.post(f"/api/v1/nodos/{d['id']}/archivo/", {"archivo": SimpleUploadedFile("f.pdf", b"%PDF-1.4 hola")}, format="multipart")
    assert r.status_code == 201 and ed.get(r.data["archivo_url"]).status_code == 200
    assert client_for().get(r.data["archivo_url"]).status_code in (401, 403)
    assert ed.delete(f"/api/v1/nodos/{d['id']}/archivo/").status_code == 204


def test_nota_movida_no_regresa_pero_no_sale_del_carril(users, client_for):
    from apps.lienzo import analisis
    from apps.lienzo.models import Flujo, Nodo
    ed = client_for(users["editor"])
    f = ed.post("/api/v1/flujos/plantillas/", {"clave": "compras"}, format="json").data
    d = ed.get(f"/api/v1/flujos/{f['id']}/").data
    paso = next(n for n in d["nodos"] if n["tipo"] == "paso")
    nota = ed.post("/api/v1/nodos/", {"flujo": f["id"], "tipo": "documento", "texto": "Formato F-01", "sobre": paso["id"],
                                      "x": paso["x"] + 150, "y": paso["y"] + 20, "carril": paso["carril"]}, format="json").data
    flujo = Flujo.objects.get(pk=f["id"])
    analisis.encarrilar(flujo)
    n = Nodo.objects.get(pk=nota["id"])
    assert (n.x, n.y) == (paso["x"] + 150, paso["y"] + 20)  # se queda donde la dejaron
    Nodo.objects.filter(pk=n.pk).update(y=-5000)  # fuera de todo carril
    analisis.encarrilar(flujo)
    c = flujo.carriles.get(pk=paso["carril"])
    assert c.y <= Nodo.objects.get(pk=n.pk).y <= c.y + c.alto  # vuelve dentro del carril de su paso
    r = ed.patch(f"/api/v1/nodos/{paso['id']}/", {"it_dx": 40, "it_dy": 10}, format="json")
    assert r.status_code == 200 and r.data["it_dx"] == 40
