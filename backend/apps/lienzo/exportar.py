"""Exportar el procedimiento de un flujo a Word (.docx).

POST /flujos/<id>/word/  (multipart, opcional «diagrama»: PNG del lienzo que genera el navegador; ?rev=N para una revisión)
Devuelve el procedimiento con su encabezado controlado, ficha, diagrama, descripción de actividades, registros,
findings abiertos e historial de revisiones. Cualquier miembro con lectura puede exportarlo.
"""
import io
from types import SimpleNamespace

from django.http import HttpResponse
from django.utils import timezone
from PIL import Image
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.accounts.models import Role, has_role
from apps.audit import service as audit

from . import analisis
from .models import Flujo, FlujoRevision
from .serializers import FlujoSerializer

TIPO = {"paso": "Operación", "decision": "Decisión", "inicio": "Inicio", "fin": "Fin", "espera": "Espera", "sistema": "Sistema",
        "subproceso": "Subproceso", "transporte": "Transporte", "almacen": "Almacén", "inspeccion": "Inspección"}
VALOR = {"va": "VA", "necesario": "NNVA", "desperdicio": "NVA"}
ESTADO_REV = {"en_revision": "En revisión", "aprobada": "Vigente", "reemplazada": "Reemplazada", "rechazada": "Rechazada"}
MAX_PNG = 15 * 1024 * 1024


def _ordenados(datos):
    """Pasos del flujo en el orden del documento (mismo recorrido que la hoja de proceso)."""
    ns = [SimpleNamespace(**{**n, "x": n.get("x") or 0, "y": n.get("y") or 0}) for n in datos.get("nodos", [])]
    cs = [SimpleNamespace(origen_id=c.get("origen"), destino_id=c.get("destino")) for c in datos.get("conexiones", [])]
    num = analisis.numerar(ns, cs)
    pasos = sorted([n for n in ns if n.id in num], key=lambda n: num[n.id])
    return pasos, num, cs


def _png(archivo):
    if not archivo or archivo.size > MAX_PNG:
        return None
    try:
        im = Image.open(archivo)
        if im.format != "PNG" or im.width * im.height > 60_000_000:
            return None
        im.load()
        buf = io.BytesIO()
        im.save(buf, "PNG")
        buf.seek(0)
        return buf, im.width, im.height
    except Exception:
        return None


def _num(v):
    if v is None:
        return "—"
    return f"{v:g}" if isinstance(v, (int, float)) else str(v)


def _persona(u):
    return (u.get_full_name() or u.username) if u else "—"


