"""Exportar el procedimiento a Word, con el diagrama que manda el navegador."""
import io

import pytest
from PIL import Image

from .conftest import make_user

pytestmark = pytest.mark.django_db


def _png():
    b = io.BytesIO()
    Image.new("RGB", (800, 400), "white").save(b, "PNG")
    b.seek(0)
    b.name = "d.png"
    return b


def test_word_del_procedimiento(users, client_for):
    from docx import Document

    ed = client_for(users["editor"])
    f = ed.post("/api/v1/flujos/plantillas/", {"clave": "compras"}, format="json").data
    ed.patch(f"/api/v1/flujos/{f['id']}/", {"codigo": "PRO-COM-009", "alcance": "Desde la requisición hasta el pago"}, format="json")
    r = client_for(users["viewer"]).post(f"/api/v1/flujos/{f['id']}/word/", {"diagrama": _png()}, format="multipart")
    assert r.status_code == 200 and r["Content-Disposition"].endswith('PRO-COM-009.docx"')
    d = Document(io.BytesIO(r.content))
    texto = "\n".join(p.text for p in d.paragraphs)
    assert "BORRADOR" in texto and "Desde la requisición" in texto and "Descripción de actividades" in texto
    assert len(d.inline_shapes) == 1  # el diagrama
    filas = d.tables[3].rows  # encabezado, firmas, SIPOC, actividades
    assert len(filas) > 3 and filas[1].cells[0].text == "02"


def test_word_no_acepta_otra_cosa_como_diagrama_ni_de_otra_empresa(users, client_for):
    from apps.orgs.models import Organization

    ed = client_for(users["editor"])
    f = ed.post("/api/v1/flujos/", {"nombre": "X"}, format="json").data
    falso = io.BytesIO(b"<svg onload=alert(1)>")
    falso.name = "d.png"
    r = ed.post(f"/api/v1/flujos/{f['id']}/word/", {"diagrama": falso}, format="multipart")
    assert r.status_code == 200  # se exporta sin diagrama
    ajeno = client_for(make_user("ajeno2", "admin", Organization.objects.create(name="O", slug="o")))
    assert ajeno.post(f"/api/v1/flujos/{f['id']}/word/").status_code == 404


def test_word_en_ingles(users, client_for):
    from docx import Document

    ed = client_for(users["editor"])
    f = ed.post("/api/v1/flujos/plantillas/", {"clave": "compras"}, format="json").data
    ed.patch("/api/v1/auth/idioma/", {"idioma": "en"}, format="json")
    d = Document(io.BytesIO(ed.post(f"/api/v1/flujos/{f['id']}/word/").content))
    texto = "\n".join(p.text for p in d.paragraphs)
    assert "UNCONTROLLED COPY" in texto and "Activity description" in texto and "Revision history" in texto
