"""
Separación entre empresas: nada de una empresa se ve, se abre, se edita ni se puede referenciar desde otra.

La empresa A crea datos de cada tipo. La empresa B (con su propio administrador) intenta listarlos, abrirlos,
cambiarlos, apuntar a ellos y verlos en tableros, usuarios, bitácora y archivos.
También cubre el caso "consulta congelada": la primera petición del programa la hace B y luego A,
para detectar filtros que se queden fijos con la empresa de la primera petición.
"""
from io import BytesIO

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image

from apps.orgs.models import Organization

from .conftest import make_user

pytestmark = pytest.mark.django_db

RUTAS = ["processes", "revisions", "process-links", "failures", "proposals", "failure-modes", "pfmea", "documents", "kaizens",
         "actions", "ci-targets", "indicators", "pdca-actions", "datasources", "metrics", "metric-points", "audit", "users",
         "directory"]


def ids(resp):
    data = resp.data
    if isinstance(data, dict) and "results" in data:
        data = data["results"]
    return {d["id"] for d in data} if isinstance(data, list) else set()


@pytest.fixture
def dos_empresas(client_for, tmp_path, settings):
    settings.MEDIA_ROOT = tmp_path
    b_org = Organization.objects.create(name="Empresa B", slug="empresa-b")
    b = client_for(make_user("b_admin", "admin", org=b_org))
    # B hace la PRIMERA petición del programa a cada ruta (detecta consultas congeladas con su empresa)
    for r in RUTAS:
        b.get(f"/api/v1/{r}/")

    a_admin = make_user("a_admin", "admin")  # Empresa A (la de conftest)
    a = client_for(a_admin)
    p = a.post("/api/v1/processes/", {"name": "Secreto de A", "category": "core"}, format="json").data
    p2 = a.post("/api/v1/processes/", {"name": "Otro de A", "category": "core"}, format="json").data
    datos = {"process": p, "user": a_admin}
    datos["link"] = a.post("/api/v1/process-links/", {"supplier": p["id"], "customer": p2["id"], "item": "x"}, format="json").data
    datos["mode"] = a.post("/api/v1/failure-modes/", {"process": p["id"], "name": "Modo A"}, format="json").data
    datos["failure"] = a.post("/api/v1/failures/", {"process": p["id"], "node_id": "n1", "description": "falla A",
                                                    "mode": datos["mode"]["id"]}, format="json").data
    buf = BytesIO()
    Image.new("RGB", (8, 8), "red").save(buf, "JPEG")
    foto = a.post(f"/api/v1/failures/{datos['failure']['id']}/photos/",
                  {"image": SimpleUploadedFile("e.jpg", buf.getvalue(), content_type="image/jpeg")}, format="multipart")
    datos["photo_url"] = foto.data[0]["url"]
    datos["pfmea"] = a.post("/api/v1/pfmea/", {"process": p["id"], "mode": datos["mode"]["id"], "severity": 5, "occurrence": 5,
                                               "detection": 5}, format="json").data
    datos["proposal"] = a.post("/api/v1/proposals/", {"process": p["id"], "node_id": "n1", "text": "idea A"}, format="json").data
    datos["kaizen"] = a.post("/api/v1/kaizens/", {"process": p["id"], "title": "Kaizen A"}, format="json").data
    datos["action"] = a.post("/api/v1/actions/", {"kaizen": datos["kaizen"]["id"], "description": "acción A"}, format="json").data
    datos["target"] = a.post("/api/v1/ci-targets/", {"year": 2026, "savings_target": "1000"}, format="json").data
    datos["doc"] = a.post("/api/v1/documents/", {"process": p["id"], "title": "SOP A", "doc_type": "SOP"}, format="json").data
    datos["metric"] = a.post("/api/v1/metrics/", {"process": p["id"], "name": "Métrica A", "direction": "lower"}, format="json").data
    datos["point"] = a.post("/api/v1/metric-points/", {"metric": datos["metric"]["id"], "date": "2026-01-05", "value": 3},
                            format="json").data
    datos["indicator"] = a.post("/api/v1/indicators/", {"process": p["id"], "name": "Indicador A", "direction": "down"},
                                format="json").data
    datos["pdca"] = a.post("/api/v1/pdca-actions/", {"indicator": datos["indicator"]["id"], "year": 2026, "month": 1,
                                                     "problem": "p"}, format="json").data
    for k, v in datos.items():
        if isinstance(v, dict):
            assert "id" in v, (k, v)
    return a, b, datos


def test_b_no_lista_nada_de_a(dos_empresas):
    a, b, d = dos_empresas
    for r in RUTAS:
        visto_a, visto_b = ids(a.get(f"/api/v1/{r}/")), ids(b.get(f"/api/v1/{r}/"))
        assert not (visto_a & visto_b) or r in ("users", "directory") and visto_a & visto_b == set(), (r, visto_a & visto_b)
    nombres_b = {u["username"] for u in b.get("/api/v1/users/").data}
    assert "a_admin" not in nombres_b and "b_admin" in nombres_b
    assert d["process"]["id"] not in ids(b.get("/api/v1/processes/"))


