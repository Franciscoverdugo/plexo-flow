"""Reporte desde el piso: QR por paso, Problema o Mejora en 3 toques, fotos, rol «Solo reporta» y avisos."""
import io

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image

from apps.lienzo.models import Aviso, Nodo, ReporteFoto

from .conftest import make_user

pytestmark = pytest.mark.django_db


def _foto(nombre="f.jpg", color="red"):
    buf = io.BytesIO()
    img = Image.new("RGB", (2400, 1200), color)
    img.save(buf, "JPEG")
    return SimpleUploadedFile(nombre, buf.getvalue(), content_type="image/jpeg")


def _paso(cliente):
    f = cliente.post("/api/v1/flujos/plantillas/", {"clave": "compras"}, format="json").data
    f = cliente.get(f"/api/v1/flujos/{f['id']}/").data
    paso = next(n for n in f["nodos"] if n["tipo"] == "paso")
    return f, paso


def test_problema_desde_el_piso(users, client_for):
    ed = client_for(users["editor"])
    f, paso = _paso(ed)
    rep = make_user("operador", "reporta")
    op = client_for(rep)

    info = op.get(f"/api/v1/reportes/paso/{paso['id']}/")
    assert info.status_code == 200 and info.data["texto"] == paso["texto"] and info.data["numero"] >= 1
    assert info.data["flujo"]["nombre"] == f["nombre"]

    # el rol «Solo reporta» no ve flujos, ni la lista de problemas, ni puede editar
    assert op.get("/api/v1/flujos/").status_code == 403
    assert op.get("/api/v1/problemas/").status_code == 403
    assert op.patch(f"/api/v1/nodos/{paso['id']}/", {"texto": "x"}, format="json").status_code == 403

    # faltan datos
    assert op.post("/api/v1/reportes/", {"paso": paso["id"], "tipo": "problema"}, format="multipart").status_code == 400
    r = op.post("/api/v1/reportes/", {"paso": paso["id"], "tipo": "problema", "categoria": "paro", "severidad": "alta",
                                      "texto": "Sierra sin filo", "fotos": [_foto(), _foto("b.jpg", "blue")]}, format="multipart")
    assert r.status_code == 201, r.data
    assert r.data["folio"].startswith("REG-PA-") and r.data["nivel"] == "alta" and r.data["origen"] == "piso"
    assert len(r.data["fotos"]) == 2 and r.data["paso"]["id"] == paso["id"]
    n = Nodo.objects.get(pk=r.data["id"])
    assert n.tipo == "problema" and str(n.sobre_id) == paso["id"] and n.severidad == 5 and n.reportado_por == rep and n.categoria == "paro"
    foto = ReporteFoto.objects.filter(nodo=n).first()
    with foto.imagen.open("rb") as fh:
        im = Image.open(fh)
        assert im.format == "JPEG" and max(im.size) <= 1600  # re-codificada y reducida

    # aparece en el lienzo (sobre el paso) y en «Mis reportes»
    nodos = ed.get(f"/api/v1/flujos/{f['id']}/").data["nodos"]
    assert any(x["id"] == r.data["id"] and x["fotos"] and x["reportado_por_nombre"] == "operador" for x in nodos)
    assert [x["folio"] for x in op.get("/api/v1/reportes/mios/").data] == [r.data["folio"]]

    # las fotos solo se sirven a usuarios con sesión
    url = r.data["fotos"][0]["url"]
    assert ed.get(url).status_code == 200
    assert client_for().get(url).status_code in (401, 403)

    # avisos a dueños de proceso y administradores (no al que reportó)
    avisados = set(Aviso.all_objects.filter(nodo=n).values_list("usuario__username", flat=True))
    assert avisados >= {"admin", "owner"} and "operador" not in avisados
    a = client_for(users["owner"]).get("/api/v1/avisos/").data
    assert a["sin_leer"] == 1 and "Sierra sin filo" in a["avisos"][0]["texto"]
    client_for(users["owner"]).post("/api/v1/avisos/", {"todos": True}, format="json")
    assert client_for(users["owner"]).get("/api/v1/avisos/").data["sin_leer"] == 0


def test_mejora_y_limites(users, client_for):
    ed = client_for(users["editor"])
    _, paso = _paso(ed)
    v = client_for(users["viewer"])  # cualquier miembro puede reportar
    assert v.post("/api/v1/reportes/", {"paso": paso["id"], "tipo": "mejora"}, format="multipart").status_code == 400  # sin idea
    m = v.post("/api/v1/reportes/", {"paso": paso["id"], "tipo": "mejora", "texto": "Plantilla de acrílico", "beneficio": "tiempo"},
               format="multipart")
    assert m.status_code == 201 and m.data["folio"].startswith("KZ-") and m.data["tipo"] == "mejora"
    assert Nodo.objects.get(pk=m.data["id"]).tipo == "kaizen"

    demasiadas = [_foto(f"{i}.jpg") for i in range(4)]
    r = v.post("/api/v1/reportes/", {"paso": paso["id"], "tipo": "problema", "categoria": "defecto", "severidad": "baja",
                                     "fotos": demasiadas}, format="multipart")
    assert r.status_code == 400
    falsa = SimpleUploadedFile("x.jpg", b"<svg onload=alert(1)>", content_type="image/jpeg")
    r = v.post("/api/v1/reportes/", {"paso": paso["id"], "tipo": "problema", "categoria": "defecto", "severidad": "baja",
                                     "fotos": [falsa]}, format="multipart")
    assert r.status_code == 400

    # QR del paso (SVG) para la hoja de proceso
    q = ed.get(f"/api/v1/reportes/qr/{paso['id']}.svg")
    assert q.status_code == 200 and q["Content-Type"] == "image/svg+xml" and b"<svg" in q.content


def test_otra_empresa_no_ve_el_paso(users, client_for):
    from apps.orgs.models import Organization

    _, paso = _paso(client_for(users["editor"]))
    otra = Organization.objects.create(slug="empresa-b", name="Empresa B")
    ajeno = client_for(make_user("ajeno", "reporta", org=otra))
    assert ajeno.get(f"/api/v1/reportes/paso/{paso['id']}/").status_code == 404
    assert ajeno.post("/api/v1/reportes/", {"paso": paso["id"], "tipo": "mejora", "texto": "x"}, format="multipart").status_code == 404
