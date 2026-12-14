"""Procesos y subprocesos (hasta 3 niveles: empresa → proceso → subproceso) y lista maestra de documentos.

- Cualquier paso de un proceso se puede «detallar como subproceso»: se crea su propio flujo, con código derivado del paso
  (PRO-PRD-001.04), su propia revisión y firmas, y el paso se vuelve caja de subproceso (doble línea).
- El tiempo de la caja padre se calcula del subproceso (trabajo y espera de su ruta más larga, en la unidad del padre).
- Un subproceso no puede tener subprocesos (3 niveles contando el mapa de la empresa).
"""
from django.db import transaction
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.accounts.models import Role, has_role
from apps.audit import service as audit

from . import analisis
from .models import Carril, Conexion, Flujo, FlujoRevision, Nodo

A_MIN = {"min": 1, "h": 60, "d": 1440}
DETALLABLES = analisis.PASOS - {"inicio", "fin"}


def sincronizar_padre(flujo):
    """Copia el tiempo del subproceso (ruta más larga) a la caja que lo representa en el flujo de arriba."""
    if not flujo or not flujo.padre_id:
        return
    padre = Nodo.all_objects.filter(pk=flujo.padre_id).select_related("flujo").first()
    if not padre:
        return
    m = analisis.metricas(flujo)
    k = A_MIN.get(flujo.unidad_tiempo, 1) / A_MIN.get(padre.flujo.unidad_tiempo, 1)
    trabajo = round((m.get("tiempo_trabajo") or 0) * k, 3)
    espera = round((m.get("tiempo_espera") or 0) * k, 3)
    if (padre.tiempo_trabajo, padre.tiempo_espera) != (trabajo, espera):
        Nodo.all_objects.filter(pk=padre.pk).update(tiempo_trabajo=trabajo, tiempo_espera=espera or None)
        Flujo.all_objects.filter(pk=padre.flujo_id).update(updated_at=flujo.updated_at)


