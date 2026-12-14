"""Plexo Flow: plantillas, métricas, lote todo-o-nada, acomodo y problemas."""
import pytest

from apps.lienzo.models import Flujo, Nodo
from apps.orgs.models import Organization

from .conftest import make_user

pytestmark = pytest.mark.django_db


@pytest.mark.parametrize("clave", ["planta-textil", "pedido-a-entrega", "compras", "servicio-al-cliente"])
def test_plantillas(users, client_for, clave):
    ed = client_for(users["editor"])
    r = ed.post("/api/v1/flujos/plantillas/", {"clave": clave}, format="json")
    assert r.status_code == 201, r.data
    f = r.data
    assert len(f["carriles"]) >= 4 and len([n for n in f["nodos"] if n["tipo"] != "problema" and n["tipo"] != "documento"]) >= 8
    m = ed.get(f"/api/v1/flujos/{f['id']}/metricas/").data
    assert m["tiempo_total"] > 0 and 0 < m["pct_valor_agregado"] < 100 and m["traspasos"] >= 3 and m["problemas"] >= 1
    assert m["cuello_botella"] is not None and m["sin_datos"] == []


def test_metricas_exactas(users, client_for):
    ed = client_for(users["editor"])
    f = ed.post("/api/v1/flujos/", {"nombre": "Simple"}, format="json").data
    ops = [{"op": "paso", "ref": "a", "texto": "A", "tipo": "inicio", "carril": "Ventas"},
           {"op": "paso", "ref": "b", "texto": "B", "carril": "Ventas", "tiempo_trabajo": 10, "tiempo_espera": 30, "valor": "va", "despues_de": "a"},
           {"op": "paso", "ref": "c", "texto": "C", "carril": "Almacén", "tiempo_trabajo": 20, "tiempo_espera": 40, "valor": "desperdicio", "medio": "papel", "despues_de": "b"},
           {"op": "conectar", "origen": "c", "destino": "b", "etiqueta": "retrabajo"}]
    assert ed.post(f"/api/v1/flujos/{f['id']}/lote/", {"ops": ops}, format="json").status_code == 200
    m = ed.get(f"/api/v1/flujos/{f['id']}/metricas/").data
    assert m["tiempo_total"] == 100 and m["tiempo_trabajo"] == 30 and m["pct_valor_agregado"] == 10.0
    assert m["traspasos"] == 2 and m["retrabajos"] == 1 and m["en_papel"] == 1 and m["desperdicio"] == 1
    assert m["cuello_botella"]["texto"] == "C"


def test_lote_todo_o_nada_y_vista_previa(users, client_for):
    ed = client_for(users["editor"])
    f = ed.post("/api/v1/flujos/", {"nombre": "Lote"}, format="json").data
    malo = [{"op": "paso", "ref": "a", "texto": "A"}, {"op": "conectar", "origen": "a", "destino": "no-existe"}]
    r = ed.post(f"/api/v1/flujos/{f['id']}/lote/", {"ops": malo}, format="json")
    assert r.status_code == 400 and "Operación 2" in r.data["detail"]
    assert Nodo.all_objects.filter(flujo_id=f["id"]).count() == 0  # no quedó nada a medias
    r = ed.post(f"/api/v1/flujos/{f['id']}/lote/", {"ops": [{"op": "paso", "texto": "A"}], "preview": True}, format="json")
    assert r.status_code == 200 and r.data["preview"] and r.data["resumen"]["pasos"] == 1
    assert Nodo.all_objects.filter(flujo_id=f["id"]).count() == 0
    assert client_for(users["viewer"]).post(f"/api/v1/flujos/{f['id']}/lote/", {"ops": [{"op": "paso", "texto": "x"}]}, format="json").status_code == 403


