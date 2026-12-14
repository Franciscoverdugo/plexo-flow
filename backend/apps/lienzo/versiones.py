"""Flujos oficiales: qué cambió entre la versión vigente y el borrador (o entre dos revisiones).

El flujo vivo es siempre el borrador; la revisión aprobada es la oficial. Este módulo compara el diagrama (pasos, flechas
y áreas), el punto clave y las fotos de cada paso, y la ficha del documento (alcance, dueño, seguridad, EPP de la IT…);
no los findings ni los Kaizen, que se registran sobre el flujo sin cambiar el documento.
"""
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.accounts.models import Role, has_role

from . import analisis
from .models import Flujo, FlujoRevision
from .serializers import FlujoSerializer

CAMPOS = [("texto", "nombre"), ("tipo", "símbolo"), ("tiempo_trabajo", "tiempo"), ("tiempo_espera", "espera"),
          ("valor", "valor"), ("medio", "registro"), ("responsable", "responsable"), ("carril", "área"), ("detalle", "punto clave")]
FICHA = {"nombre": "nombre", "descripcion": "objetivo", "codigo": "código", "dueno": "dueño del proceso", "alcance": "alcance",
         "proveedores": "proveedores", "entradas": "entradas", "salidas": "salidas", "clientes": "clientes", "recursos": "recursos",
         "definiciones": "definiciones", "referencias": "referencias", "retencion": "retención", "revision_meses": "periodo de revisión",
         "it_seguridad": "seguridad (IT)", "it_calidad": "puntos de calidad (IT)", "it_herramientas": "herramientas (IT)",
         "it_materiales": "materiales (IT)", "it_epp": "equipo de protección (IT)", "unidad_tiempo": "unidad de tiempo"}


def _corto(v, n=60):
    s = " ".join(str(v).split()) if v not in (None, "") else "—"
    return s if len(s) <= n else s[: n - 1] + "…"
VALOR = {"va": "VA", "necesario": "NNVA", "desperdicio": "NVA", "": "sin clasificar", None: "sin clasificar"}


