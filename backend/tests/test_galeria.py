"""Galería de la comunidad: se publica una copia anonimizada; otras empresas la ven y la duplican; quien la publicó la retira."""
import pytest

from apps.lienzo.models import Flujo, Publicacion
from apps.orgs.models import Organization

from .conftest import make_user

pytestmark = pytest.mark.django_db


def _flujo_con_datos(cliente, users):
    f = cliente.post("/api/v1/flujos/plantillas/", {"clave": "compras"}, format="json").data
    users["admin"].first_name, users["admin"].last_name = "Rigoberta", "Menchaca"
    users["admin"].save()
    cliente.patch(f"/api/v1/flujos/{f['id']}/", {"descripcion": "Compras de Empresa A. Dudas con Rigoberta Menchaca al 55 1234 5678 o rigo@empresa-a.test",
                                                  "alcance": "Desde la requisición (lote 2026-12-14) hasta el pago"}, format="json")
    d = cliente.get(f"/api/v1/flujos/{f['id']}/").data
    paso = next(n for n in d["nodos"] if n["tipo"] == "paso")
    cliente.patch(f"/api/v1/nodos/{paso['id']}/", {"responsable": "Rigoberta", "detalle": "Avisar a rigo@empresa-a.test"}, format="json")
    cliente.post("/api/v1/nodos/", {"flujo": f["id"], "tipo": "problema", "texto": "Proveedor X entrega tarde", "sobre": paso["id"], "x": 0, "y": 0}, format="json")
    return f


def test_publicar_anonimizado_ver_duplicar_y_retirar(users, client_for):
    adm, ed = client_for(users["admin"]), client_for(users["editor"])
    f = _flujo_con_datos(adm, users)
    assert ed.post(f"/api/v1/flujos/{f['id']}/galeria/vista-previa/").status_code == 403  # el editor no publica
    vp = adm.post(f"/api/v1/flujos/{f['id']}/galeria/vista-previa/").data
    texto = str(vp["contenido"])
    assert "Rigoberta" not in texto and "Menchaca" not in texto and "rigo@" not in texto and "1234 5678" not in texto
    assert "Empresa A" not in texto and "2026-12-14" in texto  # una fecha no es teléfono
    assert "Proveedor X" not in texto and vp["quitado"]["findings"] >= 1
    assert {"[PERSONA]", "[CORREO]", "[TELÉFONO]", "[EMPRESA]"} <= set(vp["reemplazos"])
    r = adm.post("/api/v1/galeria/", {"flujo": f["id"], "titulo": "Compras de Empresa A", "industria": "Manufactura", "mostrar_autor": False}, format="json")
    assert r.status_code == 201 and r.data["titulo"] == "Compras de [EMPRESA]" and r.data["autor"] == ""
    pid = r.data["id"]

    otra = Organization.objects.create(name="Otra SA", slug="otra")
    ajeno = client_for(make_user("ajeno@x.test", "editor", otra))
    lista = ajeno.get("/api/v1/galeria/").data
    assert [x["id"] for x in lista] == [pid] and lista[0]["mia"] is False
    assert ajeno.get(f"/api/v1/galeria/{pid}/").data["contenido"]["nodos"]
    nuevo = ajeno.post(f"/api/v1/galeria/{pid}/duplicar/")
    assert nuevo.status_code == 201
    copia = Flujo.all_objects.get(pk=nuevo.data["id"])
    assert copia.organization == otra and copia.nodos.filter(tipo="problema").count() == 0 and copia.nodos.count() > 3
    assert copia.conexiones.count() > 2 and Publicacion.objects.get(pk=pid).duplicados == 1
    assert ajeno.delete(f"/api/v1/galeria/{pid}/").status_code == 403  # no es suya
    assert adm.delete(f"/api/v1/galeria/{pid}/").status_code == 204
    assert ajeno.get("/api/v1/galeria/").data == []


def test_un_agente_no_publica(users, client_for):
    from rest_framework.test import APIClient

    from apps.orgs.models import TokenPersonal
    adm = client_for(users["admin"])
    f = adm.post("/api/v1/flujos/plantillas/", {"clave": "compras"}, format="json").data
    c = APIClient()
    c.credentials(HTTP_AUTHORIZATION=f"Bearer {TokenPersonal.emitir(users['admin'], 'x')[1]}")
    assert c.post("/api/v1/galeria/", {"flujo": f["id"], "titulo": "x"}, format="json").status_code == 403