def test_quince_pasos_tres_carriles_en_una_llamada_sin_encimarse(users, client_for):
    ed = client_for(users["editor"])
    f = ed.post("/api/v1/flujos/", {"nombre": "Grande"}, format="json").data
    ops, prev = [], None
    for i in range(15):
        op = {"op": "paso", "ref": f"p{i}", "texto": f"Paso {i}", "carril": ["Ventas", "Producción", "Calidad"][i % 3],
              "tiempo_trabajo": 1, "valor": "va"}
        if prev:
            op["despues_de"] = prev
        ops.append(op)
        prev = f"p{i}"
    r = ed.post(f"/api/v1/flujos/{f['id']}/lote/", {"ops": ops}, format="json")
    assert r.status_code == 200 and r.data["resumen"]["pasos"] == 15 and len(r.data["ids_nuevos"]) == 15
    full = ed.get(f"/api/v1/flujos/{f['id']}/").data
    assert len(full["carriles"]) == 3 and len(full["conexiones"]) == 14
    pos = {(round(n["x"]), round(n["y"])) for n in full["nodos"]}
    assert len(pos) == 15  # el acomodo no encima pasos
    bandas = {c["id"]: (c["y"], c["y"] + c["alto"]) for c in full["carriles"]}
    for n in full["nodos"]:
        y0, y1 = bandas[n["carril"]]
        assert y0 <= n["y"] < y1  # cada paso cae dentro de la banda de su carril


def test_problemas_y_separacion(users, client_for):
    ed = client_for(users["editor"])
    ed.post("/api/v1/flujos/plantillas/", {"clave": "compras"}, format="json")
    ps = ed.get("/api/v1/problemas/").data
    assert ps and ps[0]["flujo_nombre"] == "Compras" and ps[0]["paso"]
    otra = client_for(make_user("otra", "editor", org=Organization.objects.create(name="Otra", slug="otra")))
    assert otra.get("/api/v1/problemas/").data == []
    assert "Compras" not in str(otra.get("/api/v1/flujos/").data)


def test_mermaid(users, client_for):
    ed = client_for(users["editor"])
    f = ed.post("/api/v1/flujos/plantillas/", {"clave": "pedido-a-entrega"}, format="json").data
    mm = ed.get(f"/api/v1/flujos/{f['id']}/mermaid/").data["mermaid"]
    assert mm.startswith("flowchart LR") and "subgraph" in mm and "-->" in mm


def test_seguimiento_de_problemas(users, client_for):
    """Un problema nace abierto, al resolverse guarda la fecha y deja de contar como pendiente; reabrirlo la borra."""
    ed = client_for(users["editor"])
    f = ed.post("/api/v1/flujos/", {"nombre": "Seguimiento"}, format="json").data
    ops = [{"op": "paso", "ref": "a", "texto": "Revisar pedido", "carril": "Ventas"},
           {"op": "problema", "sobre": "a", "texto": "Pedidos incompletos", "severidad": 4, "accion": "Checklist"}]
    assert ed.post(f"/api/v1/flujos/{f['id']}/lote/", {"ops": ops}, format="json").status_code == 200
    p = next(n for n in ed.get(f"/api/v1/flujos/{f['id']}/").data["nodos"] if n["tipo"] == "problema")
    assert p["estado"] == "abierto" and p["resuelto_en"] is None
    assert ed.get(f"/api/v1/flujos/{f['id']}/metricas/").data["problemas"] == 1

    # cerrar exige evidencia y comentario de cierre
    assert ed.patch(f"/api/v1/nodos/{p['id']}/", {"estado": "resuelto"}, format="json").status_code == 400
    from .test_reportes import _foto
    ed.post(f"/api/v1/nodos/{p['id']}/fotos/", {"fotos": [_foto()]}, format="multipart")  # foto del reporte (antes)
    r = ed.patch(f"/api/v1/nodos/{p['id']}/", {"estado": "resuelto", "resultado": "x"}, format="json")
    assert r.status_code == 400 and "evidencia" in r.data  # la foto del reporte no cuenta para cerrar
    ed.post(f"/api/v1/nodos/{p['id']}/fotos/", {"fotos": [_foto()], "despues": "1"}, format="multipart")
    assert ed.patch(f"/api/v1/nodos/{p['id']}/", {"estado": "resuelto"}, format="json").status_code == 400  # falta el comentario
    r = ed.patch(f"/api/v1/nodos/{p['id']}/", {"estado": "resuelto", "resultado": "Se resolvió", "responsable": "Ana", "fecha_compromiso": "2026-12-20"}, format="json")
    foto_id = ed.get(f"/api/v1/flujos/{f['id']}/").data["nodos"]
    foto_id = next(n for n in foto_id if n["id"] == p["id"])["fotos"][0]["id"]
    assert ed.delete(f"/api/v1/fotos/{foto_id}/").status_code == 400  # evidencia de un finding cerrado: no se borra
    assert r.data["resuelto_por_nombre"] == "editor"
    assert r.status_code == 200 and r.data["resuelto_en"] and r.data["fecha_compromiso"] == "2026-12-20"
    m = ed.get(f"/api/v1/flujos/{f['id']}/metricas/").data
    assert m["problemas"] == 0 and m["problemas_graves"] == 0 and m["problemas_resueltos"] == 1
    assert ed.get("/api/v1/problemas/?estado=pendientes").data == []
    assert len(ed.get("/api/v1/problemas/").data) == 1
    lista = ed.get("/api/v1/flujos/").data
    fila = next(x for x in (lista["results"] if isinstance(lista, dict) else lista) if x["id"] == f["id"])
    assert fila["problemas_abiertos"] == 0

    r = ed.patch(f"/api/v1/nodos/{p['id']}/", {"estado": "en_proceso"}, format="json")
    assert r.data["estado"] == "en_proceso" and r.data["resuelto_en"] is None
    assert ed.patch(f"/api/v1/nodos/{p['id']}/", {"estado": "inventado"}, format="json").status_code == 400
    # un paso normal no guarda estado de seguimiento aunque se lo manden
    paso = next(n for n in ed.get(f"/api/v1/flujos/{f['id']}/").data["nodos"] if n["tipo"] == "paso")
    assert ed.patch(f"/api/v1/nodos/{paso['id']}/", {"estado": "resuelto"}, format="json").data["estado"] == ""


