"""
Kaizen PowerPoint export: one A3-style Kaizen sheet per event plus an evidence/results slide.
Format: 16:9, header with code and PDCA stage, numbered A3 blocks, action plan table, sign-off.
All text in the deck is Mexican Spanish (es-MX); dates are written like "13 dic 2026".
"""
import io
from datetime import datetime

from django.utils import timezone

from pptx import Presentation
from pptx.chart.data import XyChartData
from pptx.dml.color import RGBColor
from pptx.enum.chart import XL_CHART_TYPE, XL_LEGEND_POSITION
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN
from pptx.util import Emu, Inches, Pt

NAVY = RGBColor(0x1F, 0x4E, 0x79)
NAVY2 = RGBColor(0x16, 0x3A, 0x5C)
YEL = RGBColor(0xFF, 0xC0, 0x00)
GREY = RGBColor(0x5F, 0x6B, 0x76)
LIGHT = RGBColor(0xF2, 0xF4, 0xF7)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
INK = RGBColor(0x1D, 0x23, 0x29)
GREEN = RGBColor(0x2E, 0x7D, 0x32)
RED = RGBColor(0xC6, 0x28, 0x28)
FONT = "Calibri"

MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]


def _fecha(d):
    """Date (or datetime) as es-MX short text: 13 dic 2026."""
    if d is None:
        return "—"
    if isinstance(d, datetime):
        d = timezone.localtime(d) if timezone.is_aware(d) else d
        d = d.date()
    return f"{d.day} {MESES[d.month - 1]} {d.year}"


def _txt(slide, x, y, w, h, text, size=11, bold=False, color=INK, align=PP_ALIGN.LEFT, fill=None, line=None, wrap=True):
    shp = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(x), Inches(y), Inches(w), Inches(h))
    if fill is None:
        shp.fill.background()
    else:
        shp.fill.solid()
        shp.fill.fore_color.rgb = fill
    if line is None:
        shp.line.fill.background()
    else:
        shp.line.color.rgb = line
        shp.line.width = Pt(0.75)
    shp.shadow.inherit = False
    tf = shp.text_frame
    tf.word_wrap = wrap
    tf.margin_left = tf.margin_right = Inches(0.08)
    tf.margin_top = tf.margin_bottom = Inches(0.04)
    lines = text.split("\n") if isinstance(text, str) else text
    for i, ln in enumerate(lines):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align
        r = p.add_run()
        r.text = ln
        r.font.size = Pt(size)
        r.font.bold = bold
        r.font.name = FONT
        r.font.color.rgb = color
    from pptx.enum.text import MSO_ANCHOR

    tf.vertical_anchor = MSO_ANCHOR.TOP
    return shp


def _block(slide, x, y, w, h, n, title, body, size=10.5):
    _txt(slide, x, y, w, 0.3, f"{n}  {title}", size=11, bold=True, color=WHITE, fill=NAVY)
    _txt(slide, x, y + 0.3, w, h - 0.3, body or "—", size=size, line=RGBColor(0xC9, 0xCF, 0xD6), fill=WHITE)


def _fmt(v, unit=""):
    if v is None:
        return "—"
    s = f"{v:,.2f}".rstrip("0").rstrip(".")
    return f"{s} {unit}".strip()


def _header(slide, k, subtitle):
    _txt(slide, 0, 0, 13.333, 0.62, "", fill=NAVY)
    _txt(slide, 0.3, 0.08, 9.2, 0.5, f"KAIZEN  {k.code}  ·  {k.title}", size=20, bold=True, color=WHITE)
    stages = [("plan", "P"), ("do", "H"), ("check", "V"), ("act", "A")]  # PHVA: Planear, Hacer, Verificar, Actuar
    order = {"plan": 0, "do": 1, "check": 2, "act": 3, "closed": 4, "cancelled": -1}
    cur = order.get(k.stage, 0)
    for i, (key, letter) in enumerate(stages):
        done = i < cur or k.stage == "closed"
        active = i == cur
        c = slide.shapes.add_shape(MSO_SHAPE.OVAL, Inches(10.15 + i * 0.5), Inches(0.12), Inches(0.38), Inches(0.38))
        c.fill.solid()
        c.fill.fore_color.rgb = YEL if active else (GREEN if done else NAVY2)
        c.line.color.rgb = WHITE
        c.shadow.inherit = False
        tf = c.text_frame
        tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
        p = tf.paragraphs[0]
        p.alignment = PP_ALIGN.CENTER
        r = p.add_run()
        r.text = letter
        r.font.size, r.font.bold, r.font.name = Pt(12), True, FONT
        r.font.color.rgb = INK if active else WHITE
    _txt(slide, 12.15, 0.16, 1.1, 0.32, k.get_stage_display(), size=10, bold=True, color=WHITE)
    _txt(slide, 0.3, 0.66, 12.7, 0.28, subtitle, size=9.5, color=GREY)