def construir(f, datos, rev, revisiones, empresa, diagrama=None, idioma="es"):
    def tr(es, en):
        return en if idioma == "en" else es

    TIPO_EN = {"paso": "Operation", "decision": "Decision", "inicio": "Start", "fin": "End", "espera": "Wait", "sistema": "System",
               "subproceso": "Subprocess", "transporte": "Transport", "almacen": "Storage", "inspeccion": "Inspection"}
    EST_EN = {"en_revision": "In review", "aprobada": "Effective", "reemplazada": "Superseded", "rechazada": "Rejected"}
    tipo_de = (lambda k: TIPO_EN.get(k, k)) if idioma == "en" else (lambda k: TIPO.get(k, k))
    estado_de = (lambda k: EST_EN.get(k, k)) if idioma == "en" else (lambda k: ESTADO_REV.get(k, k))
    from docx import Document
    from docx.enum.section import WD_ORIENT
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Cm, Pt, RGBColor

    NAVY = RGBColor(0x1A, 0x36, 0x5D)
    doc = Document()
    st = doc.styles["Normal"]
    st.font.name, st.font.size = "Calibri", Pt(10)
    sec = doc.sections[0]
    sec.orientation = WD_ORIENT.PORTRAIT
    sec.page_width, sec.page_height = Cm(21.59), Cm(27.94)
    for m in ("left_margin", "right_margin"):
        setattr(sec, m, Cm(1.8))
    sec.top_margin, sec.bottom_margin = Cm(1.5), Cm(1.5)

    def sombra(celda, color="E8EEF5"):
        tcPr = celda._tc.get_or_add_tcPr()
        shd = OxmlElement("w:shd")
        shd.set(qn("w:val"), "clear")
        shd.set(qn("w:color"), "auto")
        shd.set(qn("w:fill"), color)
        tcPr.append(shd)

    def celda(c, etiqueta, valor, negrita=True):
        c.text = ""
        p = c.paragraphs[0]
        r = p.add_run(etiqueta.upper() + "\n")
        r.font.size, r.font.color.rgb = Pt(7), RGBColor(0x64, 0x74, 0x8B)
        r2 = p.add_run(valor or "—")
        r2.bold, r2.font.size = negrita, Pt(9.5)

    def titulo(texto):
        h = doc.add_heading(texto, level=2)
        for r in h.runs:
            r.font.color.rgb, r.font.size = NAVY, Pt(12)

    def lineas(t):
        return [x.strip() for x in (t or "").splitlines() if x.strip()]

    codigo = datos.get("codigo") or f.codigo_efectivo
    controlado = rev is not None and rev.estado == FlujoRevision.Estado.APROBADA
    if not controlado:
        aviso = doc.add_paragraph()
        r = aviso.add_run((tr("BORRADOR", "DRAFT") if rev is None else estado_de(rev.estado).upper()) + tr(" · COPIA NO CONTROLADA", " · UNCONTROLLED COPY"))
        r.bold, r.font.color.rgb = True, RGBColor(0xB9, 0x1C, 0x1C)

    t = doc.add_table(rows=3, cols=4)
    t.style = "Table Grid"
    t.cell(0, 0).merge(t.cell(0, 1))
    celda(t.cell(0, 0), tr("Empresa", "Company"), empresa)
    t.cell(0, 2).merge(t.cell(0, 3))
    celda(t.cell(0, 2), tr("Procedimiento", "Procedure"), datos.get("nombre") or f.nombre)
    celda(t.cell(1, 0), tr("Código", "Code"), codigo)
    celda(t.cell(1, 1), tr("Revisión", "Revision"), f"{rev.numero:02d}" if rev else tr("Borrador", "Draft"))
    celda(t.cell(1, 2), tr("Estado", "Status"), estado_de(rev.estado) if rev else tr("Borrador", "Draft"))
    celda(t.cell(1, 3), tr("Dueño del proceso", "Process owner"), datos.get("dueno"))
    celda(t.cell(2, 0), tr("Vigente desde", "Effective since"), rev.vigente_desde.strftime("%d/%m/%Y") if rev and rev.vigente_desde else "—")
    celda(t.cell(2, 1), tr("Próxima revisión", "Next review"), rev.proxima_revision.strftime("%d/%m/%Y") if rev and rev.proxima_revision else tr(f"cada {datos.get('revision_meses') or 12} meses", f"every {datos.get('revision_meses') or 12} months"))
    celda(t.cell(2, 2), tr("Departamento", "Department"), f.departamento.nombre if f.departamento_id else (datos.get("area") or "—"))
    celda(t.cell(2, 3), tr("Exportado", "Exported"), timezone.localtime().strftime("%d/%m/%Y %H:%M"))
    for c in t.rows[0].cells:
        sombra(c)

    firmas = doc.add_table(rows=1, cols=3)
    firmas.style = "Table Grid"
    celda(firmas.cell(0, 0), tr("Elaboró", "Prepared by"), _persona(rev.elaborado_por) if rev else tr("pendiente", "pending"))
    celda(firmas.cell(0, 1), tr("Revisó", "Reviewed by"), _persona(rev.revisado_por) if rev and rev.revisado_por_id else tr("pendiente", "pending"))
    celda(firmas.cell(0, 2), tr("Aprobó", "Approved by"), (_persona(rev.aprobado_por) + (f" · {timezone.localtime(rev.aprobado_en).strftime('%d/%m/%Y')}" if rev.aprobado_en else ""))
          if rev and rev.aprobado_por_id else tr("pendiente", "pending"))
    p = doc.add_paragraph()
    r = p.add_run(tr("Control del documento: la versión vigente es la revisión aprobada en Plexo Flow; toda copia impresa o exportada es no controlada.", "Document control: the effective version is the revision approved in Plexo Flow; any printed or exported copy is uncontrolled."))
    r.font.size, r.italic = Pt(7.5), True

    titulo(tr("1. Objetivo", "1. Purpose"))
    doc.add_paragraph(datos.get("descripcion") or "—")
    titulo(tr("2. Alcance", "2. Scope"))
    doc.add_paragraph(datos.get("alcance") or "—")
    defs = lineas(datos.get("definiciones"))
    if defs:
        titulo(tr("3. Definiciones", "3. Definitions"))
        for d in defs:
            doc.add_paragraph(d, style="List Bullet")

    titulo(tr("4. Entradas, salidas, proveedores y clientes", "4. Inputs, outputs, suppliers and customers"))
    s = doc.add_table(rows=2, cols=4)
    s.style = "Table Grid"
    for i, (k, n) in enumerate([("proveedores", tr("Proveedores", "Suppliers")), ("entradas", tr("Entradas", "Inputs")), ("salidas", tr("Salidas", "Outputs")), ("clientes", tr("Clientes", "Customers"))]):
        s.cell(0, i).text = n
        sombra(s.cell(0, i))
        s.cell(1, i).text = datos.get(k) or "—"
    if datos.get("recursos"):
        doc.add_paragraph().add_run(tr("Recursos: ", "Resources: ")).bold = True
        doc.paragraphs[-1].add_run(datos["recursos"])

    titulo(tr("5. Diagrama del proceso", "5. Process diagram"))
    if diagrama:
        buf, w, h = diagrama
        ancho = Cm(18) if w >= h else Cm(18 * w / h)
        doc.add_picture(buf, width=ancho)
        doc.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER
    else:
        doc.add_paragraph(tr("Ver el diagrama en Plexo Flow.", "See the diagram in Plexo Flow."))

    titulo(tr("6. Descripción de actividades", "6. Activity description"))
    pasos, num, cs = _ordenados(datos)
    carriles = {c["id"]: c["nombre"] for c in datos.get("carriles", [])}
    act = doc.add_table(rows=1, cols=6)
    act.style = "Table Grid"
    for i, n in enumerate(["#", tr("Actividad", "Activity"), tr("Tipo", "Type"), tr("Área · responsable", "Area · responsible"), tr("Tiempo", "Time") + f" ({datos.get('unidad_tiempo') or 'min'})", tr("Valor", "Value")]):
        act.cell(0, i).text = n
        sombra(act.cell(0, i))
    destino = {}
    for c in cs:
        destino.setdefault(c.origen_id, []).append(c.destino_id)
    for n in pasos:
        if n.tipo in ("inicio", "fin"):
            continue
        fila = act.add_row().cells
        fila[0].text = f"{num[n.id]:02d}"
        txt = n.texto or ""
        if getattr(n, "detalle", ""):
            txt += tr("\nPunto clave: ", "\nKey point: ") + n.detalle
        if n.tipo == "decision" and destino.get(n.id):
            txt += "\n" + " · ".join(f"→ {num.get(d, 0):02d}" for d in destino[n.id])
        if getattr(n, "subflujo_codigo", None):
            txt += tr("\nDetalle en ", "\nDetail in ") + n.subflujo_codigo
        fila[1].text = txt
        fila[2].text = tipo_de(n.tipo)
        fila[3].text = " · ".join(x for x in [carriles.get(getattr(n, "carril", None), ""), getattr(n, "responsable", "")] if x) or "—"
        fila[4].text = _num(getattr(n, "tiempo_trabajo", None))
        fila[5].text = VALOR.get(getattr(n, "valor", "") or "", "—")
    for row in act.rows:
        row.cells[0].width, row.cells[1].width = Cm(1), Cm(7.5)

    docs = [n for n in datos.get("nodos", []) if n.get("tipo") == "documento"]
    titulo(tr("7. Registros y documentos", "7. Records and documents"))
    if docs:
        rg = doc.add_table(rows=1, cols=2)
        rg.style = "Table Grid"
        rg.cell(0, 0).text, rg.cell(0, 1).text = tr("Documento o registro", "Document or record"), tr("Retención", "Retention")
        sombra(rg.cell(0, 0)), sombra(rg.cell(0, 1))
        for d in docs:
            r = rg.add_row().cells
            r[0].text, r[1].text = d.get("texto") or "—", datos.get("retencion") or tr("Definir", "To be defined")
    else:
        doc.add_paragraph(tr("Este proceso no genera registros.", "This process generates no records."))

    abiertos = [n for n in datos.get("nodos", []) if n.get("tipo") == "problema" and n.get("estado") != "resuelto"]
    if abiertos:
        titulo(tr("8. Findings abiertos", "8. Open findings"))
        for n in abiertos:
            doc.add_paragraph(f"{n.get('folio') or ''} {n.get('texto') or ''}".strip(), style="List Bullet")

    refs = lineas(datos.get("referencias"))
    if refs:
        titulo(tr("9. Referencias", "9. References"))
        for x in refs:
            doc.add_paragraph(x, style="List Bullet")

    titulo(tr("Historial de revisiones", "Revision history"))
    h = doc.add_table(rows=1, cols=4)
    h.style = "Table Grid"
    for i, n in enumerate(["Rev.", tr("Qué cambió", "What changed"), tr("Aprobó", "Approved by"), tr("Vigente desde", "Effective since")]):
        h.cell(0, i).text = n
        sombra(h.cell(0, i))
    for r in revisiones:
        c = h.add_row().cells
        c[0].text = f"{r.numero:02d}"
        c[1].text = r.descripcion_cambio or "—"
        c[2].text = _persona(r.aprobado_por) if r.aprobado_por_id else estado_de(r.estado)
        c[3].text = r.vigente_desde.strftime("%d/%m/%Y") if r.vigente_desde else "—"

    pie = sec.footer.paragraphs[0]
    pie.text = f"{codigo} · {'Rev. %02d' % rev.numero if rev else tr('Borrador', 'Draft')} · " + tr("Copia no controlada al imprimirse", "Uncontrolled when printed")
    pie.runs[0].font.size = Pt(7.5)
    out = io.BytesIO()
    doc.save(out)
    return out.getvalue(), codigo


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def word(request, fid):
    if not has_role(request.user, Role.VIEWER):
        return Response({"detail": "Necesitas acceso de lectura."}, status=403)
    f = Flujo.objects.select_related("departamento").filter(pk=fid).first()
    if not f:
        return Response({"detail": "Ese flujo no existe."}, status=404)
    revisiones = list(f.revisiones.select_related("elaborado_por", "revisado_por", "aprobado_por").order_by("numero"))
    pedida = request.query_params.get("rev")
    if pedida and pedida != "borrador":
        rev = next((r for r in revisiones if str(r.numero) == pedida), None)
        if rev is None:
            return Response({"detail": "Esa revisión no existe."}, status=404)
        datos = rev.contenido.get("flujo", {})
    else:
        rev = None if pedida == "borrador" else next((r for r in revisiones if r.estado == FlujoRevision.Estado.APROBADA), None)
        datos = rev.contenido.get("flujo", {}) if rev else FlujoSerializer(f, context={"request": request}).data
    diagrama = _png(request.FILES.get("diagrama"))
    org = getattr(request, "organization", None)
    idioma = request.query_params.get("idioma") or getattr(getattr(request.user, "profile", None), "idioma", "") or "es"
    contenido, codigo = construir(f, datos, rev, revisiones, org.name if org else "", diagrama, "en" if idioma == "en" else "es")
    audit.log("flujo_exportado", f, user=request.user, object_repr=f"{codigo} · Word")
    r = HttpResponse(contenido, content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document")
    r["Content-Disposition"] = f'attachment; filename="{codigo}.docx"'
    return r