def test_cambios_simultaneos_no_se_pisan(users, client_for):
    """Dos guardados casi al mismo tiempo (estado y fecha) sobre copias viejas: ninguno borra al otro."""
    from apps.lienzo.serializers import NodoSerializer
    from apps.orgs.context import usando_empresa

    ed = client_for(users["editor"])
    f = ed.post("/api/v1/flujos/", {"nombre": "Carrera"}, format="json").data
    ops = [{"op": "paso", "ref": "a", "texto": "A"}, {"op": "problema", "sobre": "a", "texto": "Falla"}]
    ed.post(f"/api/v1/flujos/{f['id']}/lote/", {"ops": ops}, format="json")
    org = Flujo.all_objects.get(id=f["id"]).organization
    with usando_empresa(org):
        pid = Nodo.objects.get(flujo_id=f["id"], tipo="problema").id
        copia1, copia2 = Nodo.objects.get(id=pid), Nodo.objects.get(id=pid)  # ambas leídas antes de guardar
        s1 = NodoSerializer(copia1, data={"estado": "en_proceso"}, partial=True); s1.is_valid(raise_exception=True); s1.save()
        s2 = NodoSerializer(copia2, data={"fecha_compromiso": "2026-12-31"}, partial=True); s2.is_valid(raise_exception=True); s2.save()
        final = Nodo.objects.get(id=pid)
    assert final.estado == "en_proceso" and str(final.fecha_compromiso) == "2026-12-31"


def test_preparar_demo_es_idempotente(users):
    from django.core.management import call_command

    from apps.orgs.context import usando_empresa
    call_command("preparar_demo", users["editor"].username)
    call_command("preparar_demo", users["editor"].username)
    org = Organization.objects.get(name="Planta textil (ejemplo)")
    with usando_empresa(org):
        assert Flujo.objects.count() == 4
    assert org.memberships.filter(user=users["editor"], role="admin").exists()