@pytest.mark.parametrize("ruta,clave", [("processes", "process"), ("failures", "failure"), ("failure-modes", "mode"),
                                        ("pfmea", "pfmea"), ("proposals", "proposal"), ("kaizens", "kaizen"),
                                        ("actions", "action"), ("ci-targets", "target"), ("documents", "doc"),
                                        ("metrics", "metric"), ("metric-points", "point"), ("indicators", "indicator"),
                                        ("pdca-actions", "pdca"), ("process-links", "link")])
def test_b_no_abre_ni_cambia_ni_borra(dos_empresas, ruta, clave):
    a, b, d = dos_empresas
    pk = d[clave]["id"]
    assert b.get(f"/api/v1/{ruta}/{pk}/").status_code == 404
    assert b.patch(f"/api/v1/{ruta}/{pk}/", {"name": "hackeado", "title": "hackeado"}, format="json").status_code in (404, 405)
    assert b.delete(f"/api/v1/{ruta}/{pk}/").status_code in (404, 405)
    assert a.get(f"/api/v1/{ruta}/{pk}/").status_code == 200  # A lo sigue viendo


def test_b_no_puede_apuntar_a_registros_de_a(dos_empresas):
    a, b, d = dos_empresas
    pid = d["process"]["id"]
    intentos = [("failures", {"process": pid, "node_id": "n1", "description": "x"}),
                ("kaizens", {"process": pid, "title": "x"}),
                ("documents", {"process": pid, "title": "x", "doc_type": "SOP"}),
                ("metrics", {"process": pid, "name": "x"}),
                ("indicators", {"process": pid, "name": "x"}),
                ("actions", {"kaizen": d["kaizen"]["id"], "description": "x"}),
                ("metric-points", {"metric": d["metric"]["id"], "date": "2026-01-06", "value": 1}),
                ("pdca-actions", {"indicator": d["indicator"]["id"], "year": 2026, "month": 2, "problem": "x"})]
    for ruta, cuerpo in intentos:
        r = b.post(f"/api/v1/{ruta}/", cuerpo, format="json")
        assert r.status_code in (400, 403, 404), (ruta, r.status_code, r.data)
    # un proceso de B tampoco puede tener como padre uno de A
    r = b.post("/api/v1/processes/", {"name": "hijo", "category": "core", "parent": pid}, format="json")
    assert r.status_code == 400


def test_tableros_bitacora_y_archivos(dos_empresas):
    a, b, d = dos_empresas
    assert b.get(d["photo_url"]).status_code == 404
    assert a.get(d["photo_url"]).status_code == 200
    texto_b = str(b.get("/api/v1/dashboard/").data) + str(b.get("/api/v1/dashboard/improvement/").data) + \
        str(b.get("/api/v1/control/scorecard/").data)
    for secreto in ("Secreto de A", "Kaizen A", "Indicador A", "Métrica A"):
        assert secreto not in texto_b
    b.post("/api/v1/processes/", {"name": "Algo de B", "category": "core"}, format="json")
    bit = b.get("/api/v1/audit/").data
    bit = bit["results"] if isinstance(bit, dict) else bit
    assert bit and all(e.get("username") == "b_admin" for e in bit)


def test_codigos_y_metas_son_por_empresa(dos_empresas):
    a, b, d = dos_empresas
    pb = b.post("/api/v1/processes/", {"name": "Proceso B", "category": "core"}, format="json").data
    assert pb["code"] == "PRC-0001"  # B empieza su propia numeración aunque A ya tenga PRC-0001
    assert b.post("/api/v1/ci-targets/", {"year": 2026, "savings_target": "5"}, format="json").status_code == 201


def test_sin_empresa_no_ve_nada(client_for):
    from django.contrib.auth import get_user_model

    suelto = get_user_model().objects.create_user("suelto", password="a-long-enough-test-password")
    c = client_for(suelto)
    assert c.get("/api/v1/processes/").status_code in (200, 403)
    assert ids(c.get("/api/v1/processes/")) == set()
    assert c.post("/api/v1/processes/", {"name": "x", "category": "core"}, format="json").status_code == 403


def test_ejemplo_planta_textil_queda_en_su_empresa(users, client_for):
    from django.core.management import call_command

    from apps.processes.models import Process

    call_command("seed_demo", "--owner", "admin", "--empresa", "Planta textil (ejemplo)")
    textil = Organization.objects.get(name="Planta textil (ejemplo)")
    assert Process.all_objects.filter(organization=textil).count() == 9
    assert Process.all_objects.filter(organization__isnull=True).count() == 0
    # el admin de la Empresa A no ve el ejemplo mientras trabaja en A
    assert "Tejido" not in str(client_for(users["admin"]).get("/api/v1/processes/").data)
