"""Control de documentos del flujo (ISO 9001 7.5): revisión congelada, revisar y aprobar con firma, vigente y reemplazada."""
import pytest

from apps.lienzo.models import FlujoRevision
from apps.orgs.models import Membership

from .conftest import PWD

pytestmark = pytest.mark.django_db


def _flujo(cliente):
    f = cliente.post("/api/v1/flujos/plantillas/", {"clave": "compras"}, format="json").data
    cliente.patch(f"/api/v1/flujos/{f['id']}/", {"codigo": "pro-com-001", "dueno": "Jefe de compras", "entradas": "Requisición"}, format="json")
    return f


def test_ciclo_de_revision(users, client_for):
    from apps.accounts.models import Profile

    ed, viewer = client_for(users["editor"]), client_for(users["viewer"])
    dueno = client_for(users["owner"])  # dueño de proceso sin cinta: ya no aprueba
    Membership.objects.filter(user=users["owner"]).update(belt="black")  # el Black Belt aprueba
    owner = client_for(users["owner"])
    f = _flujo(ed)
    assert ed.get(f"/api/v1/flujos/{f['id']}/").data["codigo_efectivo"] == "PRO-COM-001"

    assert ed.post(f"/api/v1/flujos/{f['id']}/revisiones/", {}, format="json").status_code == 400  # falta qué cambió
    assert viewer.post(f"/api/v1/flujos/{f['id']}/revisiones/", {"descripcion_cambio": "x"}, format="json").status_code == 403
    r = ed.post(f"/api/v1/flujos/{f['id']}/revisiones/", {"descripcion_cambio": "Emisión inicial"}, format="json")
    assert r.status_code == 201 and r.data["numero"] == 1 and r.data["estado"] == "en_revision"
    rid = r.data["id"]
    assert ed.post(f"/api/v1/flujos/{f['id']}/revisiones/", {"descripcion_cambio": "otra"}, format="json").status_code == 400  # una a la vez

    # cambios posteriores al flujo no alteran la copia congelada
    ed.patch(f"/api/v1/flujos/{f['id']}/", {"nombre": "Compras (cambiado)"}, format="json")
    assert ed.get(f"/api/v1/flujo-revisiones/{rid}/").data["contenido"]["flujo"]["nombre"] == "Compras"

    assert owner.post(f"/api/v1/flujo-revisiones/{rid}/aprobar/", {"password": PWD}, format="json").status_code == 400  # sin revisar
    assert ed.post(f"/api/v1/flujo-revisiones/{rid}/revisar/", {"password": "mala"}, format="json").status_code == 400  # firma inválida
    assert ed.post(f"/api/v1/flujo-revisiones/{rid}/revisar/", {"password": PWD, "comentario": "OK"}, format="json").status_code == 200
    assert ed.post(f"/api/v1/flujo-revisiones/{rid}/aprobar/", {"password": PWD}, format="json").status_code == 403  # editor no aprueba
    a = owner.post(f"/api/v1/flujo-revisiones/{rid}/aprobar/", {"password": PWD}, format="json")
    assert a.status_code == 200 and a.data["estado"] == "aprobada" and len(a.data["huella"]) == 64
    assert a.data["vigente_desde"] and a.data["proxima_revision"] > a.data["vigente_desde"]
    assert ed.get(f"/api/v1/flujos/{f['id']}/").data["revision_vigente"]["numero"] == 1

    r2 = ed.post(f"/api/v1/flujos/{f['id']}/revisiones/", {"descripcion_cambio": "Nuevo nombre"}, format="json").data
    ed.post(f"/api/v1/flujo-revisiones/{r2['id']}/revisar/", {"password": PWD}, format="json")
    owner.post(f"/api/v1/flujo-revisiones/{r2['id']}/aprobar/", {"password": PWD}, format="json")
    estados = {x["numero"]: x["estado"] for x in ed.get(f"/api/v1/flujos/{f['id']}/revisiones/").data}
    assert estados == {1: "reemplazada", 2: "aprobada"}
    assert FlujoRevision.objects.filter(flujo_id=f["id"], estado="aprobada").count() == 1