def test_acomodo_en_cuadricula(users, client_for):
    """Acomodar centra cada pieza en su celda: mismos centros en una fila y una columna de distancia entre pasos."""
    from apps.lienzo.analisis import COL, medida
    ed = client_for(users["editor"])
    f = ed.post("/api/v1/flujos/", {"nombre": "Cuadrícula"}, format="json").data
    ops = [{"op": "paso", "ref": "a", "texto": "Inicio", "tipo": "inicio", "carril": "Ventas"},
           {"op": "paso", "ref": "b", "texto": "Revisar", "carril": "Ventas", "despues_de": "a"},
           {"op": "paso", "ref": "c", "texto": "¿Completo?", "tipo": "decision", "carril": "Ventas", "despues_de": "b"},
           {"op": "paso", "ref": "d", "texto": "Fin", "tipo": "fin", "carril": "Ventas", "despues_de": "c"}]
    ed.post(f"/api/v1/flujos/{f['id']}/lote/", {"ops": ops, "acomodar": True}, format="json")
    ns = sorted(ed.get(f"/api/v1/flujos/{f['id']}/").data["nodos"], key=lambda n: n["x"])
    centros = [(n["x"] + medida(n["tipo"])[0] / 2, n["y"] + medida(n["tipo"])[1] / 2) for n in ns]
    assert len({round(cy) for _, cy in centros}) == 1, centros  # todos a la misma altura
    assert [round(b[0] - a[0]) for a, b in zip(centros, centros[1:])] == [COL] * 3


def test_valor_con_nombres_leanflow(users, client_for):
    """VA / NNVA / NVA (como en LeanFlow) se aceptan en la API y en el lote; el tiempo por clase suma el total."""
    ed = client_for(users["editor"])
    f = ed.post("/api/v1/flujos/", {"nombre": "Valor"}, format="json").data
    ops = [{"op": "paso", "ref": "a", "texto": "Cortar", "valor": "VA", "tiempo_trabajo": 10, "tiempo_espera": 5},
           {"op": "paso", "ref": "b", "texto": "Revisar", "valor": "nnva", "tiempo_trabajo": 4, "despues_de": "a"},
           {"op": "paso", "ref": "c", "texto": "Reacomodar", "tiempo_trabajo": 6, "despues_de": "b"}]
    assert ed.post(f"/api/v1/flujos/{f['id']}/lote/", {"ops": ops}, format="json").status_code == 200
    ns = {n["texto"]: n for n in ed.get(f"/api/v1/flujos/{f['id']}/").data["nodos"]}
    assert ns["Cortar"]["valor"] == "va" and ns["Revisar"]["valor"] == "necesario"
    assert ed.patch(f"/api/v1/nodos/{ns['Reacomodar']['id']}/", {"valor": "NVA"}, format="json").data["valor"] == "desperdicio"
    m = ed.get(f"/api/v1/flujos/{f['id']}/metricas/").data
    tv = m["tiempo_por_valor"]
    assert tv == {"va": 10, "necesario": 4, "desperdicio": 11, "sin": 0} and sum(tv.values()) == m["tiempo_total"]
    assert m["sin_clasificar"] == 0


def test_filas_de_carril(users, client_for):
    """Agregar una fila a un carril recorre hacia abajo los carriles y piezas siguientes; quitarla solo si está vacía."""
    ed = client_for(users["editor"])
    f = ed.post("/api/v1/flujos/", {"nombre": "Filas"}, format="json").data
    ops = [{"op": "paso", "ref": "a", "texto": "A", "carril": "Ventas"}, {"op": "paso", "ref": "b", "texto": "B", "carril": "Almacén", "despues_de": "a"}]
    ed.post(f"/api/v1/flujos/{f['id']}/lote/", {"ops": ops, "acomodar": True}, format="json")
    d = ed.get(f"/api/v1/flujos/{f['id']}/").data
    ventas, almacen = sorted(d["carriles"], key=lambda c: c["orden"])
    b = next(n for n in d["nodos"] if n["texto"] == "B")
    r = ed.post(f"/api/v1/carriles/{ventas['id']}/filas/", {"cambio": 1}, format="json")
    assert r.status_code == 200 and r.data["alto"] == ventas["alto"] + 150
    d2 = ed.get(f"/api/v1/flujos/{f['id']}/").data
    assert next(c for c in d2["carriles"] if c["id"] == almacen["id"])["y"] == almacen["y"] + 150
    assert next(n for n in d2["nodos"] if n["texto"] == "B")["y"] == b["y"] + 150
    assert ed.post(f"/api/v1/carriles/{ventas['id']}/filas/", {"cambio": -1}, format="json").status_code == 200
    assert ed.post(f"/api/v1/carriles/{ventas['id']}/filas/", {"cambio": -1}, format="json").status_code == 400  # ya tiene una
    assert ed.patch(f"/api/v1/nodos/{b['id']}/", {"manual": True}, format="json").data["manual"] is True