def _info_row(slide, k):
    owner = (k.owner.get_full_name() or k.owner.username) if k.owner else "—"
    cells = [
        ("Proceso", f"{k.process.code} {k.process.name}"),
        ("Paso", k.node_label or "Todo el proceso"),
        ("Responsable", owner),
        ("Fecha compromiso", _fecha(k.due_date)),
        ("Desperdicio", k.get_waste_display() or "—"),
        ("ECRS", k.get_ecrs_display() or "—"),
        ("Cambia el flujo", "Sí" if k.changes_flow else "No"),
    ]
    widths = [2.6, 2.6, 1.7, 1.3, 1.5, 1.3, 1.7]
    x = 0.3
    for (label, val), w in zip(cells, widths):
        _txt(slide, x, 0.98, w, 0.22, label, size=8, bold=True, color=GREY, fill=LIGHT)
        _txt(slide, x, 1.2, w, 0.34, val, size=10, bold=True, line=RGBColor(0xE1, 0xE5, 0xEA))
        x += w + 0.0


def kaizen_slides(prs, k, analysis=None, series=None, photos=()):
    blank = prs.slide_layouts[6]
    unit = k.process and ""  # time unit is per process content; shown on values below
    s = prs.slides.add_slide(blank)
    _header(s, k, f"Hoja Kaizen  ·  creada el {_fecha(k.created_at)}" + (f"  ·  implementada el {_fecha(k.implemented_on)}" if k.implemented_on else ""))
    _info_row(s, k)
    top, colw, gap = 1.68, 6.3, 0.13
    _block(s, 0.3, top, colw, 1.45, "1", "Problema / condición actual", k.problem)
    _block(s, 0.3, top + 1.55, colw, 1.2, "2", "Causa raíz", k.root_cause)
    _block(s, 0.3, top + 2.85, colw, 1.35, "3", "Contramedida", k.countermeasure)
    rx = 0.3 + colw + gap
    res = [f"Tiempo del paso antes: {_fmt(k.time_before)}    después: {_fmt(k.time_after)}    ahorro: {_fmt(k.savings)}"]
    if analysis and analysis.get("mean_before") is not None:
        res.append(f"{analysis.get('metric_name', 'Métrica')}: {_fmt(analysis['mean_before'])} → {_fmt(analysis['mean_after'])} "
                   f"({'+' if (analysis.get('change') or 0) > 0 else ''}{_fmt(analysis.get('change'))}, "
                   f"{_fmt(analysis.get('change_pct'))}%)  n={analysis['n_before']}/{analysis['n_after']}")
        res.append(analysis.get("message", ""))
    _block(s, rx, top, colw, 1.45, "4", "Resultados (antes → después)", "\n".join(res))
    eff = k.get_effectiveness_display()
    who = (k.verified_by.get_full_name() or k.verified_by.username) if k.verified_by else ""
    _block(s, rx, top + 1.55, colw, 1.2, "5", f"Verificación de eficacia: {eff}",
           (k.effectiveness_notes or "Aún no se verifica.") + (f"\nVerificado por {who} el {_fecha(k.verified_at)}" if who and k.verified_at else ""))
    _block(s, rx, top + 2.85, colw, 1.35, "6", "Estandarización (Actuar)", k.standardization)
    # Action plan table
    acts = list(k.actions.all().order_by("due_date", "id"))[:6]
    ty = top + 4.32
    _txt(s, 0.3, ty, 12.73, 0.28, "7  Plan de acción", size=11, bold=True, color=WHITE, fill=NAVY)
    rows = max(len(acts), 1) + 1
    tbl = s.shapes.add_table(rows, 5, Inches(0.3), Inches(ty + 0.3), Inches(12.73), Inches(0.25 * rows)).table
    for i, (h, w) in enumerate([("#", 0.4), ("Acción", 7.3), ("Responsable", 2.2), ("Fecha", 1.3), ("Estado", 1.53)]):
        tbl.columns[i].width = Inches(w)
        c = tbl.cell(0, i)
        c.text = h
    for r, a in enumerate(acts, start=1):
        vals = [str(r), a.description, (a.owner.get_full_name() or a.owner.username) if a.owner else "—",
                _fecha(a.due_date), a.get_status_display() + (" (vencida)" if a.is_overdue else "")]
        for i, v in enumerate(vals):
            tbl.cell(r, i).text = v
    if not acts:
        tbl.cell(1, 1).text = "No hay acciones registradas."
    for r in range(rows):
        for i in range(5):
            for p in tbl.cell(r, i).text_frame.paragraphs:
                for run in p.runs:
                    run.font.size = Pt(9.5)
                    run.font.name = FONT
                    run.font.bold = r == 0
    # Evidence / results slide
    if photos or (series and series.get("points")):
        s2 = prs.slides.add_slide(blank)
        _header(s2, k, "Evidencia y resultados")
        if photos:
            _txt(s2, 0.3, 1.0, 6.2, 0.28, "Evidencia (fotos de fallas de este paso)", size=11, bold=True, color=WHITE, fill=NAVY)
            for i, (img_bytes, caption) in enumerate(list(photos)[:4]):
                x = 0.3 + (i % 2) * 3.15
                y = 1.38 + (i // 2) * 2.9
                try:
                    pic = s2.shapes.add_picture(io.BytesIO(img_bytes), Inches(x), Inches(y), height=Inches(2.45))
                    if pic.width > Inches(3.0):
                        ratio = Inches(3.0) / pic.width
                        pic.width = Inches(3.0)
                        pic.height = Emu(int(pic.height * ratio))
                except Exception:
                    _txt(s2, x, y, 3.0, 2.45, "No se pudo insertar la imagen", size=9, color=GREY, line=GREY)
                _txt(s2, x, y + 2.47, 3.0, 0.3, caption[:80], size=8, color=GREY)
        if series and series.get("points"):
            cx = 6.75 if photos else 0.3
            cw = 6.28 if photos else 12.73
            _txt(s2, cx, 1.0, cw, 0.28, f"Métrica: {series['name']}" + (f" ({series['unit']})" if series.get("unit") else ""), size=11, bold=True, color=WHITE, fill=NAVY)
            split = k.implemented_on
            cd = XyChartData()
            base = min(p[0] for p in series["points"])
            sb = cd.add_series("Antes")
            sa = cd.add_series("Después")
            for d, v in series["points"]:
                (sb if (split is None or d < split) else sa).add_data_point((d - base).days, v)
            ch = s2.shapes.add_chart(XL_CHART_TYPE.XY_SCATTER_LINES_NO_MARKERS, Inches(cx), Inches(1.32), Inches(cw), Inches(4.3), cd).chart
            ch.has_legend = True
            ch.legend.position = XL_LEGEND_POSITION.BOTTOM
            ch.legend.include_in_layout = False
            ch.plots[0].series[0].format.line.color.rgb = RGBColor(0x9A, 0xA5, 0xB1)
            if len(ch.plots[0].series) > 1:
                ch.plots[0].series[1].format.line.color.rgb = NAVY
            ch.category_axis.has_title = True
            ch.category_axis.axis_title.text_frame.text = f"Días desde el {_fecha(base)}"
            if analysis:
                _txt(s2, cx, 5.7, cw, 1.0, f"Antes: {_fmt(analysis.get('mean_before'))}   Después: {_fmt(analysis.get('mean_after'))}   "
                     f"p = {analysis.get('p_value') if analysis.get('p_value') is not None else '—'}\n{analysis.get('message', '')}",
                     size=11, bold=True, color=GREEN if analysis.get("verdict") == "improved" else (RED if analysis.get("verdict") == "worse" else INK))
    return prs


def build_deck(kaizens, title, extras_for):
    prs = Presentation()
    prs.slide_width, prs.slide_height = Inches(13.333), Inches(7.5)
    blank = prs.slide_layouts[6]
    cover = prs.slides.add_slide(blank)
    _txt(cover, 0, 0, 13.333, 7.5, "", fill=NAVY)
    _txt(cover, 0.8, 2.6, 11.5, 1.0, title, size=34, bold=True, color=WHITE)
    _txt(cover, 0.8, 3.6, 11.5, 0.6, f"Reporte Kaizen  ·  {_fecha(timezone.localdate())}  ·  {len(kaizens)} " + ("evento" if len(kaizens) == 1 else "eventos"), size=16, color=YEL)
    if len(kaizens) > 1:
        s = prs.slides.add_slide(blank)
        _txt(s, 0, 0, 13.333, 0.62, "", fill=NAVY)
        _txt(s, 0.3, 0.08, 12, 0.5, "Resumen de Kaizens", size=20, bold=True, color=WHITE)
        rows = min(len(kaizens), 18) + 1
        tbl = s.shapes.add_table(rows, 7, Inches(0.3), Inches(0.85), Inches(12.73), Inches(0.3 * rows)).table
        heads = [("Código", 1.1), ("Título", 4.2), ("Proceso", 2.6), ("Etapa", 1.0), ("Ahorro", 1.0), ("Eficacia", 1.6), ("Responsable", 1.23)]
        for i, (h, w) in enumerate(heads):
            tbl.columns[i].width = Inches(w)
            tbl.cell(0, i).text = h
        for r, k in enumerate(kaizens[:18], start=1):
            vals = [k.code, k.title, f"{k.process.code} {k.process.name}", k.get_stage_display(), _fmt(k.savings),
                    k.get_effectiveness_display(), (k.owner.get_full_name() or k.owner.username) if k.owner else "—"]
            for i, v in enumerate(vals):
                tbl.cell(r, i).text = v
        for r in range(rows):
            for i in range(7):
                for p in tbl.cell(r, i).text_frame.paragraphs:
                    for run in p.runs:
                        run.font.size, run.font.name, run.font.bold = Pt(10), FONT, r == 0
    for k in kaizens:
        analysis, series, photos = extras_for(k)
        kaizen_slides(prs, k, analysis, series, photos)
    out = io.BytesIO()
    prs.save(out)
    return out.getvalue()