def comparar(antes: dict, despues: dict) -> dict:
    """Diferencias de diagrama entre dos copias del flujo (dicts como los de FlujoSerializer)."""
    def pasos(f):
        return {str(n["id"]): n for n in f.get("nodos", []) if n.get("tipo") in analisis.PASOS}

    def areas(f):
        return {c["id"]: c["nombre"] for c in f.get("carriles", [])}

    A, B = pasos(antes), pasos(despues)
    areas_a, areas_b = areas(antes), areas(despues)
    lineas = []
    for k in B.keys() - A.keys():
        lineas.append({"tipo": "agregado", "texto": f"Se agregó «{B[k]['texto']}»"})
    for k in A.keys() - B.keys():
        lineas.append({"tipo": "quitado", "texto": f"Se quitó «{A[k]['texto']}»"})
    for k in A.keys() & B.keys():
        a, b = A[k], B[k]
        cambios = []
        for campo, nombre in CAMPOS:
            va, vb = a.get(campo), b.get(campo)
            if campo == "carril":
                va, vb = areas_a.get(va, va), areas_b.get(vb, vb)
            if campo == "valor":
                va, vb = VALOR.get(va, va), VALOR.get(vb, vb)
            if (va or None) != (vb or None):
                cambios.append(f"{nombre}: {va if va not in (None, '') else '—'} → {vb if vb not in (None, '') else '—'}")
        fa = sorted(str(x.get("url")) for x in a.get("fotos") or [])
        fb = sorted(str(x.get("url")) for x in b.get("fotos") or [])
        if fa != fb:
            cambios.append(f"fotos/videos: {len(fa)} → {len(fb)}" if len(fa) != len(fb) else "se cambió la foto o el video")
        if cambios:
            lineas.append({"tipo": "modificado", "texto": f"«{b['texto']}»: " + "; ".join(cambios)})
    nombre = {**{str(n["id"]): n["texto"] for n in antes.get("nodos", [])}, **{str(n["id"]): n["texto"] for n in despues.get("nodos", [])}}
    con = lambda f: {(str(c["origen"]), str(c["destino"])): c.get("etiqueta") or "" for c in f.get("conexiones", [])}  # noqa: E731
    ca, cb = con(antes), con(despues)
    for o, d in cb.keys() - ca.keys():
        if o in B and d in B:
            lineas.append({"tipo": "flecha", "texto": f"Nueva flecha {nombre.get(o, '?')} → {nombre.get(d, '?')}"})
    for o, d in ca.keys() - cb.keys():
        if o in A and d in A:
            lineas.append({"tipo": "flecha", "texto": f"Se quitó la flecha {nombre.get(o, '?')} → {nombre.get(d, '?')}"})
    for k in ca.keys() & cb.keys():
        if ca[k] != cb[k]:
            lineas.append({"tipo": "flecha", "texto": f"Etiqueta {nombre.get(k[0], '?')} → {nombre.get(k[1], '?')}: «{ca[k] or '—'}» → «{cb[k] or '—'}»"})
    for i in areas_b.keys() - areas_a.keys():
        lineas.append({"tipo": "area", "texto": f"Nueva área «{areas_b[i]}»"})
    for i in areas_a.keys() - areas_b.keys():
        lineas.append({"tipo": "area", "texto": f"Se quitó el área «{areas_a[i]}»"})
    for i in areas_a.keys() & areas_b.keys():
        if areas_a[i] != areas_b[i]:
            lineas.append({"tipo": "area", "texto": f"Área renombrada: «{areas_a[i]}» → «{areas_b[i]}»"})
    for k, nombre_campo in FICHA.items():
        va, vb = antes.get(k), despues.get(k)
        if k not in antes and k not in despues:
            continue
        if (va or None) != (vb or None):
            lineas.append({"tipo": "ficha", "texto": f"Ficha · {nombre_campo}: {_corto(va)} → {_corto(vb)}"})
    return {"total": len(lineas), "cambios": lineas}


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def cambios_borrador(request, fid):
    """Estado oficial del flujo: versión vigente, si hay una en revisión y qué cambió en el borrador desde la vigente."""
    if not has_role(request.user, Role.VIEWER):
        return Response({"detail": "Necesitas acceso de lectura."}, status=403)
    from .views import nodos_completos

    f = Flujo.objects.filter(pk=fid).select_related("departamento", "responsable").prefetch_related(nodos_completos(), "conexiones", "carriles", "revisiones").first()
    if not f:
        return Response({"detail": "No existe."}, status=404)
    revs = list(f.revisiones.all())
    vig = next((r for r in revs if r.estado == FlujoRevision.Estado.APROBADA), None)
    pend = next((r for r in revs if r.estado == FlujoRevision.Estado.EN_REVISION), None)
    vivo = FlujoSerializer(f).data
    d = comparar(vig.contenido.get("flujo", {}), vivo) if vig else {"total": None, "cambios": []}
    return Response({"vigente": vig.numero if vig else None, "en_revision": pend.numero if pend else None,
                     "en_revision_id": pend.id if pend else None, **d})


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def cambios_revision(request, rid):
    """Qué cambió en una revisión respecto a la anterior publicada."""
    if not has_role(request.user, Role.VIEWER):
        return Response({"detail": "Necesitas acceso de lectura."}, status=403)
    r = FlujoRevision.objects.filter(pk=rid).first()
    if not r:
        return Response({"detail": "No existe."}, status=404)
    prev = (FlujoRevision.objects.filter(flujo=r.flujo, numero__lt=r.numero, estado__in=[FlujoRevision.Estado.APROBADA, FlujoRevision.Estado.REEMPLAZADA])
            .order_by("-numero").first())
    if not prev:
        return Response({"anterior": None, "total": None, "cambios": [{"tipo": "inicial", "texto": "Emisión inicial"}]})
    return Response({"anterior": prev.numero, **comparar(prev.contenido.get("flujo", {}), r.contenido.get("flujo", {}))})