def test_rechazo_y_codigo_unico(users, client_for):
    ed, owner = client_for(users["editor"]), client_for(users["owner"])
    f = _flujo(ed)
    otro = ed.post("/api/v1/flujos/", {"nombre": "Otro"}, format="json").data
    assert ed.patch(f"/api/v1/flujos/{otro['id']}/", {"codigo": "PRO-COM-001"}, format="json").status_code == 400
    rid = ed.post(f"/api/v1/flujos/{f['id']}/revisiones/", {"descripcion_cambio": "x"}, format="json").data["id"]
    assert owner.post(f"/api/v1/flujo-revisiones/{rid}/rechazar/", {}, format="json").status_code == 400  # sin motivo
    assert owner.post(f"/api/v1/flujo-revisiones/{rid}/rechazar/", {"comentario": "Faltan tiempos"}, format="json").data["estado"] == "rechazada"
    assert ed.post(f"/api/v1/flujos/{f['id']}/revisiones/", {"descripcion_cambio": "y"}, format="json").data["numero"] == 2


def test_revisiones_no_cruzan_empresas(users, client_for):
    from apps.orgs.models import Organization

    from .conftest import make_user
    ed = client_for(users["editor"])
    f = _flujo(ed)
    rid = ed.post(f"/api/v1/flujos/{f['id']}/revisiones/", {"descripcion_cambio": "x"}, format="json").data["id"]
    ajeno = client_for(make_user("ajeno", "admin", Organization.crear("Otra empresa")))
    assert ajeno.get(f"/api/v1/flujo-revisiones/{rid}/").status_code == 404
    assert ajeno.get("/api/v1/flujo-revisiones/").data in ([], {"count": 0, "next": None, "previous": None, "results": []}) or \
        len(ajeno.get("/api/v1/flujo-revisiones/").data.get("results", [])) == 0
    assert ajeno.post(f"/api/v1/flujo-revisiones/{rid}/rechazar/", {"comentario": "x"}, format="json").status_code == 404


def test_aprueba_black_belt_y_cambios(users, client_for):
    from apps.accounts.models import Profile

    ed = client_for(users["editor"])
    f = _flujo(ed)
    rid = ed.post(f"/api/v1/flujos/{f['id']}/revisiones/", {"descripcion_cambio": "Emisión inicial"}, format="json").data["id"]
    ed.post(f"/api/v1/flujo-revisiones/{rid}/revisar/", {"password": PWD}, format="json")
    assert client_for(users["owner"]).post(f"/api/v1/flujo-revisiones/{rid}/aprobar/", {"password": PWD}, format="json").status_code == 403
    Membership.objects.filter(user=users["editor"]).update(belt="black")
    assert ed.post(f"/api/v1/flujo-revisiones/{rid}/aprobar/", {"password": PWD}, format="json").data["estado"] == "aprobada"
    # sin cambios en el diagrama: nada que publicar; un finding no cuenta como cambio y queda ligado a la Rev. 1
    c = ed.get(f"/api/v1/flujos/{f['id']}/cambios/").data
    assert c["vigente"] == 1 and c["total"] == 0
    paso = next(n for n in ed.get(f"/api/v1/flujos/{f['id']}/").data["nodos"] if n["tipo"] == "paso")
    fnd = ed.post("/api/v1/nodos/", {"flujo": f["id"], "tipo": "problema", "texto": "x", "sobre": paso["id"], "x": 0, "y": 0}, format="json").data
    assert fnd["revision_reportada"] == 1 and ed.get(f"/api/v1/flujos/{f['id']}/cambios/").data["total"] == 0
    ed.patch(f"/api/v1/nodos/{paso['id']}/", {"texto": "Paso renombrado", "valor": "va"}, format="json")
    c = ed.get(f"/api/v1/flujos/{f['id']}/cambios/").data
    assert c["total"] == 1 and "Paso renombrado" in c["cambios"][0]["texto"] and "VA" in c["cambios"][0]["texto"]
    r2 = ed.post(f"/api/v1/flujos/{f['id']}/revisiones/", {"descripcion_cambio": "Renombrar"}, format="json").data
    cr = ed.get(f"/api/v1/flujo-revisiones/{r2['id']}/cambios/").data
    assert cr["anterior"] == 1 and cr["total"] == 1