def test_transporte_almacen_folio_y_codigo(users, client_for):
    """Tipos ASME nuevos (transporte, almacén), folio REG-PA de problemas y código PRO-ÁREA-NNN por omisión."""
    ed = client_for(users["editor"])
    f = ed.post("/api/v1/flujos/", {"nombre": "ASME", "area": "Producción"}, format="json").data
    ops = [{"op": "paso", "ref": "a", "texto": "Llevar a corte", "tipo": "transporte", "tiempo_trabajo": 1, "valor": "NVA"},
           {"op": "paso", "ref": "b", "texto": "Guardar rollo", "tipo": "almacen", "tiempo_trabajo": 2, "despues_de": "a"},
           {"op": "problema", "sobre": "a", "texto": "Montacargas ocupado"}, {"op": "problema", "sobre": "b", "texto": "Sin espacio"}]
    assert ed.post(f"/api/v1/flujos/{f['id']}/lote/", {"ops": ops}, format="json").status_code == 200
    d = ed.get(f"/api/v1/flujos/{f['id']}/").data
    assert d["codigo_efectivo"] == "PRO-PRD-001"
    folios = sorted(n["folio"] for n in d["nodos"] if n["tipo"] == "problema")
    assert folios[0].startswith("REG-PA-") and folios[0][-4:] == "0001" and folios[1][-4:] == "0002"
    m = ed.get(f"/api/v1/flujos/{f['id']}/metricas/").data
    assert m["pasos"] == 2 and m["tiempo_total"] == 3



def test_abreviaturas_de_area():
    from apps.lienzo.models import abreviar_area
    assert [abreviar_area(a) for a in ["Producción", "Compras", "Ventas", "Mantenimiento", "", "Servicio al cliente"]] == \
        ["PRD", "CMP", "VNT", "MNT", "GEN", "SRV"]


def test_kaizen_y_cuello_de_botella(users, client_for):
    """Kaizen sobre un paso (folio KZ, contramedida, resultado) y marca manual de cuello de botella."""
    ed = client_for(users["editor"])
    f = ed.post("/api/v1/flujos/", {"nombre": "Mejora"}, format="json").data
    ops = [{"op": "paso", "ref": "a", "texto": "Tejer", "tiempo_trabajo": 16, "valor": "VA"},
           {"op": "kaizen", "sobre": "a", "texto": "Cambio rápido de plegador (SMED)", "detalle": "El telar para 3 h por cambio",
            "accion": "Preparar el plegador fuera de línea", "responsable": "Supervisor de tejido", "fecha_compromiso": "2027-01-15"}]
    assert ed.post(f"/api/v1/flujos/{f['id']}/lote/", {"ops": ops}, format="json").status_code == 200
    d = ed.get(f"/api/v1/flujos/{f['id']}/").data
    kz = next(n for n in d["nodos"] if n["tipo"] == "kaizen")
    assert kz["folio"].startswith("KZ-") and kz["estado"] == "abierto" and kz["accion"].startswith("Preparar") and kz["fecha_compromiso"] == "2027-01-15"
    from .test_reportes import _foto
    ed.post(f"/api/v1/nodos/{kz['id']}/fotos/", {"fotos": [_foto()], "despues": "1"}, format="multipart")
    r = ed.patch(f"/api/v1/nodos/{kz['id']}/", {"estado": "resuelto", "resultado": "Antes 3 h por cambio · después 40 min"}, format="json")
    assert r.data["estado"] == "resuelto" and r.data["resuelto_en"] and "40 min" in r.data["resultado"]
    paso = next(n for n in d["nodos"] if n["tipo"] == "paso")
    assert ed.patch(f"/api/v1/nodos/{paso['id']}/", {"cuello_botella": True}, format="json").data["cuello_botella"] is True
    m = ed.get(f"/api/v1/flujos/{f['id']}/metricas/").data
    assert m["kaizen"] == 1 and m["cuellos_marcados"][0]["texto"] == "Tejer" and m["problemas"] == 0