def ruta(flujo):
    """Migas de pan: del proceso de arriba al actual. [{id, nombre, codigo, paso, paso_id}]"""
    out, f, vueltas = [], flujo, 0
    while f is not None and f.padre_id and vueltas < 5:
        p = Nodo.all_objects.filter(pk=f.padre_id).select_related("flujo").first()
        if not p:
            break
        vig = p.flujo.revisiones.filter(estado=FlujoRevision.Estado.APROBADA).values_list("numero", flat=True).first()
        num = analisis.numerar(list(p.flujo.nodos.all()), list(p.flujo.conexiones.all())).get(p.id)
        out.insert(0, {"id": p.flujo_id, "nombre": p.flujo.nombre, "codigo": p.flujo.codigo_efectivo, "paso": p.texto, "paso_id": str(p.id),
                       "revision": vig, "numero": num})
        f, vueltas = p.flujo, vueltas + 1
    return out


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def detallar(request, pid):
    """Crea el subproceso de un paso (editor o más). Si ya existe, lo devuelve."""
    if not has_role(request.user, Role.CALIDAD):
        return Response({"detail": "Necesitas rol de Calidad o de editor."}, status=403)
    n = Nodo.objects.select_related("flujo", "carril").filter(pk=pid).first()
    if not n:
        return Response({"detail": "Ese paso no existe."}, status=404)
    if n.subflujo_id:
        return Response({"id": n.subflujo_id, "nuevo": False})
    from .permisos import puede_recorrer

    if not puede_recorrer(request.user, n.flujo):
        return Response({"detail": "Solo Calidad o los editores de este flujo crean sus pasos de trabajo."}, status=403)
    if n.tipo not in DETALLABLES:
        return Response({"detail": "Solo los pasos del proceso se pueden detallar (no inicio, fin ni notas)."}, status=400)
    padre_flujo = n.flujo
    if padre_flujo.padre_id:
        return Response({"detail": "Este ya es un subproceso; el máximo es 3 niveles (empresa, proceso y subproceso)."}, status=400)
    numero = analisis.numerar(list(padre_flujo.nodos.all()), list(padre_flujo.conexiones.all())).get(n.id, 0)
    codigo = f"{padre_flujo.codigo_efectivo}.{numero:02d}"
    if Flujo.objects.filter(codigo=codigo).exists():
        codigo = f"{codigo}-{str(n.id)[:4].upper()}"
    with transaction.atomic():
        sub = Flujo.objects.create(organization=padre_flujo.organization, nombre=n.texto or "Subproceso", area=padre_flujo.area,
                                   departamento=padre_flujo.departamento,
                                   unidad_tiempo="min", codigo=codigo, dueno=padre_flujo.dueno,  # pasos de trabajo: en minutos
                                   descripcion=f"Subproceso del paso {numero:02d} «{n.texto}» de {padre_flujo.nombre}.",
                                   creado_por=request.user, padre=n)
        c = Carril.objects.create(flujo=sub, nombre=(n.carril.nombre if n.carril else (n.responsable or "Área")), orden=0, y=0,
                                  alto=analisis.FILA + 2 * analisis.MARGEN_CARRIL)
        w, h = analisis.medida("inicio")
        cy = analisis.MARGEN_CARRIL + analisis.FILA / 2 - h / 2
        ini = Nodo.objects.create(flujo=sub, carril=c, tipo="inicio", texto="Inicio",
                                  x=analisis.X0 + analisis.CELDA / 2 - w / 2, y=cy)
        fin = Nodo.objects.create(flujo=sub, carril=c, tipo="fin", texto="Fin",
                                  x=analisis.X0 + analisis.COL + analisis.CELDA / 2 - w / 2, y=cy)
        Conexion.objects.create(flujo=sub, origen=ini, destino=fin)
        n.subflujo = sub
        n.tipo = Nodo.Tipo.SUBPROCESO if n.tipo == Nodo.Tipo.PASO else n.tipo
        n.save(update_fields=["subflujo", "tipo", "updated_at"])
    audit.log("subproceso_creado", sub, user=request.user, object_repr=f"{codigo} · {sub.nombre}")
    return Response({"id": sub.id, "codigo": codigo, "nuevo": True}, status=201)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def lista_maestra(request):
    """Registro oficial de documentos (ISO 9001 7.5.3): cada procedimiento y subproceso con código, revisión y estado."""
    if not has_role(request.user, Role.VIEWER):
        return Response({"detail": "Necesitas acceso de lectura."}, status=403)
    obsoletos = request.query_params.get("obsoletos") == "1"
    flujos = list(Flujo.objects.all().prefetch_related("revisiones__aprobado_por", "nodos")
                  .select_related("padre", "padre__flujo", "departamento", "responsable"))
    filas = []
    for f in flujos:
        revs = list(f.revisiones.all())
        vig = next((r for r in revs if r.estado == FlujoRevision.Estado.APROBADA), None)
        pendiente = next((r for r in revs if r.estado == FlujoRevision.Estado.EN_REVISION), None)
        base = {
            "id": f.id, "nombre": f.nombre, "area": f.area, "dueno": f.dueno,
            "departamento": ({"id": f.departamento.id, "nombre": f.departamento.nombre, "color": f.departamento.color,
                              "orden": f.departamento.orden} if f.departamento_id else None),
            "categoria": f.categoria, "proyecto": f.proyecto,
            "responsable": (f.responsable.get_full_name() or f.responsable.username) if f.responsable_id else "",
            "padre": {"id": f.padre.flujo_id, "codigo": f.padre.flujo.codigo_efectivo, "paso": f.padre.texto} if f.padre_id and f.padre else None,
            "revision": vig.numero if vig else None, "vigente_desde": vig.vigente_desde if vig else None,
            "proxima_revision": vig.proxima_revision if vig else None,
            "estado": "Vigente" if vig else ("En revisión" if pendiente else "Borrador"),
            "en_revision": pendiente.numero if pendiente else None, "actualizado": f.updated_at,
            "aprobado_por": ((vig.aprobado_por.get_full_name() or vig.aprobado_por.username) if vig and vig.aprobado_por_id else ""),
            "aprobado_en": vig.aprobado_en if vig else None, "ultimo_cambio": vig.descripcion_cambio if vig else "",
            "retencion": f.retencion,
        }
        if obsoletos:  # revisiones reemplazadas: se conservan como obsoletas (ISO 9001 7.5.3.2 d)
            for r in revs:
                if r.estado == FlujoRevision.Estado.REEMPLAZADA:
                    filas.append({**base, "codigo": f.codigo_efectivo, "tipo": "Procedimiento (obsoleto)", "url": f"/flujo/{f.id}/documento?rev={r.numero}",
                                  "revision": r.numero, "estado": "Obsoleto", "vigente_desde": r.vigente_desde, "reemplazada_en": r.reemplazada_en,
                                  "aprobado_por": (r.aprobado_por.get_full_name() or r.aprobado_por.username) if r.aprobado_por_id else "",
                                  "aprobado_en": r.aprobado_en, "ultimo_cambio": r.descripcion_cambio})
            continue
        cod = f.codigo_efectivo
        # Cada flujo genera sus documentos: procedimiento y hoja de proceso; un subproceso con pasos, también su IT
        filas.append({**base, "codigo": cod, "tipo": "Subproceso" if f.padre_id else "Procedimiento", "url": f"/flujo/{f.id}/documento"})
        filas.append({**base, "codigo": "HP-" + cod.removeprefix("PRO-"), "tipo": "Hoja de proceso", "url": f"/flujo/{f.id}/hoja"})
        if f.padre_id and any(n.tipo in analisis.PASOS and n.tipo not in ("inicio", "fin") for n in f.nodos.all()):
            filas.append({**base, "codigo": "IT-" + cod.removeprefix("PRO-"), "tipo": "Instrucción de trabajo", "url": f"/flujo/{f.id}/it"})
    # por departamento (en su orden), luego por código: así se imprime y se audita
    filas.sort(key=lambda x: ((x["departamento"] or {}).get("orden", 9999), ((x["departamento"] or {}).get("nombre") or "~").lower(),
                              x["codigo"].split("-", 1)[-1], x["tipo"]))
    return Response(filas)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def puestos(request):
    """Puestos de trabajo de la empresa (para «quién lo hace»): los responsables ya usados y los nombres de las áreas."""
    if not has_role(request.user, Role.VIEWER):
        return Response({"detail": "Necesitas acceso de lectura."}, status=403)
    nombres = set(Nodo.objects.exclude(responsable="").filter(tipo__in=list(analisis.PASOS)).values_list("responsable", flat=True))
    nombres |= set(Carril.objects.values_list("nombre", flat=True))
    return Response(sorted({n.strip() for n in nombres if n and n.strip()}, key=str.lower))
